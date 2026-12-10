import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import Cart from '../models/Cart.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import { createCheckoutQuote } from '../checkout/quote-service.js';
import { checkoutConflict, checkoutInvalid, checkoutUnavailable } from '../checkout/checkout-errors.js';
import type { CheckoutQuoteRequest } from '../checkout/checkout-validation.js';
import { assertOrderTransactionReady } from './readiness.js';
import { createOrderDeadlinesV1, type OrderStatus } from './order-validation.js';
import { orderConflict } from './order-errors.js';
import { acquireCheckoutShippingFences } from '../shipping/shipping-fence.js';
import type { PaymentMethod, PlacementReadinessResult } from '../payments/payment-capabilities.js';
import { encodeVnpayAmount } from '../payments/providers/vnpay-codec.js';
import { consumeVoucherUsage } from '../vouchers/voucher-service.js';
import { acquireCatalogLifecycleFences } from '../catalog/catalog-lifecycle-service.js';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

export interface InternalOrderServiceTestHooks {
  beforeReserveLine?: (input: { index: number; variantId: string }) => void | Promise<void>;
  beforeCartClear?: (input: { cartId: string; version: number }) => void | Promise<void>;
  afterPaymentSummary?: (input: { orderId: string; paymentId: string }) => void | Promise<void>;
}

let internalOrderTestHooks: InternalOrderServiceTestHooks = {};

export type PaymentCapabilityRecheck = (session: ClientSession) => Promise<PlacementReadinessResult>;

export function setInternalOrderServiceTestHooks(hooks: InternalOrderServiceTestHooks): () => void {
  const previous = internalOrderTestHooks;
  internalOrderTestHooks = hooks;
  return () => {
    internalOrderTestHooks = previous;
  };
}

export interface InternalOrderResult {
  id: string;
  orderCode: string;
  status: OrderStatus;
  createdAt: Date;
  deadlinePolicyVersion?: '008_V1' | 'COD_V1';
  simulationProviderId?: 'LOCAL_SIMULATOR';
  paymentExpiresAt?: Date;
  paymentDueAt?: Date;
  verificationEndsAt?: Date;
  totalVnd: string;
  itemCount: number;
  idempotent: boolean;
}

