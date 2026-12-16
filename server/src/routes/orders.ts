import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { orderConflict, orderInvalid, sendOrderError } from '../orders/order-errors.js';
import { checkoutUnavailable, sendCheckoutError } from '../checkout/checkout-errors.js';
import { createInternalOrder } from '../orders/order-service.js';
import Order from '../models/Order.js';
import {
  getLocalSimulatorCapability,
  getUnconfiguredPaymentCapability,
  getVnpaySandboxCapability,
  resolvePlacementReadiness,
} from '../payments/payment-capabilities.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import {
  parseOrderPlacementRequest,
  parseRetryPaymentAttemptRequest,
} from '../payments/payment-validation.js';
import {
  handoffPaymentAttempt,
  MongoPaymentAttemptStore,
  retryPaymentAttempt,
} from '../payments/payment-orchestration-service.js';
import { matchesCurrentVnpayPayUrl } from '../payments/providers/vnpay-provider.js';
import { createOrderWithPaymentIntent } from '../payments/payment-intent-service.js';
import { getConfiguredPaymentProvider } from '../payments/payment-provider.js';
import { createDeliveredReturnRequest } from '../orders/return-request-service.js';
import { createPaidCancellation } from '../orders/paid-cancellation-service.js';
import { listCustomerReturnRequests } from '../orders/return-request-query.js';
import { executeLocalPaymentSimulatorAction } from '../payments/local-payment-simulator-service.js';
import { cancelCustomerOrder } from '../orders/order-expiry-service.js';
import { recordCodDeliveryFailure, transitionAdminOrder } from '../orders/order-admin-service.js';
import {
  listFailedDeliveryReturns,
  recordFailedDeliveryReturn,
  recordVnpayFoundDeliveryReturn,
} from '../inventory/failed-delivery-return-service.js';
import { confirmDeliveryLoss } from '../inventory/delivery-loss-service.js';
import {
  confirmCodDeliveryLoss,
  readCodDeliveryReconciliation,
  recordCodFoundDeliveryReturn,
} from '../inventory/cod-delivery-reconciliation.js';
import {
  getAdminOrder,
  getCustomerOrder,
  listAdminOrders,
  listCustomerOrders,
} from '../orders/order-query-service.js';
import { voucherAttemptRateLimiter } from '../vouchers/voucher-rate-limit.js';

const customerOrdersRouter = Router();
customerOrdersRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
customerOrdersRouter.use(requireAuth, requireRole('CUSTOMER'));

customerOrdersRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listCustomerOrders(String(request.authUser!._id), request.query));
  } catch (error) {
    sendOrderError(response, error);
  }
});

