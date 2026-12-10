import { Types, type ClientSession } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import { orderConflict } from './order-errors.js';

export type ReservationReleaseReason =
  'CUSTOMER_REQUEST' | 'EXPIRED' | 'PAID_CANCEL_APPROVED' | 'VNPAY_CUSTOMER_CANCELLED';

/** Caller owns the transaction/session; every line and the terminal Order transition commit together. */
export async function releaseHeldReservations(
  order: InstanceType<typeof Order>,
  actorId: Types.ObjectId | null,
  reason: ReservationReleaseReason,
  now: Date,
  session: ClientSession,
  reservationStatus: 'HELD' | 'ALLOCATED' = 'HELD',
): Promise<void> {
  const reservations = await InventoryReservation.find({ orderId: order._id }).session(session).exec();
  if (
    reservations.length !== order.items.length ||
    reservations.some((reservation) => reservation.status !== reservationStatus)
  ) {
    throw orderConflict(
      'ORDER_STATE_CHANGED',
      'Không thể giải phóng toàn bộ lượng hàng đang giữ cho đơn này.',
    );
  }
  const reservationByItem = new Map(
    reservations.map((reservation) => [String(reservation.orderItemId), reservation]),
  );
  for (const item of order.items) {
    const reservation = reservationByItem.get(String(item._id));
    if (
      !reservation ||
      String(reservation.variantId) !== String(item.variantId) ||
      reservation.quantity !== item.quantity
    ) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Dữ liệu giữ hàng không khớp với các dòng của đơn.');
    }
    const balanceResult = await InventoryBalance.updateOne(
      {
        variantId: reservation.variantId,
        openingStatus: 'OPENING_RECORDED',
        reserved: { $gte: reservation.quantity },
      },
      { $inc: { reserved: -reservation.quantity } },
      { session },
    ).exec();
    if (balanceResult.modifiedCount !== 1) {
      throw orderConflict('INVENTORY_CHANGED', 'Không thể giải phóng lượng giữ an toàn.');
    }
    const balance = await InventoryBalance.findOne({ variantId: reservation.variantId })
      .session(session)
      .exec();
    if (!balance || balance.reserved > balance.onHand) {
      throw orderConflict('INVENTORY_CHANGED', 'Số dư tồn kho không hợp lệ sau khi giải phóng.');
    }
    reservation.status = 'RELEASED';
    await reservation.save({ session });
    await InventoryMovement.create(
      [
        {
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
        },
      ],
      { session },
    );
  }

  const statusResult = await Order.updateOne(
    {
      _id: order._id,
      status: order.status,
      version: order.version,
    },
    {
      $set: {
        status: 'CANCELLED',
        cancelReason: reason,
        cancelledAt: now,
        updatedAt: now,
      },
      $push: { statusHistory: { status: 'CANCELLED', at: now, actorId, reason } },
      $inc: { version: 1 },
    },
    { session, runValidators: true },
  ).exec();
  if (statusResult.modifiedCount !== 1)
    throw orderConflict('ORDER_STATE_CHANGED', 'Trạng thái đơn đã thay đổi. Tải lại đơn trước khi thử lại.');
}