function requestFingerprint(input: {
  customerId: string;
  quoteRequest: CheckoutQuoteRequest;
  quoteFingerprint: string;
  paymentMethod?: PaymentMethod | 'COD';
}): string {
  const canonical = JSON.stringify({
    customerId: input.customerId,
    expectedCartId: input.quoteRequest.expectedCartId,
    expectedCartVersion: input.quoteRequest.expectedCartVersion,
    recipientName: input.quoteRequest.recipientName,
    phone: input.quoteRequest.phone,
    streetAddress: input.quoteRequest.streetAddress,
    localityId: input.quoteRequest.localityId,
    quoteFingerprint: input.quoteFingerprint,
    voucherCode: input.quoteRequest.voucherCode ?? null,
    // Preserve previously stored online fingerprints, while binding COD to its method.
    ...(input.paymentMethod === 'COD' || input.paymentMethod === 'VNPAY'
      ? { paymentMethod: input.paymentMethod }
      : {}),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

function serializeResult(order: InstanceType<typeof Order>, idempotent: boolean): InternalOrderResult {
  return {
    id: String(order._id),
    orderCode: order.orderCode,
    status: order.status,
    createdAt: order.createdAt,
    ...(order.deadlinePolicyVersion === '008_V1' || order.deadlinePolicyVersion === 'COD_V1'
      ? {
          deadlinePolicyVersion: order.deadlinePolicyVersion,
          ...(order.simulationProviderId === 'LOCAL_SIMULATOR'
            ? { simulationProviderId: 'LOCAL_SIMULATOR' as const }
            : {}),
          ...(order.paymentDueAt ? { paymentDueAt: order.paymentDueAt } : {}),
          ...(order.verificationEndsAt ? { verificationEndsAt: order.verificationEndsAt } : {}),
        }
      : {
          ...(order.paymentExpiresAt ? { paymentExpiresAt: order.paymentExpiresAt } : {}),
        }),
    totalVnd: order.totalVnd.toString(),
    itemCount: order.items.length,
    idempotent,
  };
}

async function findIdempotentOrder(
  customerId: Types.ObjectId,
  key: string,
  fingerprint: string,
): Promise<InternalOrderResult | undefined> {
  const existing = await Order.findOne({ customerId, idempotencyKey: key }).exec();
  if (!existing) return undefined;
  if (existing.requestFingerprint !== fingerprint) {
    throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Khóa yêu cầu đã được dùng cho nội dung đơn hàng khác.');
  }
  return serializeResult(existing, true);
}

/** Internal payment-handoff boundary. No HTTP route calls this in feature 007. */
export async function createInternalOrder(
  customerIdValue: string,
  quoteRequest: CheckoutQuoteRequest,
  confirmedQuoteFingerprint: string,
  idempotencyKey: string,
  options: {
    paymentMethod?: PaymentMethod | 'COD';
    paymentProviderId?: string | null;
    paymentClientIp?: string | null;
    recheckPaymentCapability?: PaymentCapabilityRecheck;
  } = {},
): Promise<InternalOrderResult> {
  if (!Types.ObjectId.isValid(customerIdValue)) throw checkoutInvalid('Tài khoản khách hàng không hợp lệ.');
  if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    throw checkoutInvalid('Mã xác nhận đơn hàng không hợp lệ.');
  }
  if (typeof confirmedQuoteFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(confirmedQuoteFingerprint)) {
    throw checkoutInvalid('Báo giá cần được xác nhận lại trước khi tiếp tục.');
  }
  if (options.paymentMethod === 'ADMIN_DEMO_FIXTURE') {
    throw checkoutUnavailable(
      'PAYMENT_CAPABILITY_UNAVAILABLE',
      'Dữ liệu thanh toán mẫu không dùng để tạo order hoặc giữ hàng.',
    );
  }
  if ((options.paymentMethod === 'LOCAL_SIMULATOR') !== (options.paymentProviderId === 'LOCAL_SIMULATOR')) {
    throw checkoutInvalid('Phương thức và nguồn thanh toán mô phỏng phải khớp.');
  }
  if (options.paymentMethod === 'COD' && options.paymentProviderId != null) {
    throw checkoutInvalid('Đơn COD không dùng nhà cung cấp thanh toán online.');
  }
  assertOrderTransactionReady();

  const customerId = new Types.ObjectId(customerIdValue);
  const fingerprint = requestFingerprint({
    customerId: customerIdValue,
    quoteRequest,
    quoteFingerprint: confirmedQuoteFingerprint,
    paymentMethod: options.paymentMethod,
  });
  const existingResult = await findIdempotentOrder(customerId, idempotencyKey, fingerprint);
  if (existingResult) return existingResult;

  // Identifiers and the fixed deadline remain stable if MongoDB retries the transaction callback.
  const orderId = new Types.ObjectId();
  const paymentId = options.paymentMethod ? new Types.ObjectId() : undefined;
  const isCod = options.paymentMethod === 'COD';
  const paymentAttemptId = options.paymentMethod && !isCod ? new Types.ObjectId() : undefined;
  const attemptId =
    options.paymentMethod && !isCod ? `ATT-${randomBytes(16).toString('hex').toUpperCase()}` : undefined;
  const orderCode = `OD-${Date.now().toString(36).toUpperCase()}-${randomBytes(5).toString('hex').toUpperCase()}`;
  const createdAt = new Date();
  const deadlines = createOrderDeadlinesV1(createdAt);

  try {
    await mongoose.connection.transaction(async (session) => {
      const currentQuote = await createCheckoutQuote(customerIdValue, quoteRequest, session);
      if (currentQuote.quoteFingerprint !== confirmedQuoteFingerprint) {
        throw checkoutConflict(
          'QUOTE_STALE',
          'Giá, phí hoặc giỏ hàng đã thay đổi. Hãy xem lại báo giá mới trước khi tiếp tục.',
          {
            currentQuote,
          },
        );
      }
      await acquireCatalogLifecycleFences(currentQuote.revisions.catalogLifecycle, session);
      if (options.paymentMethod === 'VNPAY') {
        try {
          encodeVnpayAmount(BigInt(currentQuote.totalVnd));
        } catch {
          throw checkoutInvalid('Tổng đơn không nằm trong giới hạn thanh toán VNPAY sandbox.');
        }
      }
      await acquireCheckoutShippingFences(currentQuote.revisions.fences, orderId, session);
      if (options.paymentMethod && options.recheckPaymentCapability) {
        const capability = await options.recheckPaymentCapability(session);
        if (capability.status !== 'READY') {
          throw checkoutUnavailable(
            capability.code,
            'Cấu hình thanh toán đã thay đổi. Giỏ hàng chưa được đặt.',
          );
        }
      }

      const hadPriorOrder = await Order.exists({ customerId }).session(session).exec();
      const isNewCustomer = !hadPriorOrder;

      const orderItems = currentQuote.lines.map((line) => ({
        _id: new Types.ObjectId(),
        variantId: new Types.ObjectId(line.variantId),
        productName: line.productName,
        sku: line.sku,
        attributes: line.attributes,
        unitPriceVnd: BigInt(line.unitPriceVnd),
        quantity: BigInt(line.quantity),
        lineTotalVnd: BigInt(line.lineTotalVnd),
        shippingGroupSnapshot: {
          groupCode: line.shippingGroup.code,
          groupName: line.shippingGroup.name,
          perUnitSurchargeVnd: BigInt(line.shippingGroup.perUnitSurchargeVnd),
          quantityCharged: BigInt(line.shippingGroup.quantityCharged),
          surchargeTotalVnd: BigInt(line.shippingGroup.surchargeTotalVnd),
        },
      }));
      // Quote applied-line IDs are cart/variant references; the order snapshot must point at real order items.
      const orderItemIdByVariantId = new Map(
        orderItems.map((item) => [String(item.variantId), item._id] as const),
      );
      const resolvedVoucherAppliedLines = (currentQuote.voucherAppliedLines ?? []).map((line) => {
        const orderItemId = orderItemIdByVariantId.get(line.orderItemId);
        if (!orderItemId) {
          throw checkoutConflict('CHECKOUT_INVALID_INPUT', 'Dòng voucher không khớp với dòng đơn.');
        }
        return { ...line, orderItemId: String(orderItemId) };
      });

      const order = new Order({
        _id: orderId,
        orderCode,
        customerId,
        idempotencyKey,
        requestFingerprint: fingerprint,
        items: orderItems,
        shippingAddress: {
          ...currentQuote.shippingAddress,
          localityId: new Types.ObjectId(currentQuote.locality.id),
          localityCode: currentQuote.locality.sourceLocalityCode,
          localityName: currentQuote.locality.name,
          catalogVersionId: new Types.ObjectId(currentQuote.locality.catalogVersionId),
        },
        subtotalVnd: BigInt(currentQuote.subtotalVnd),
        shippingFeeVnd: BigInt(currentQuote.shippingFeeVnd),
        discountVnd: BigInt(currentQuote.discountVnd ?? '0'),
        voucherId: currentQuote.voucherId ? new Types.ObjectId(currentQuote.voucherId) : null,
        voucherCode: currentQuote.voucherCode ?? null,
        voucherType: (currentQuote as { voucherType?: string }).voucherType ?? null,
        voucherValue: (currentQuote as { voucherValue?: string }).voucherValue ?? null,
        voucherApplicability:
          (currentQuote as { voucherApplicability?: string }).voucherApplicability ?? null,
        voucherAppliedLines: resolvedVoucherAppliedLines.map((line) => ({
          orderItemId: new Types.ObjectId(line.orderItemId),
          productId: line.productId ? new Types.ObjectId(line.productId) : null,
          quantity: BigInt(line.quantity),
          eligibleSubtotalVnd: BigInt(line.eligibleSubtotalVnd),
          discountAllocationVnd: BigInt(line.discountAllocationVnd),
        })),
        totalVnd: BigInt(currentQuote.totalVnd),
        shippingRateSnapshot: {
          localityId: new Types.ObjectId(currentQuote.locality.id),
          localityCode: currentQuote.locality.sourceLocalityCode,
          localityName: currentQuote.locality.name,
          catalogVersionId: new Types.ObjectId(currentQuote.locality.catalogVersionId),
          baseFeeVnd: BigInt(currentQuote.baseFeeVnd),
          groupSurchargeVnd: BigInt(currentQuote.groupSurchargeVnd),
          totalShippingFeeVnd: BigInt(currentQuote.shippingFeeVnd),
          rateRevision: currentQuote.revisions.shippingRateRevision,
          groupRevisions: Object.entries(currentQuote.revisions.shippingGroupRevisions).map(
            ([groupId, revision]) => ({ groupId, revision }),
          ),
          assignmentRevisions: Object.entries(currentQuote.revisions.fences)
            .filter(([scope]) => scope.startsWith('variant-group:'))
            .map(([scope, revision]) => ({ variantId: scope.slice('variant-group:'.length), revision })),
        },
        status: isCod ? 'CONFIRMED' : 'PENDING_PAYMENT',
        createdAt,
        deadlinePolicyVersion: isCod ? 'COD_V1' : '008_V1',
        ...(options.paymentProviderId === 'LOCAL_SIMULATOR'
          ? { simulationProviderId: 'LOCAL_SIMULATOR' }
          : {}),
        ...(!isCod
          ? { paymentDueAt: deadlines.paymentDueAt, verificationEndsAt: deadlines.verificationEndsAt }
          : {}),
        statusHistory: [
          {
            status: isCod ? 'CONFIRMED' : 'PENDING_PAYMENT',
            at: createdAt,
            actorId: customerId,
            reason: null,
          },
        ],
        version: 0,
      });
      await order.save({ session });

      if (currentQuote.voucherId) {
        await consumeVoucherUsage({
          voucherId: currentQuote.voucherId,
          orderId: String(order._id),
          customerId: customerIdValue,
          discountVnd: BigInt(currentQuote.discountVnd ?? '0'),
          appliedLines: resolvedVoucherAppliedLines,
          isNewCustomer,
          session,
        });
      }

      for (const [index, line] of currentQuote.lines.entries()) {
        await internalOrderTestHooks.beforeReserveLine?.({ index, variantId: line.variantId });
        const orderItem = order.items[index];
        if (!orderItem) throw checkoutConflict('CHECKOUT_INVALID_INPUT', 'Không đọc được dòng đơn vừa tạo.');
        const quantity = BigInt(line.quantity);
        const balanceResult = await InventoryBalance.updateOne(
          {
            variantId: new Types.ObjectId(line.variantId),
            openingStatus: 'OPENING_RECORDED',
            $expr: { $gte: [{ $subtract: ['$onHand', '$reserved'] }, quantity] },
          },
          { $inc: { reserved: quantity } },
          { session },
        ).exec();
        if (balanceResult.modifiedCount !== 1) {
          throw checkoutConflict('INVENTORY_CHANGED', 'Tồn kho đã thay đổi. Giỏ hàng chưa được đặt.');
        }
        const balance = await InventoryBalance.findOne({ variantId: new Types.ObjectId(line.variantId) })
          .session(session)
          .exec();
        if (!balance) throw checkoutConflict('INVENTORY_CHANGED', 'Không tìm thấy số dư tồn kho.');
        await InventoryReservation.create(
          [
            {
              orderId,
              orderItemId: orderItem._id,
              variantId: new Types.ObjectId(line.variantId),
              quantity,
              status: isCod ? 'ALLOCATED' : 'HELD',
              ...(isCod ? { deadlinePolicyVersion: 'COD_V1' } : {}),
              ...(!isCod ? { expiresAt: deadlines.verificationEndsAt } : {}),
            },
          ],
          { session, ordered: true },
        );
        await InventoryMovement.create(
          [
            {
              operationKey: `reserve:${orderId}:${orderItem._id}`,
              variantId: new Types.ObjectId(line.variantId),
              skuSnapshot: line.sku,
              kind: 'RESERVATION',
              deltaOnHand: 0n,
              deltaReserved: quantity,
              onHandAfter: balance.onHand,
              reservedAfter: balance.reserved,
              referenceType: 'ORDER_RESERVATION',
              referenceId: orderId,
              referenceLineId: orderItem._id,
              actorId: customerId,
              reason: null,
            },
          ],
          { session, ordered: true },
        );
      }

      if (options.paymentMethod && paymentId) {
        await Payment.create(
          [
            {
              _id: paymentId,
              orderId,
              customerId,
              deadlinePolicyVersion: isCod ? 'COD_V1' : '008_V1',
              method: options.paymentMethod,
              providerId: options.paymentProviderId ?? null,
              status: 'UNPAID',
              amountDueVnd: BigInt(currentQuote.totalVnd),
              verifiedReceivedAmountVnd: 0n,
              ...(!isCod
                ? { paymentDueAt: deadlines.paymentDueAt, verificationEndsAt: deadlines.verificationEndsAt }
                : {}),
              version: 0,
            },
          ],
          { session, ordered: true },
        );
        await internalOrderTestHooks.afterPaymentSummary?.({
          orderId: String(orderId),
          paymentId: String(paymentId),
        });
        if (options.paymentMethod !== 'COD' && paymentAttemptId && attemptId)
          await PaymentAttempt.create(
            [
              {
                _id: paymentAttemptId,
                paymentId,
                orderId,
                attemptId,
                ...(options.paymentMethod === 'VNPAY'
                  ? { vnpTxnRef: attemptId.replace('-', ''), vnpClientIp: options.paymentClientIp ?? null }
                  : {}),
                method: options.paymentMethod,
                providerId: options.paymentProviderId ?? null,
                idempotencyKey: `initial:${idempotencyKey}`,
                requestFingerprint: fingerprint,
                status: 'READY_TO_SUBMIT',
                createdAt,
                expiresAt: deadlines.paymentDueAt,
                version: 0,
              },
            ],
            { session, ordered: true },
          );
      }

      await internalOrderTestHooks.beforeCartClear?.({
        cartId: quoteRequest.expectedCartId,
        version: quoteRequest.expectedCartVersion,
      });
      const cartResult = await Cart.updateOne(
        {
          _id: new Types.ObjectId(quoteRequest.expectedCartId),
          ownerType: 'CUSTOMER',
          userId: customerId,
          state: 'ACTIVE',
          version: quoteRequest.expectedCartVersion,
        },
        { $set: { items: [] }, $inc: { version: 1 } },
        { session, runValidators: true },
      ).exec();
      if (cartResult.modifiedCount !== 1) {
        throw checkoutConflict(
          'CART_CHANGED',
          'Giỏ hàng đã thay đổi. Đơn chưa được tạo; hãy tải lại giỏ hàng.',
        );
      }
    });
  } catch (error) {
    const duplicateKey =
      typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
    const recovered = await findIdempotentOrder(customerId, idempotencyKey, fingerprint);
    if (recovered) return recovered;
    if (duplicateKey) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đang được xử lý. Hãy tải lại trước khi thử lại.');
    }
    throw error;
  }

  const created = await Order.findById(orderId).exec();
  if (!created) throw orderConflict('ORDER_STATE_CHANGED', 'Không tìm thấy kết quả đơn vừa tạo.');
  return serializeResult(created, false);
}