customerOrdersRouter.post('/', requireCsrf, voucherAttemptRateLimiter, async (request, response) => {
  try {
    const placement = parseOrderPlacementRequest(request.body);
    const customerId = String(request.authUser!._id);
    if (placement.method === 'VNPAY') {
      const existing = await Order.findOne({ customerId, idempotencyKey: placement.idempotencyKey })
        .select('_id')
        .lean()
        .exec();
      if (existing) {
        const existingPayment = await Payment.findOne({ orderId: existing._id })
          .select('method')
          .lean()
          .exec();
        if (existingPayment?.method !== 'VNPAY')
          throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Khóa yêu cầu đã được dùng cho phương thức khác.');
      }
      const capability = getVnpaySandboxCapability();
      const readiness = resolvePlacementReadiness(capability, { ready: true });
      const provider = getConfiguredPaymentProvider('VNPAY');
      if (readiness.status !== 'READY' || !provider)
        throw checkoutUnavailable(
          'PAYMENT_CAPABILITY_UNAVAILABLE',
          'VNPAY Sandbox hiện chưa sẵn sàng. Giỏ hàng chưa được đặt.',
        );
      const intent = await createOrderWithPaymentIntent(
        customerId,
        placement.quoteRequest,
        placement.quoteFingerprint,
        placement.idempotencyKey,
        'VNPAY',
        {
          providerId: 'VNPAY',
          paymentClientIp: request.socket.remoteAddress ?? null,
          recheckPaymentCapability: async () =>
            resolvePlacementReadiness(getVnpaySandboxCapability(), { ready: true }),
        },
      );
      const handoff = await handoffPaymentAttempt({
        attemptId: intent.attemptId,
        now: new Date(),
        provider,
        store: new MongoPaymentAttemptStore(),
      });
      const order = await getCustomerOrder(customerId, intent.order.id);
      const attempt = await PaymentAttempt.findOne({
        attemptId: intent.attemptId,
        orderId: intent.order.id,
        method: 'VNPAY',
        providerId: 'VNPAY',
      }).exec();
      const payment = await Payment.findById(intent.paymentId).exec();
      const handoffUrl =
        order.status === 'PENDING_PAYMENT' &&
        attempt?.status === 'PENDING' &&
        payment?.paymentDueAt &&
        Date.now() < payment.paymentDueAt.getTime() &&
        matchesCurrentVnpayPayUrl(
          attempt.providerRedirectUrl,
          attempt.vnpTxnRef,
          payment.amountDueVnd,
          payment.paymentDueAt,
        )
          ? attempt.providerRedirectUrl
          : null;
      response
        .status(intent.status === 'CREATED' ? 201 : 200)
        .json({ order, payment: order.paymentSummary, handoffStatus: handoff.status, handoffUrl });
      return;
    }
    const result = await createInternalOrder(
      customerId,
      placement.quoteRequest,
      placement.quoteFingerprint,
      placement.idempotencyKey,
      { paymentMethod: 'COD' },
    );
    const order = await getCustomerOrder(customerId, result.id);
    response
      .status(result.idempotent ? 200 : 201)
      .json({ order, payment: order.paymentSummary, handoffStatus: null });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

customerOrdersRouter.post('/:orderId/payment-attempts', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid('Đơn hàng không hợp lệ.');
    const { idempotencyKey } = parseRetryPaymentAttemptRequest(request.body);
    const customerId = String(request.authUser!._id);
    await getCustomerOrder(customerId, orderId);
    const payment = await Payment.findOne({ orderId, customerId }).lean().exec();
    if (!payment)
      throw orderConflict('PAYMENT_NOT_RETRYABLE', 'Đơn hàng này chưa có payment attempt để thử lại.');
    if (payment.method === 'COD')
      throw orderConflict('PAYMENT_NOT_RETRYABLE', 'Đơn COD không có lần thử thanh toán online.');
    const paymentCapability =
      payment.method === 'LOCAL_SIMULATOR'
        ? getLocalSimulatorCapability()
        : payment.method === 'VNPAY'
          ? getVnpaySandboxCapability()
          : getUnconfiguredPaymentCapability(payment.method);
    const readiness = resolvePlacementReadiness(paymentCapability, { ready: true });
    if (readiness.status !== 'READY') {
      throw checkoutUnavailable(
        readiness.code,
        'Phương thức thanh toán này hiện chưa sẵn sàng. Chưa tạo lần thử mới.',
      );
    }
    const provider = getConfiguredPaymentProvider(payment.method);
    if (!provider)
      throw checkoutUnavailable(
        'PAYMENT_CAPABILITY_UNAVAILABLE',
        'Nhà cung cấp thanh toán chưa được cấu hình. Chưa tạo lần thử mới.',
      );
    const result = await retryPaymentAttempt({
      customerId,
      orderId,
      idempotencyKey,
      now: new Date(),
      provider,
      clientIp: request.socket.remoteAddress ?? null,
    });
    if (!('attempt' in result) || !result.attempt) {
      throw checkoutUnavailable(
        'PAYMENT_CAPABILITY_UNAVAILABLE',
        'Không thể bắt đầu lần thử thanh toán mới.',
      );
    }
    const attempt =
      payment.method === 'VNPAY'
        ? await PaymentAttempt.findOne({ attemptId: result.attempt.attemptId, orderId }).exec()
        : null;
    const handoffUrl =
      attempt?.status === 'PENDING' &&
      payment.paymentDueAt &&
      Date.now() < payment.paymentDueAt.getTime() &&
      matchesCurrentVnpayPayUrl(
        attempt.providerRedirectUrl,
        attempt.vnpTxnRef,
        payment.amountDueVnd,
        payment.paymentDueAt,
      )
        ? attempt.providerRedirectUrl
        : null;
    response.status(200).json({
      attempt: { id: result.attempt.attemptId, status: result.attempt.status },
      ...(payment.method === 'VNPAY' ? { handoffUrl } : {}),
    });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

customerOrdersRouter.post('/:orderId/local-simulator/actions', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid('Đơn hàng không hợp lệ.');
    const result = await executeLocalPaymentSimulatorAction({
      customerId: String(request.authUser!._id),
      orderId,
      body: request.body,
    });
    response.status(200).json(result);
  } catch (error) {
    sendOrderError(response, error);
  }
});

customerOrdersRouter.get('/:orderId', async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw new Error('Order id is invalid.');
    response.status(200).json({ order: await getCustomerOrder(String(request.authUser!._id), orderId) });
  } catch (error) {
    sendOrderError(response, error);
  }
});

