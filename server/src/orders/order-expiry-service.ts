import mongoose, { Types } from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import { orderConflict, orderNotFound } from './order-errors.js';
import { releaseHeldReservations } from './order-reservation-release.js';
import { isPaymentExpired, resolveOrderExpiryDeadline } from './order-validation.js';

interface ReleaseOutcome {
  status: 'CANCELLED';
  reason: 'CUSTOMER_REQUEST' | 'EXPIRED';
  idempotent: boolean;
}

export async function expirePendingOrder(orderIdValue: string, now = new Date()): Promise<boolean> {
  if (!Types.ObjectId.isValid(orderIdValue) || !Number.isFinite(now.getTime())) return false;
  const orderId = new Types.ObjectId(orderIdValue);
  return mongoose.connection.transaction(async (session) => {
    const order = await Order.findById(orderId).session(session).exec();
    if (
      !order ||
      order.demoOnly ||
      order.status !== 'PENDING_PAYMENT' ||
      !isPaymentExpired(resolveOrderExpiryDeadline(order), now)
    )
      return false;
    await releaseHeldReservations(order, null, 'EXPIRED', now, session);
    return true;
  });
}

export async function cancelCustomerOrder(
  customerIdValue: string,
  orderIdValue: string,
  expectedVersion?: number,
  now = new Date(),
): Promise<ReleaseOutcome> {
  if (
    !Types.ObjectId.isValid(customerIdValue) ||
    !Types.ObjectId.isValid(orderIdValue) ||
    !Number.isFinite(now.getTime())
  ) {
    throw orderNotFound();
  }
  if (expectedVersion !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)) {
    throw orderConflict('ORDER_STATE_CHANGED', 'Phiên bản đơn hàng không hợp lệ.');
  }
  const customerId = new Types.ObjectId(customerIdValue);
  const orderId = new Types.ObjectId(orderIdValue);
  return mongoose.connection.transaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, customerId }).session(session).exec();
    if (!order) throw orderNotFound();
    if (order.demoOnly)
      throw orderConflict('ORDER_DEMO_ONLY', 'Đơn dữ liệu mẫu chỉ dùng để xem, không thể hủy như đơn thật.');
    if (order.status === 'CANCELLED') {
      if (order.cancelReason === 'CUSTOMER_REQUEST' || order.cancelReason === 'VNPAY_CUSTOMER_CANCELLED') {
        return { status: 'CANCELLED', reason: 'CUSTOMER_REQUEST', idempotent: true };
      }
      if (order.cancelReason === 'EXPIRED')
        return { status: 'CANCELLED', reason: 'EXPIRED', idempotent: true };
      throw orderConflict(
        'ORDER_STATE_CHANGED',
        'Đơn hàng đã được hủy. Vui lòng xem trạng thái thanh toán và lịch sử xử lý.',
      );
    }
    if (expectedVersion !== undefined && order.version !== expectedVersion) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại trước khi thử lại.');
    }
    if (
      order.deadlinePolicyVersion === 'COD_V1' &&
      (order.status === 'CONFIRMED' || order.status === 'PROCESSING')
    ) {
      const payment = await Payment.updateOne(
        { orderId, customerId, method: 'COD', status: 'UNPAID', verifiedReceivedAmountVnd: 0n },
        { $set: { status: 'CANCELLED', updatedAt: now }, $inc: { version: 1 } },
        { session },
      ).exec();
      if (payment.modifiedCount !== 1)
        throw orderConflict('ORDER_STATE_CHANGED', 'Không thể hủy đơn đã thu tiền hoặc đã thay đổi.');
      await releaseHeldReservations(order, customerId, 'CUSTOMER_REQUEST', now, session, 'ALLOCATED');
      return { status: 'CANCELLED', reason: 'CUSTOMER_REQUEST', idempotent: false };
    }
    if (order.status !== 'PENDING_PAYMENT') {
      throw orderConflict('ORDER_STATE_CHANGED', 'Chỉ có thể yêu cầu hủy đơn chưa thanh toán.');
    }
    const expired = isPaymentExpired(resolveOrderExpiryDeadline(order), now);
    const reason = expired ? 'EXPIRED' : 'CUSTOMER_REQUEST';
    await releaseHeldReservations(order, expired ? null : customerId, reason, now, session);
    return { status: 'CANCELLED', reason, idempotent: false };
  });
}

export async function expireDueOrdersForOwner(
  ownerId?: string,
  now = new Date(),
  batchSize = 100,
): Promise<number> {
  const filter: Record<string, unknown> = {
    status: 'PENDING_PAYMENT',
    demoOnly: { $ne: true },
    $or: [
      { deadlinePolicyVersion: '008_V1', verificationEndsAt: { $lte: now } },
      { deadlinePolicyVersion: null, paymentExpiresAt: { $lte: now } },
    ],
  };
  if (ownerId && Types.ObjectId.isValid(ownerId)) filter.customerId = new Types.ObjectId(ownerId);
  const candidates = await Order.find(filter)
    .select('_id')
    .sort({ createdAt: 1, _id: 1 })
    .limit(batchSize)
    .lean()
    .exec();
  let processed = 0;
  for (const candidate of candidates) {
    if (await expirePendingOrder(String(candidate._id), now)) processed += 1;
  }
  return processed;
}

export async function runOrderExpiryBatch(now = new Date(), batchSize = 100): Promise<number> {
  return expireDueOrdersForOwner(undefined, now, batchSize);
}
