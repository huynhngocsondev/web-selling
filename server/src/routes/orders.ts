import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { orderConflict, orderInvalid, sendOrderError } from '../orders/order-errors.js';
import { checkoutConflict, checkoutUnavailable, sendCheckoutError } from '../checkout/checkout-errors.js';
import { createCheckoutQuote } from '../checkout/quote-service.js';
import { createOrderWithPaymentIntent } from '../payments/payment-intent-service.js';
import { getLocalSimulatorCapability, getUnconfiguredPaymentCapability, resolvePlacementReadiness } from '../payments/payment-capabilities.js';
import Payment from '../models/Payment.js';
import { parseOrderPlacementRequest, parseRetryPaymentAttemptRequest } from '../payments/payment-validation.js';
import { handoffPaymentAttempt, MongoPaymentAttemptStore, retryPaymentAttempt } from '../payments/payment-orchestration-service.js';
import { getConfiguredPaymentProvider } from '../payments/payment-provider.js';
import { executeLocalPaymentSimulatorAction } from '../payments/local-payment-simulator-service.js';
import { cancelCustomerOrder } from '../orders/order-expiry-service.js';
import { transitionAdminOrder } from '../orders/order-admin-service.js';
import {
  getAdminOrder,
  getCustomerOrder,
  listAdminOrders,
  listCustomerOrders,
} from '../orders/order-query-service.js';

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

customerOrdersRouter.post('/', requireCsrf, async (request, response) => {
  try {
    const placement = parseOrderPlacementRequest(request.body);
    const customerId = String(request.authUser!._id);
    const currentQuote = await createCheckoutQuote(customerId, placement.quoteRequest);
    if (currentQuote.quoteFingerprint !== placement.quoteFingerprint) {
      throw checkoutConflict('QUOTE_STALE', 'Giá, phí hoặc giỏ hàng đã thay đổi. Hãy xem lại báo giá mới trước khi tiếp tục.', {
        currentQuote,
      });
    }

    const paymentCapability = placement.method === 'LOCAL_SIMULATOR'
      ? getLocalSimulatorCapability()
      : getUnconfiguredPaymentCapability(placement.method);
    const readiness = resolvePlacementReadiness(paymentCapability, { ready: true });
    if (readiness.status !== 'READY') {
      throw checkoutUnavailable(readiness.code, 'Phương thức thanh toán này hiện chưa sẵn sàng. Giỏ hàng chưa được đặt.');
    }
    const provider = getConfiguredPaymentProvider(placement.method);
    if (!provider) throw checkoutUnavailable('PAYMENT_CAPABILITY_UNAVAILABLE', 'Nhà cung cấp thanh toán chưa được cấu hình. Giỏ hàng chưa được đặt.');

    const intent = await createOrderWithPaymentIntent(
      customerId,
      placement.quoteRequest,
      placement.quoteFingerprint,
      placement.idempotencyKey,
      placement.method,
      {
        providerId: provider.providerId ?? null,
        recheckPaymentCapability: async () =>
          resolvePlacementReadiness(
            placement.method === 'LOCAL_SIMULATOR' ? getLocalSimulatorCapability() : getUnconfiguredPaymentCapability(placement.method),
            { ready: true },
          ),
      },
    );
    const handoff = await handoffPaymentAttempt({
      attemptId: intent.attemptId,
      now: new Date(),
      provider,
      store: new MongoPaymentAttemptStore(),
    });
    const order = await getCustomerOrder(customerId, intent.order.id);
    response.status(intent.status === 'CREATED' ? 201 : 200).json({
      order,
      payment: order.paymentSummary,
      handoffStatus: handoff.status,
    });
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
    if (!payment) throw orderConflict('PAYMENT_NOT_RETRYABLE', 'Đơn hàng này chưa có payment attempt để thử lại.');
    const paymentCapability = payment.method === 'LOCAL_SIMULATOR'
      ? getLocalSimulatorCapability()
      : getUnconfiguredPaymentCapability(payment.method);
    const readiness = resolvePlacementReadiness(paymentCapability, { ready: true });
    if (readiness.status !== 'READY') {
      throw checkoutUnavailable(readiness.code, 'Phương thức thanh toán này hiện chưa sẵn sàng. Chưa tạo lần thử mới.');
    }
    const provider = getConfiguredPaymentProvider(payment.method);
    if (!provider) throw checkoutUnavailable('PAYMENT_CAPABILITY_UNAVAILABLE', 'Nhà cung cấp thanh toán chưa được cấu hình. Chưa tạo lần thử mới.');
    const result = await retryPaymentAttempt({
      customerId,
      orderId,
      idempotencyKey,
      now: new Date(),
      provider,
    });
    if (!('attempt' in result) || !result.attempt) {
      throw checkoutUnavailable('PAYMENT_CAPABILITY_UNAVAILABLE', 'Không thể bắt đầu lần thử thanh toán mới.');
    }
    response.status(200).json({ attempt: { id: result.attempt.attemptId, status: result.attempt.status } });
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
    const expectedVersion = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
      ? (request.body as Record<string, unknown>).expectedVersion
      : undefined;
    const outcome = await cancelCustomerOrder(String(request.authUser!._id), orderId, expectedVersion as number | undefined);
    if (outcome.reason === 'EXPIRED') {
      response.status(409).json({ error: { code: 'ORDER_STATE_CHANGED', message: 'Đơn hàng đã hết hạn và được giải phóng giữ hàng.' } });
      return;
    }
    response.status(200).json(outcome);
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
      String(request.authUser!._id), orderId, input.expectedVersion as number, input.toStatus,
    );
    response.status(200).json({ order });
  } catch (error) {
    sendOrderError(response, error);
  }
});

export { customerOrdersRouter, adminOrdersRouter };
