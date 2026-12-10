import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import RefundCase from '../models/RefundCase.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import User from '../models/User.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';

/** An authenticated VNPAY receipt on a cancelled order can be assigned to a manual refund without inferring paid time. */
export async function createVnpayExceptionRefund(
  adminValue: string,
  paymentValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ refundCaseId: string; idempotent: boolean }> {
  if (
    !Types.ObjectId.isValid(adminValue) ||
    !Types.ObjectId.isValid(paymentValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Thông tin đối soát không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) => !['eventId', 'expectedOrderVersion', 'expectedPaymentVersion', 'idempotencyKey'].includes(key),
    ) ||
    typeof input.eventId !== 'string' ||
    !Types.ObjectId.isValid(input.eventId) ||
    !Number.isSafeInteger(input.expectedOrderVersion) ||
    Number(input.expectedOrderVersion) < 0 ||
    !Number.isSafeInteger(input.expectedPaymentVersion) ||
    Number(input.expectedPaymentVersion) < 0 ||
    typeof input.idempotencyKey !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(input.idempotencyKey)
  )
    throw orderInvalid('Mã receipt, phiên bản hoặc mã yêu cầu không hợp lệ.');
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(adminValue);
  const paymentId = new Types.ObjectId(paymentValue);
  const eventId = new Types.ObjectId(input.eventId);
  const key = input.idempotencyKey;
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        adminId: String(adminId),
        paymentId: String(paymentId),
        eventId: String(eventId),
        expectedOrderVersion: input.expectedOrderVersion,
        expectedPaymentVersion: input.expectedPaymentVersion,
      }),
    )
    .digest('hex');
  return mongoose.connection.transaction(async (session) => {
    if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)))
      throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được xử lý đối soát.');
    const existing = await RefundCase.findOne({ paymentId, sourceIdempotencyKey: key })
      .session(session)
      .exec();
    if (existing) {
      if (existing.sourceFingerprint !== fingerprint)
        throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
      return { refundCaseId: String(existing._id), idempotent: true };
    }
    const payment = await Payment.findById(paymentId).session(session).exec();
    if (!payment || payment.method !== 'VNPAY' || payment.providerId !== 'VNPAY' || payment.demoOnly)
      throw orderNotFound();
    const order = await Order.findById(payment.orderId).session(session).exec();
    if (
      !order ||
      order.demoOnly ||
      order.status !== 'CANCELLED' ||
      order.version !== input.expectedOrderVersion ||
      payment.version !== input.expectedPaymentVersion
    )
      throw orderConflict(
        'RECONCILIATION_VERSION_CONFLICT',
        'Đơn hàng chưa hủy hoặc trạng thái đã thay đổi.',
      );
    if (
      payment.verifiedReceivedAmountVnd !== 0n ||
      (await ReturnRefundObligation.exists({ paymentId }).session(session))
    )
      throw orderConflict(
        'REFUND_RECONCILIATION_REQUIRED',
        'Thanh toán đã phân bổ hoặc có nghĩa vụ hoàn; cần đối soát bổ sung.',
      );
    const event = await PaymentEvent.findById(eventId).session(session).exec();
    if (
      !event ||
      event.provider !== 'VNPAY' ||
      event.eventKind !== 'VERIFIED_RECEIPT' ||
      event.claimState !== 'RECONCILIATION' ||
      event.refundCaseId ||
      String(event.paymentId) !== String(paymentId) ||
      String(event.orderId) !== String(order._id) ||
      !event.paymentAttemptId ||
      !event.providerTransactionId ||
      event.currency !== 'VND' ||
      typeof event.amountVnd !== 'bigint' ||
      event.amountVnd <= 0n
    )
      throw orderConflict('RECEIPT_NOT_AVAILABLE', 'Khoản nhận không còn đủ điều kiện xử lý.');
    if (
      !(await PaymentAttempt.exists({
        _id: event.paymentAttemptId,
        paymentId,
        orderId: order._id,
        method: 'VNPAY',
        providerId: 'VNPAY',
      }).session(session))
    )
      throw orderConflict('RECEIPT_NOT_AVAILABLE', 'Không tìm thấy lần thử khớp khoản nhận.');
    if (await RefundCase.exists({ receiptEventIds: eventId }).session(session))
      throw orderConflict('RECEIPT_ALREADY_CLAIMED', 'Khoản nhận đã có hồ sơ hoàn.');
    const paymentFence = await Payment.updateOne(
      { _id: payment._id, version: payment.version, verifiedReceivedAmountVnd: 0n },
      { $inc: { version: 1 } },
      { session },
    ).exec();
    const orderFence = await Order.updateOne(
      { _id: order._id, version: order.version, status: 'CANCELLED' },
      { $inc: { version: 1 } },
      { session },
    ).exec();
    if (paymentFence.modifiedCount !== 1 || orderFence.modifiedCount !== 1)
      throw orderConflict('RECONCILIATION_VERSION_CONFLICT', 'Đơn hoặc thanh toán đã thay đổi.');
    const refundId = new Types.ObjectId();
    const claimed = await PaymentEvent.updateOne(
      { _id: event._id, claimState: 'RECONCILIATION', refundCaseId: null },
      {
        $set: {
          claimState: 'CLAIMED',
          claimedOrderId: order._id,
          refundCaseId: refundId,
          reasonCode: 'VNPAY_MANUAL_REFUND_REQUIRED',
        },
      },
      { session },
    ).exec();
    if (claimed.modifiedCount !== 1)
      throw orderConflict('RECEIPT_ALREADY_CLAIMED', 'Khoản nhận đã được xử lý.');
    await RefundCase.create(
      [
        {
          _id: refundId,
          orderId: order._id,
          paymentId,
          receiptEventIds: [eventId],
          targetAmountVnd: event.amountVnd,
          amountRefundedVnd: 0n,
          reason: 'VNPAY_CANCELLED_UNVERIFIED_TIME',
          status: 'PENDING_REVIEW',
          createdBy: adminId,
          sourceIdempotencyKey: key,
          sourceFingerprint: fingerprint,
          notes: 'VNPAY: thời điểm thanh toán chưa được xác minh; hoàn thủ công sau đối soát.',
        },
      ],
      { session },
    );
    return { refundCaseId: String(refundId), idempotent: false };
  });
}
