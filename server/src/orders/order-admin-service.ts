import mongoose, { Types } from 'mongoose';
import { createHash } from 'node:crypto';
import InventoryIssue from '../models/InventoryIssue.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import User from '../models/User.js';
import InventoryReservation from '../models/InventoryReservation.js';
import { orderConflict, orderInvalid, orderNotFound } from './order-errors.js';
import { assertMatchingPostedIssue, fulfillOrderToShipping } from './order-fulfillment-service.js';
import { assertOrderTransactionReady } from './readiness.js';
import { getAdminOrder } from './order-query-service.js';
import { costStockTransitionStaged } from '../inventory/cost-stock-transition.js';
import { recordCompletedSaleEvents } from './order-cost-sale-service.js';
import DeliveryLossBatch from '../models/DeliveryLossBatch.js';
import FailedDeliveryReturn from '../models/FailedDeliveryReturn.js';
import BusinessEvent from '../models/BusinessEvent.js';
import CustomerReturnRequest, { ACTIVE_RETURN_REQUEST_STATUSES } from '../models/CustomerReturnRequest.js';

let afterCodCollectionTestHook: (() => void | Promise<void>) | undefined;
export function setAfterCodCollectionTestHook(hook?: () => void | Promise<void>): () => void {
  const previous = afterCodCollectionTestHook;
  afterCodCollectionTestHook = hook;
  return () => {
    afterCodCollectionTestHook = previous;
  };
}

export async function recordCodDeliveryFailure(
  adminIdValue: string,
  orderIdValue: string,
  raw: unknown,
  now = new Date(),
) {
  if (
    !Types.ObjectId.isValid(adminIdValue) ||
    !Types.ObjectId.isValid(orderIdValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Thông tin giao hàng không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => !['expectedVersion', 'reason', 'idempotencyKey'].includes(key)) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    Number(input.expectedVersion) < 0 ||
    typeof input.reason !== 'string' ||
    !input.reason.trim() ||
    input.reason.length > 2000 ||
    typeof input.idempotencyKey !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(input.idempotencyKey)
  )
    throw orderInvalid('Cần phiên bản, lý do và mã yêu cầu hợp lệ.');
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(adminIdValue);
  const orderId = new Types.ObjectId(orderIdValue);
  const reason = input.reason.trim();
  const key = input.idempotencyKey;
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        adminId: String(adminId),
        orderId: String(orderId),
        expectedVersion: input.expectedVersion,
        reason,
      }),
    )
    .digest('hex');
  const result = await mongoose.connection.transaction(async (session) => {
    if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)))
      throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận giao thất bại.');
    const order = await Order.findById(orderId).session(session).exec();
    if (!order) throw orderNotFound();
    if (order.deliveryFailureAction?.key === key) {
      if (order.deliveryFailureAction.fingerprint !== fingerprint)
        throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
      return { idempotent: true };
    }
    if (
      order.demoOnly ||
      order.deadlinePolicyVersion !== 'COD_V1' ||
      order.status !== 'SHIPPING' ||
      order.version !== input.expectedVersion
    )
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn không còn ở trạng thái có thể ghi giao thất bại.');
    const issue = await InventoryIssue.findOne({ orderId }).session(session).exec();
    assertMatchingPostedIssue(order, issue);
    const reservations = await InventoryReservation.find({ orderId }).session(session).exec();
    if (
      reservations.length !== order.items.length ||
      order.items.some(
        (item) =>
          !reservations.some(
            (entry) =>
              String(entry.orderItemId) === String(item._id) &&
              String(entry.variantId) === String(item.variantId) &&
              entry.quantity === item.quantity &&
              entry.status === 'CONSUMED',
          ),
      )
    )
      throw orderConflict('ORDER_STATE_CHANGED', 'Phiếu xuất và trạng thái giữ hàng không khớp.');
    const payment = await Payment.updateOne(
      { orderId, method: 'COD', status: 'UNPAID', verifiedReceivedAmountVnd: 0n },
      { $set: { status: 'CANCELLED' }, $inc: { version: 1 } },
      { session },
    ).exec();
    if (payment.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Thanh toán đã thay đổi.');
    const update = await Order.updateOne(
      { _id: orderId, status: 'SHIPPING', version: input.expectedVersion },
      {
        $set: {
          status: 'CANCELLED',
          cancelReason: 'DELIVERY_FAILED',
          cancelledAt: now,
          deliveryFailureAction: { key, fingerprint, reason, actorId: adminId, at: now },
        },
        $push: {
          statusHistory: { status: 'CANCELLED', at: now, actorId: adminId, reason: 'DELIVERY_FAILED' },
        },
        $inc: { version: 1 },
      },
      { session, runValidators: true },
    ).exec();
    if (update.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi.');
    return { idempotent: false };
  });
  return { ...result, order: await getAdminOrder(orderIdValue) };
}