customerOrdersRouter.post('/:orderId/cancel', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw new Error('Order id is invalid.');
    const expectedVersion =
      request.body && typeof request.body === 'object' && !Array.isArray(request.body)
        ? (request.body as Record<string, unknown>).expectedVersion
        : undefined;
    const outcome = await cancelCustomerOrder(
      String(request.authUser!._id),
      orderId,
      expectedVersion as number | undefined,
    );
    if (outcome.reason === 'EXPIRED') {
      response.status(409).json({
        error: { code: 'ORDER_STATE_CHANGED', message: 'Đơn hàng đã hết hạn và được giải phóng giữ hàng.' },
      });
      return;
    }
    response.status(200).json(outcome);
  } catch (error) {
    sendOrderError(response, error);
  }
});

customerOrdersRouter.get('/:orderId/payment-link', async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid('Đơn hàng không hợp lệ.');
    const customerId = String(request.authUser!._id);
    const order = await getCustomerOrder(customerId, orderId);
    const payment = await Payment.findOne({
      orderId,
      customerId,
      method: 'VNPAY',
      providerId: 'VNPAY',
    }).exec();
    if (
      !payment ||
      !['UNPAID', 'PENDING'].includes(payment.status) ||
      order.status !== 'PENDING_PAYMENT' ||
      !payment.paymentDueAt ||
      Date.now() >= payment.paymentDueAt.getTime()
    ) {
      response.status(200).json({ handoffUrl: null });
      return;
    }
    const attempt = await PaymentAttempt.findOne({ paymentId: payment._id })
      .sort({ createdAt: -1, _id: -1 })
      .exec();
    response.status(200).json({
      handoffUrl:
        attempt?.status === 'PENDING' &&
        matchesCurrentVnpayPayUrl(
          attempt.providerRedirectUrl,
          attempt.vnpTxnRef,
          payment.amountDueVnd,
          payment.paymentDueAt,
        )
          ? attempt.providerRedirectUrl
          : null,
    });
  } catch (error) {
    sendOrderError(response, error);
  }
});

customerOrdersRouter.post('/:orderId/return-requests', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    const body = request.body;
    if (
      typeof orderId !== 'string' ||
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      !['RETURN_DELIVERED', 'CANCEL_PAID_BEFORE_SHIPPING'].includes(body.type)
    )
      throw orderInvalid('Loại yêu cầu không hợp lệ.');
    const { ...input } = body as Record<string, unknown>;
    delete input.type;
    const result =
      body.type === 'RETURN_DELIVERED'
        ? await createDeliveredReturnRequest(String(request.authUser!._id), orderId, input)
        : await createPaidCancellation(String(request.authUser!._id), orderId, input);
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) {
    sendOrderError(response, error);
  }
});

