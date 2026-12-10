import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import User from '../models/User.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import RefundCase from '../models/RefundCase.js';
import CustomerReturnRequest, { ACTIVE_RETURN_REQUEST_STATUSES } from '../models/CustomerReturnRequest.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import { orderConflict, orderInvalid, orderNotFound } from './order-errors.js';
import { assertOrderTransactionReady } from './readiness.js';
import { releaseHeldReservations } from './order-reservation-release.js';

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function createPaidCancellation(
  customerValue: string,
  orderValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ id: string; idempotent: boolean }> {
  if (
    !Types.ObjectId.isValid(customerValue) ||
    !Types.ObjectId.isValid(orderValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Thông tin yêu cầu hủy không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => !['expectedOrderVersion', 'idempotencyKey', 'reason'].includes(key)) ||
    !Number.isSafeInteger(input.expectedOrderVersion) ||
    Number(input.expectedOrderVersion) < 0 ||
    typeof input.idempotencyKey !== 'string' ||
    !KEY.test(input.idempotencyKey) ||
    typeof input.reason !== 'string' ||
    !input.reason.trim() ||
    input.reason.length > 2000
  )
    throw orderInvalid('Cần lý do, mã yêu cầu và phiên bản đơn hợp lệ.');
  assertOrderTransactionReady();
  const customerId = new Types.ObjectId(customerValue);
  const orderId = new Types.ObjectId(orderValue);
  const reason = input.reason.trim();
  const key = input.idempotencyKey;
  if (!(await User.exists({ _id: customerId, role: 'CUSTOMER', isActive: true }))) throw orderNotFound();
  const fingerprint = hash({
    type: 'CANCEL_PAID_BEFORE_SHIPPING',
    customerId: String(customerId),
    orderId: String(orderId),
    reason,
  });
  const replay = async () => {
    const existing = await CustomerReturnRequest.findOne({ orderId, customerId, idempotencyKey: key }).exec();
    if (!existing) return undefined;
    if (existing.requestFingerprint !== fingerprint)
      throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
    return { id: String(existing._id), idempotent: true };
  };
  const prior = await replay();
  if (prior) return prior;
  const requestId = new Types.ObjectId();
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: customerId, role: 'CUSTOMER', isActive: true }).session(session)))
        throw orderNotFound();
      const order = await Order.findOne({ _id: orderId, customerId }).session(session).exec();
      if (!order) throw orderNotFound();
      if (
        order.demoOnly ||
        !['CONFIRMED', 'PROCESSING'].includes(order.status) ||
        order.version !== input.expectedOrderVersion
      )
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn đã thay đổi hoặc đã bàn giao.');
      const payment = await Payment.findOne({ orderId, customerId, method: 'VNPAY', status: 'PAID' })
        .session(session)
        .exec();
      if (
        !payment ||
        payment.method !== 'VNPAY' ||
        payment.providerId !== payment.method ||
        payment.demoOnly ||
        payment.amountDueVnd !== order.totalVnd ||
        payment.verifiedReceivedAmountVnd !== order.totalVnd
      )
        throw orderConflict('CANCELLATION_NOT_ELIGIBLE', 'Đơn chưa có thanh toán VNPAY hợp lệ.');
      if (
        await CustomerReturnRequest.exists({
          orderId,
          status: { $in: ACTIVE_RETURN_REQUEST_STATUSES },
        }).session(session)
      )
        throw orderConflict('RETURN_REQUEST_ACTIVE', 'Đơn đang có yêu cầu chưa hoàn tất.');
      const fence = await Order.updateOne(
        { _id: orderId, customerId, status: order.status, version: order.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi.');
      await CustomerReturnRequest.create(
        [
          {
            _id: requestId,
            orderId,
            customerId,
            paymentId: payment._id,
            type: 'CANCEL_PAID_BEFORE_SHIPPING',
            idempotencyKey: key,
            requestFingerprint: fingerprint,
            reason,
            status: 'SUBMITTED',
            lines: [],
            history: [{ status: 'SUBMITTED', at: now, actorId: customerId, reason: null }],
            version: 0,
          },
        ],
        { session },
      );
    });
  } catch (error) {
    const existing = await replay();
    if (existing) return existing;
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)
      throw orderConflict('RETURN_REQUEST_ACTIVE', 'Đơn đang có yêu cầu chưa hoàn tất.');
    throw error;
  }
  return { id: String(requestId), idempotent: false };
}

