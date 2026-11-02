import mongoose, { Types, type ClientSession } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import { orderConflict, orderNotFound } from './order-errors.js';

interface ReleaseOutcome {
  status: 'CANCELLED';
  reason: 'CUSTOMER_REQUEST' | 'EXPIRED';
  idempotent: boolean;
}

async function releaseHeldReservations(
  order: InstanceType<typeof Order>,
  actorId: Types.ObjectId | null,
  reason: 'CUSTOMER_REQUEST' | 'EXPIRED',
  now: Date,
  session: ClientSession,
): Promise<void> {
  const reservations = await InventoryReservation.find({ orderId: order._id }).session(session).exec();
  if (reservations.length !== order.items.length || reservations.some((reservation) => reservation.status !== 'HELD')) {
    throw orderConflict('ORDER_STATE_CHANGED', 'Không thể giải phóng toàn bộ lượng hàng đang giữ cho đơn này.');
  }
  const reservationByItem = new Map(reservations.map((reservation) => [String(reservation.orderItemId), reservation]));
  for (const item of order.items) {
    const reservation = reservationByItem.get(String(item._id));
    if (!reservation || String(reservation.variantId) !== String(item.variantId) || reservation.quantity !== item.quantity) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Dữ liệu giữ hàng không khớp với các dòng của đơn.');
    }
    const balanceResult = await InventoryBalance.updateOne({
      variantId: reservation.variantId,
      openingStatus: 'OPENING_RECORDED',
      reserved: { $gte: reservation.quantity },
    }, { $inc: { reserved: -reservation.quantity } }, { session }).exec();
    if (balanceResult.modifiedCount !== 1) {
      throw orderConflict('INVENTORY_CHANGED', 'Không thể giải phóng lượng giữ an toàn.');
    }
    const balance = await InventoryBalance.findOne({ variantId: reservation.variantId }).session(session).exec();
    if (!balance || balance.reserved > balance.onHand) {
      throw orderConflict('INVENTORY_CHANGED', 'Số dư tồn kho không hợp lệ sau khi giải phóng.');
    }
    reservation.status = 'RELEASED';
    await reservation.save({ session });
    await InventoryMovement.create([{
      operationKey: `release:${order._id}:${item._id}`,
      variantId: reservation.variantId,
      skuSnapshot: item.sku,
      kind: 'RESERVATION_RELEASE',
      deltaOnHand: 0n,
      deltaReserved: -reservation.quantity,
      onHandAfter: balance.onHand,
      reservedAfter: balance.reserved,
      referenceType: 'ORDER_RESERVATION_RELEASE',
      referenceId: order._id,
      referenceLineId: item._id,
      actorId,
      reason,
    }], { session });
  }

  const statusResult = await Order.updateOne({
    _id: order._id,
    status: 'PENDING_PAYMENT',
    version: order.version,
  }, {
    $set: {
      status: 'CANCELLED',
      cancelReason: reason,
      cancelledAt: now,
      updatedAt: now,
    },
    $push: { statusHistory: { status: 'CANCELLED', at: now, actorId, reason } },
    $inc: { version: 1 },
  }, { session, runValidators: true }).exec();
  if (statusResult.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Trạng thái đơn đã thay đổi. Tải lại đơn trước khi thử lại.');
}

export async function expirePendingOrder(orderIdValue: string, now = new Date()): Promise<boolean> {
  if (!Types.ObjectId.isValid(orderIdValue) || !Number.isFinite(now.getTime())) return false;
  const orderId = new Types.ObjectId(orderIdValue);
  return mongoose.connection.transaction(async (session) => {
    const order = await Order.findById(orderId).session(session).exec();
    if (!order || order.status !== 'PENDING_PAYMENT' || now.getTime() < order.paymentExpiresAt.getTime()) return false;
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
  if (!Types.ObjectId.isValid(customerIdValue) || !Types.ObjectId.isValid(orderIdValue) || !Number.isFinite(now.getTime())) {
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
    if (order.status === 'CANCELLED') {
      if (order.cancelReason === 'CUSTOMER_REQUEST') return { status: 'CANCELLED', reason: 'CUSTOMER_REQUEST', idempotent: true };
      return { status: 'CANCELLED', reason: 'EXPIRED', idempotent: true };
    }
    if (expectedVersion !== undefined && order.version !== expectedVersion) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại trước khi thử lại.');
    }
    if (order.status !== 'PENDING_PAYMENT') {
      throw orderConflict('ORDER_STATE_CHANGED', 'Chỉ có thể yêu cầu hủy đơn chưa thanh toán.');
    }
    const expired = now.getTime() >= order.paymentExpiresAt.getTime();
    const reason = expired ? 'EXPIRED' : 'CUSTOMER_REQUEST';
    await releaseHeldReservations(order, expired ? null : customerId, reason, now, session);
    return { status: 'CANCELLED', reason, idempotent: false };
  });
}

export async function expireDueOrdersForOwner(ownerId?: string, now = new Date(), batchSize = 100): Promise<number> {
  const filter: Record<string, unknown> = { status: 'PENDING_PAYMENT', paymentExpiresAt: { $lte: now } };
  if (ownerId && Types.ObjectId.isValid(ownerId)) filter.customerId = new Types.ObjectId(ownerId);
  const candidates = await Order.find(filter).select('_id').sort({ paymentExpiresAt: 1 }).limit(batchSize).lean().exec();
  let processed = 0;
  for (const candidate of candidates) {
    if (await expirePendingOrder(String(candidate._id), now)) processed += 1;
  }
  return processed;
}

export async function runOrderExpiryBatch(now = new Date(), batchSize = 100): Promise<number> {
  return expireDueOrdersForOwner(undefined, now, batchSize);
}