customerOrdersRouter.get('/:orderId/return-requests', async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    response.status(200).json(await listCustomerReturnRequests(String(request.authUser!._id), orderId));
  } catch (error) {
    sendOrderError(response, error);
  }
});

const adminOrdersRouter = Router();
adminOrdersRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
adminOrdersRouter.use(requireAuth, requireRole('ADMIN'));

adminOrdersRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listAdminOrders(request.query));
  } catch (error) {
    sendOrderError(response, error);
  }
});

adminOrdersRouter.get('/:orderId', async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw new Error('Order id is invalid.');
    response.status(200).json({ order: await getAdminOrder(orderId) });
  } catch (error) {
    sendOrderError(response, error);
  }
});

adminOrdersRouter.patch('/:orderId/status', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    const body = request.body;
    if (typeof orderId !== 'string' || !body || typeof body !== 'object' || Array.isArray(body)) {
      throw orderInvalid('Thông tin chuyển trạng thái không hợp lệ.');
    }
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some((key) => key !== 'expectedVersion' && key !== 'toStatus')) {
      throw orderInvalid('Chỉ gửi phiên bản đơn và trạng thái cần chuyển.');
    }
    const order = await transitionAdminOrder(
      String(request.authUser!._id),
      orderId,
      input.expectedVersion as number,
      input.toStatus,
    );
    response.status(200).json({ order });
  } catch (error) {
    sendOrderError(response, error);
  }
});

adminOrdersRouter.post('/:orderId/delivery-failure', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    response
      .status(200)
      .json(await recordCodDeliveryFailure(String(request.authUser!._id), orderId, request.body));
  } catch (error) {
    sendOrderError(response, error);
  }
});

adminOrdersRouter.get('/:orderId/failed-delivery-returns', async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    response.status(200).json({ batches: await listFailedDeliveryReturns(orderId) });
  } catch (error) {
    sendOrderError(response, error);
  }
});
adminOrdersRouter.post('/:orderId/failed-delivery-returns', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    response
      .status(200)
      .json(await recordFailedDeliveryReturn(String(request.authUser!._id), orderId, request.body));
  } catch (error) {
    sendOrderError(response, error);
  }
});
adminOrdersRouter.post('/:orderId/found-delivery-returns', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    response
      .status(200)
      .json(await recordVnpayFoundDeliveryReturn(String(request.authUser!._id), orderId, request.body));
  } catch (error) {
    sendOrderError(response, error);
  }
});
adminOrdersRouter.post('/:orderId/delivery-losses', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    const result = await confirmDeliveryLoss(String(request.authUser!._id), orderId, request.body);
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) {
    sendOrderError(response, error);
  }
});

// Dedicated COD entry point. It reuses the staged delivery-loss and
// failed-delivery-return services; the VNPAY found route is not used here.
adminOrdersRouter.get('/:orderId/cod-delivery-reconciliation', async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    response.status(200).json(await readCodDeliveryReconciliation(String(request.authUser!._id), orderId));
  } catch (error) {
    sendOrderError(response, error);
  }
});
adminOrdersRouter.post('/:orderId/cod-delivery-loss', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    const result = await confirmCodDeliveryLoss(String(request.authUser!._id), orderId, request.body);
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) {
    sendOrderError(response, error);
  }
});
adminOrdersRouter.post('/:orderId/cod-delivery-found', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw orderInvalid();
    const result = await recordCodFoundDeliveryReturn(String(request.authUser!._id), orderId, request.body);
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) {
    sendOrderError(response, error);
  }
});

export { customerOrdersRouter, adminOrdersRouter };