export async function reviewPaidCancellation(
  adminValue: string,
  requestValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ id: string; status: 'REJECTED' | 'REFUND_PENDING' | 'COMPLETED'; version: number }> {
  if (
    !Types.ObjectId.isValid(adminValue) ||
    !Types.ObjectId.isValid(requestValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Thông tin xử lý không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) => !['expectedVersion', 'idempotencyKey', 'decision', 'reason'].includes(key),
    ) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    Number(input.expectedVersion) < 0 ||
    typeof input.idempotencyKey !== 'string' ||
    !KEY.test(input.idempotencyKey) ||
    !['APPROVE', 'REJECT'].includes(String(input.decision)) ||
    typeof input.reason !== 'string' ||
    !input.reason.trim() ||
    input.reason.length > 2000
  )
    throw orderInvalid('Cần quyết định, lý do và mã yêu cầu hợp lệ.');
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(adminValue);
  const requestId = new Types.ObjectId(requestValue);
  const reason = input.reason.trim();
  const key = input.idempotencyKey;
  const fingerprint = hash({
    action: 'paid-cancel-review',
    actor: String(adminId),
    expectedVersion: input.expectedVersion,
    decision: input.decision,
    reason,
  });
  return mongoose.connection.transaction(async (session) => {
    if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)))
      throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được duyệt yêu cầu.');
    const request = await CustomerReturnRequest.findById(requestId).session(session).exec();
    if (!request || request.type !== 'CANCEL_PAID_BEFORE_SHIPPING') throw orderNotFound();
    if (request.reviewReceipt?.key === key) {
      if (request.reviewReceipt.fingerprint !== fingerprint)
        throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
      return {
        id: String(request._id),
        status: request.reviewReceipt.status as 'REJECTED' | 'REFUND_PENDING' | 'COMPLETED',
        version: request.reviewReceipt.version,
      };
    }
    if (request.idempotencyKey === key || request.inspectionReceipt?.key === key)
      throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho thao tác khác.');
    if (request.status !== 'SUBMITTED' || request.version !== input.expectedVersion)
      throw orderConflict('RETURN_STATE_CHANGED', 'Yêu cầu đã thay đổi.');
    const order = await Order.findById(request.orderId).session(session).exec();
    const payment = await Payment.findById(request.paymentId).session(session).exec();
    if (
      !order ||
      order.demoOnly ||
      !['CONFIRMED', 'PROCESSING'].includes(order.status) ||
      !payment ||
      payment.method !== 'VNPAY' ||
      payment.providerId !== payment.method ||
      payment.status !== 'PAID' ||
      payment.demoOnly ||
      String(payment.orderId) !== String(order._id) ||
      payment.amountDueVnd !== order.totalVnd ||
      payment.verifiedReceivedAmountVnd !== order.totalVnd
    )
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hoặc thanh toán đã thay đổi.');
    let status: 'REJECTED' | 'REFUND_PENDING' | 'COMPLETED';
    if (input.decision === 'REJECT') {
      const fence = await Order.updateOne(
        { _id: order._id, status: order.status, version: order.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi.');
      status = 'REJECTED';
    } else {
      if (
        (await RefundCase.exists({ paymentId: payment._id }).session(session)) ||
        (await ReturnRefundObligation.exists({ paymentId: payment._id }).session(session))
      )
        throw orderConflict('REFUND_RECONCILIATION_REQUIRED', 'Khoản hoàn trước đó cần đối soát.');
      const paymentFence = await Payment.updateOne(
        {
          _id: payment._id,
          status: 'PAID',
          version: payment.version,
          verifiedReceivedAmountVnd: order.totalVnd,
        },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (paymentFence.modifiedCount !== 1)
        throw orderConflict('ORDER_STATE_CHANGED', 'Thanh toán đã thay đổi.');
      await releaseHeldReservations(order, adminId, 'PAID_CANCEL_APPROVED', now, session, 'ALLOCATED');
      if (order.totalVnd > 0n)
        await ReturnRefundObligation.create(
          [
            {
              requestId: request._id,
              orderId: order._id,
              paymentId: payment._id,
              targetAmountVnd: order.totalVnd,
              shippingAmountVnd: order.shippingFeeVnd,
              lines: order.items.map((item) => ({
                orderItemId: item._id,
                quantity: item.quantity,
                amountVnd: item.lineTotalVnd,
              })),
            },
          ],
          { session },
        );
      status = order.totalVnd > 0n ? 'REFUND_PENDING' : 'COMPLETED';
    }
    request.status = status;
    request.version += 1;
    request.reviewReceipt = { key, fingerprint, status, version: request.version };
    request.history.push({ status, at: now, actorId: adminId, reason });
    await request.save({ session });
    return { id: String(request._id), status, version: request.version };
  });
}