export async function transitionAdminOrder(
  adminIdValue: string,
  orderIdValue: string,
  expectedVersion: number,
  toStatus: unknown,
  now = new Date(),
) {
  if (
    !Types.ObjectId.isValid(adminIdValue) ||
    !Types.ObjectId.isValid(orderIdValue) ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    !Number.isFinite(now.getTime())
  ) {
    throw orderInvalid('Thông tin chuyển trạng thái đơn không hợp lệ.');
  }
  if (toStatus !== 'PROCESSING' && toStatus !== 'SHIPPING' && toStatus !== 'COMPLETED') {
    throw orderInvalid('Trạng thái đích không được phép.');
  }
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(adminIdValue);
  const orderId = new Types.ObjectId(orderIdValue);
  const admin = await User.findById(adminId).select('role isActive').lean().exec();
  if (!admin || !admin.isActive || admin.role !== 'ADMIN')
    throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được xử lý đơn hàng.');

  if (toStatus === 'SHIPPING') {
    await fulfillOrderToShipping(adminIdValue, orderIdValue, expectedVersion, now);
    return getAdminOrder(orderIdValue);
  }

  await mongoose.connection.transaction(async (session) => {
    const order = await Order.findById(orderId).session(session).exec();
    if (!order) throw orderNotFound();
    if (order.demoOnly)
      throw orderConflict(
        'ORDER_DEMO_ONLY',
        'Đơn dữ liệu mẫu chỉ dùng để xem, không thể cập nhật trạng thái.',
      );
    if (
      toStatus === 'COMPLETED' &&
      order.deadlinePolicyVersion === 'COD_V1' &&
      order.status === 'COMPLETED'
    ) {
      const existing = await Payment.findOne({
        orderId,
        method: 'COD',
        status: 'PAID',
        codCollectedAt: { $ne: null },
        codCollectedBy: { $ne: null },
      })
        .session(session)
        .lean()
        .exec();
      if (!existing)
        throw orderConflict('ORDER_STATE_CHANGED', 'Không tìm thấy ghi nhận thu tiền COD hợp lệ.');
      return;
    }
    const expectedFrom = toStatus === 'PROCESSING' ? 'CONFIRMED' : 'SHIPPING';
    if (order.version !== expectedVersion || order.status !== expectedFrom) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại trước khi thử lại.');
    }
    if (
      toStatus === 'PROCESSING' &&
      (await CustomerReturnRequest.exists({
        orderId,
        type: 'CANCEL_PAID_BEFORE_SHIPPING',
        status: { $in: ACTIVE_RETURN_REQUEST_STATUSES },
      }).session(session))
    ) {
      throw orderConflict(
        'RETURN_REQUEST_ACTIVE',
        'Đơn đang có yêu cầu hủy chờ xử lý. Hãy kiểm tra tại mục Hoàn tiền.',
      );
    }
    if (toStatus === 'COMPLETED') {
      const issue = await InventoryIssue.findOne({ orderId, status: 'POSTED' }).session(session).exec();
      if (!issue) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng chưa có phiếu xuất đã ghi sổ.');
      if (costStockTransitionStaged()) {
        if (await FailedDeliveryReturn.exists({ orderId }).session(session)) {
          throw orderConflict(
            'DELIVERY_RETURN_RECORDED',
            'Hàng đã nhận lại vào kho; không thể đánh dấu đã giao cho khách.',
          );
        }
        const losses = await DeliveryLossBatch.find({ orderId }).session(session).exec();
        const found = await BusinessEvent.find({
          orderId,
          sourceType: 'DELIVERY_LOSS_FOUND',
          kind: 'LOSS_COMPENSATION',
        })
          .session(session)
          .exec();
        const lostQty = losses.flatMap((batch) => batch.lines).reduce((sum, line) => sum + line.quantity, 0n);
        const foundQty = found.reduce((sum, event) => sum + event.quantity, 0n);
        if (foundQty > lostQty || lostQty !== foundQty) {
          throw orderConflict(
            'DELIVERY_LOSS_UNRESOLVED',
            'Đơn còn hàng được xác nhận thất lạc; chưa thể hoàn tất giao hàng.',
          );
        }
      }
      if (order.deadlinePolicyVersion === 'COD_V1') {
        const payment = await Payment.updateOne(
          {
            orderId,
            method: 'COD',
            status: 'UNPAID',
            amountDueVnd: order.totalVnd,
            verifiedReceivedAmountVnd: 0n,
          },
          {
            $set: {
              status: 'PAID',
              verifiedReceivedAmountVnd: order.totalVnd,
              codCollectedAt: now,
              codCollectedBy: adminId,
              updatedAt: now,
            },
            $inc: { version: 1 },
          },
          { session, runValidators: true },
        ).exec();
        if (payment.modifiedCount !== 1)
          throw orderConflict('ORDER_STATE_CHANGED', 'Thanh toán COD đã thay đổi hoặc không hợp lệ.');
        await afterCodCollectionTestHook?.();
      }
    }
    const result = await Order.updateOne(
      {
        _id: orderId,
        status: expectedFrom,
        version: expectedVersion,
        ...(toStatus === 'COMPLETED' ? { deliveredAt: null } : {}),
      },
      {
        $set: { status: toStatus, updatedAt: now, ...(toStatus === 'COMPLETED' ? { deliveredAt: now } : {}) },
        $push: {
          statusHistory: {
            status: toStatus,
            at: now,
            actorId: adminId,
            reason:
              toStatus === 'COMPLETED' && order.deadlinePolicyVersion === 'COD_V1' ? 'COD_COLLECTED' : null,
          },
        },
        $inc: { version: 1 },
      },
      { session, runValidators: true },
    ).exec();
    if (result.modifiedCount !== 1)
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại trước khi thử lại.');
    if (toStatus === 'COMPLETED' && costStockTransitionStaged()) {
      const issue = await InventoryIssue.findOne({ orderId, status: 'POSTED' }).session(session).exec();
      await recordCompletedSaleEvents(order, issue, adminId, now, session);
    }
  });
  return getAdminOrder(orderIdValue);
}
