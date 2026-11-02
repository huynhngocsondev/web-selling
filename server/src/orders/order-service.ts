import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import Cart from '../models/Cart.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import { createCheckoutQuote } from '../checkout/quote-service.js';
import { checkoutConflict, checkoutInvalid } from '../checkout/checkout-errors.js';
import type { CheckoutQuoteRequest } from '../checkout/checkout-validation.js';
import { assertOrderTransactionReady } from './readiness.js';
import { createPaymentExpiration } from './order-validation.js';
import { orderConflict } from './order-errors.js';
import { acquireCheckoutShippingFences } from '../shipping/shipping-fence.js';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

export interface InternalOrderServiceTestHooks {
  beforeReserveLine?: (input: { index: number; variantId: string }) => void | Promise<void>;
  beforeCartClear?: (input: { cartId: string; version: number }) => void | Promise<void>;
}

let internalOrderTestHooks: InternalOrderServiceTestHooks = {};

export function setInternalOrderServiceTestHooks(hooks: InternalOrderServiceTestHooks): () => void {
  const previous = internalOrderTestHooks;
  internalOrderTestHooks = hooks;
  return () => { internalOrderTestHooks = previous; };
}

interface InternalOrderResult {
  id: string;
  orderCode: string;
  status: 'PENDING_PAYMENT';
  createdAt: Date;
  paymentExpiresAt: Date;
  totalVnd: string;
  itemCount: number;
  idempotent: boolean;
}

function requestFingerprint(input: {
  customerId: string;
  quoteRequest: CheckoutQuoteRequest;
  quoteFingerprint: string;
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
  });
  return createHash('sha256').update(canonical).digest('hex');
}

function serializeResult(order: InstanceType<typeof Order>, idempotent: boolean): InternalOrderResult {
  return {
    id: String(order._id),
    orderCode: order.orderCode,
    status: 'PENDING_PAYMENT',
    createdAt: order.createdAt,
    paymentExpiresAt: order.paymentExpiresAt,
    totalVnd: order.totalVnd.toString(),
    itemCount: order.items.length,
    idempotent,
  };
}

