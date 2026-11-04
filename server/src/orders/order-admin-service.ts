import mongoose, { Types } from 'mongoose';
import InventoryIssue from '../models/InventoryIssue.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { orderConflict, orderInvalid, orderNotFound } from './order-errors.js';
import { fulfillOrderToShipping } from './order-fulfillment-service.js';
import { assertOrderTransactionReady } from './readiness.js';
import { getAdminOrder } from './order-query-service.js';

export async function transitionAdminOrder(
  adminIdValue: string,
  orderIdValue: string,
  expectedVersion: number,
  toStatus: unknown,
  now = new Date(),
) {
  if (!Types.ObjectId.isValid(adminIdValue) || !Types.ObjectId.isValid(orderIdValue) ||
      !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || !Number.isFinite(now.getTime())) {
    throw orderInvalid('Thông tin chuyển trạng thái đơn không hợp lệ.');
  }
  if (toStatus !== 'PROCESSING' && toStatus !== 'SHIPPING' && toStatus !== 'COMPLETED') {
    throw orderInvalid('Trạng thái đích không được phép.');
  }
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(adminIdValue);
  const orderId = new Types.ObjectId(orderIdValue);
  const admin = await User.findById(adminId).select('role isActive').lean().exec();
  if (!admin || !admin.isActive || admin.role !== 'ADMIN') throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được xử lý đơn hàng.');

  if (toStatus === 'SHIPPING') {
    await fulfillOrderToShipping(adminIdValue, orderIdValue, expectedVersion, now);
    return getAdminOrder(orderIdValue);
  }

  await mongoose.connection.transaction(async (session) => {
    const order = await Order.findById(orderId).session(session).exec();
    if (!order) throw orderNotFound();
    if (order.demoOnly) throw orderConflict('ORDER_DEMO_ONLY', 'Đơn dữ liệu mẫu chỉ dùng để xem, không thể cập nhật trạng thái.');
    const expectedFrom = toStatus === 'PROCESSING' ? 'CONFIRMED' : 'SHIPPING';
    if (order.version !== expectedVersion || order.status !== expectedFrom) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại trước khi thử lại.');
    }
    if (toStatus === 'COMPLETED') {
      const issue = await InventoryIssue.findOne({ orderId, status: 'POSTED' }).session(session).lean().exec();
      if (!issue) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng chưa có phiếu xuất đã ghi sổ.');
    }
    const result = await Order.updateOne({
      _id: orderId,
      status: expectedFrom,
      version: expectedVersion,
    }, {
      $set: { status: toStatus, updatedAt: now },
      $push: { statusHistory: { status: toStatus, at: now, actorId: adminId, reason: null } },
      $inc: { version: 1 },
    }, { session, runValidators: true }).exec();
    if (result.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại trước khi thử lại.');
  });
  return getAdminOrder(orderIdValue);
}