async function findIdempotentOrder(customerId: Types.ObjectId, key: string, fingerprint: string): Promise<InternalOrderResult | undefined> {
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
): Promise<InternalOrderResult> {
  if (!Types.ObjectId.isValid(customerIdValue)) throw checkoutInvalid('Tài khoản khách hàng không hợp lệ.');
  if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    throw checkoutInvalid('Mã xác nhận đơn hàng không hợp lệ.');
  }
  if (typeof confirmedQuoteFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(confirmedQuoteFingerprint)) {
    throw checkoutInvalid('Báo giá cần được xác nhận lại trước khi tiếp tục.');
  }
  assertOrderTransactionReady();

  const customerId = new Types.ObjectId(customerIdValue);
  const fingerprint = requestFingerprint({ customerId: customerIdValue, quoteRequest, quoteFingerprint: confirmedQuoteFingerprint });
  const existingResult = await findIdempotentOrder(customerId, idempotencyKey, fingerprint);
  if (existingResult) return existingResult;

  // Identifiers and the fixed deadline remain stable if MongoDB retries the transaction callback.
  const orderId = new Types.ObjectId();
  const orderCode = `OD-${Date.now().toString(36).toUpperCase()}-${randomBytes(5).toString('hex').toUpperCase()}`;
  const createdAt = new Date();
  const paymentExpiresAt = createPaymentExpiration(createdAt);

  try {
    await mongoose.connection.transaction(async (session) => {
      const currentQuote = await createCheckoutQuote(customerIdValue, quoteRequest, session);
      if (currentQuote.quoteFingerprint !== confirmedQuoteFingerprint) {
        throw checkoutConflict('QUOTE_STALE', 'Giá, phí hoặc giỏ hàng đã thay đổi. Hãy xem lại báo giá mới trước khi tiếp tục.', {
          currentQuote,
        });
      }
      await acquireCheckoutShippingFences(currentQuote.revisions.fences, orderId, session);

      const order = new Order({
        _id: orderId,
        orderCode,
        customerId,
        idempotencyKey,
        requestFingerprint: fingerprint,
        items: currentQuote.lines.map((line) => ({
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
        })),
        shippingAddress: {
          ...currentQuote.shippingAddress,
          localityId: new Types.ObjectId(currentQuote.locality.id),
          localityCode: currentQuote.locality.sourceLocalityCode,
          localityName: currentQuote.locality.name,
          catalogVersionId: new Types.ObjectId(currentQuote.locality.catalogVersionId),
        },
        subtotalVnd: BigInt(currentQuote.subtotalVnd),
        shippingFeeVnd: BigInt(currentQuote.shippingFeeVnd),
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
          groupRevisions: Object.entries(currentQuote.revisions.shippingGroupRevisions).map(([groupId, revision]) => ({ groupId, revision })),
          assignmentRevisions: Object.entries(currentQuote.revisions.fences)
            .filter(([scope]) => scope.startsWith('variant-group:'))
            .map(([scope, revision]) => ({ variantId: scope.slice('variant-group:'.length), revision })),
        },
        status: 'PENDING_PAYMENT',
        createdAt,
        paymentExpiresAt,
        statusHistory: [{ status: 'PENDING_PAYMENT', at: createdAt, actorId: customerId, reason: null }],
        version: 0,
      });
      await order.save({ session });

      for (const [index, line] of currentQuote.lines.entries()) {
        await internalOrderTestHooks.beforeReserveLine?.({ index, variantId: line.variantId });
        const orderItem = order.items[index];
        if (!orderItem) throw checkoutConflict('CHECKOUT_INVALID_INPUT', 'Không đọc được dòng đơn vừa tạo.');
        const quantity = BigInt(line.quantity);
        const balanceResult = await InventoryBalance.updateOne({
          variantId: new Types.ObjectId(line.variantId),
          openingStatus: 'OPENING_RECORDED',
          $expr: { $gte: [{ $subtract: ['$onHand', '$reserved'] }, quantity] },
        }, { $inc: { reserved: quantity } }, { session }).exec();
        if (balanceResult.modifiedCount !== 1) {
          throw checkoutConflict('INVENTORY_CHANGED', 'Tồn kho đã thay đổi. Giỏ hàng chưa được đặt.');
        }
        const balance = await InventoryBalance.findOne({ variantId: new Types.ObjectId(line.variantId) }).session(session).exec();
        if (!balance) throw checkoutConflict('INVENTORY_CHANGED', 'Không tìm thấy số dư tồn kho.');
        await InventoryReservation.create([{
          orderId,
          orderItemId: orderItem._id,
          variantId: new Types.ObjectId(line.variantId),
          quantity,
          status: 'HELD',
          expiresAt: paymentExpiresAt,
        }], { session, ordered: true });
        await InventoryMovement.create([{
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
        }], { session, ordered: true });
      }

      await internalOrderTestHooks.beforeCartClear?.({ cartId: quoteRequest.expectedCartId, version: quoteRequest.expectedCartVersion });
      const cartResult = await Cart.updateOne({
        _id: new Types.ObjectId(quoteRequest.expectedCartId),
        ownerType: 'CUSTOMER',
        userId: customerId,
        state: 'ACTIVE',
        version: quoteRequest.expectedCartVersion,
      }, { $set: { items: [] }, $inc: { version: 1 } }, { session, runValidators: true }).exec();
      if (cartResult.modifiedCount !== 1) {
        throw checkoutConflict('CART_CHANGED', 'Giỏ hàng đã thay đổi. Đơn chưa được tạo; hãy tải lại giỏ hàng.');
      }
    });
  } catch (error) {
    const duplicateKey = typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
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
