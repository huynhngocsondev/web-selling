import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { config } from '../config.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentEvent from '../models/PaymentEvent.js';
import RefundAttempt from '../models/RefundAttempt.js';
import RefundCase from '../models/RefundCase.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import { orderConflict, orderNotFound } from '../orders/order-errors.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import { refundCapacity } from './refund-capacity.js';
import { interpretVnpayRefundResponse } from './providers/vnpay-legacy-refund-contract.js';

async function target(kind: 'CASE' | 'RETURN', id: string | Types.ObjectId, session: mongoose.ClientSession) {
  return kind === 'CASE'
    ? RefundCase.findById(id).session(session).exec()
    : ReturnRefundObligation.findById(id).session(session).exec();
}
function result(attempt: InstanceType<typeof RefundAttempt>) {
  return {
    id: String(attempt._id),
    requestId: attempt.requestId,
    status: attempt.status === 'SUBMITTING' ? 'UNKNOWN' : attempt.status,
    amountVnd: attempt.amountVnd.toString(),
    reason: attempt.reason,
  };
}
async function fence(
  payment: InstanceType<typeof Payment>,
  order: InstanceType<typeof Order>,
  session: mongoose.ClientSession,
) {
  const p = await Payment.updateOne(
    { _id: payment._id, version: payment.version },
    { $inc: { version: 1 } },
    { session },
  );
  const o = await Order.updateOne(
    { _id: order._id, version: order.version, status: order.status },
    { $inc: { version: 1 } },
    { session },
  );
  if (p.modifiedCount !== 1 || o.modifiedCount !== 1)
    throw orderConflict('REFUND_VERSION_CONFLICT', 'Đơn hoặc thanh toán đã thay đổi.');
}

/** Internal verification for a response belonging to a historical, already-submitted refund attempt. */
export async function verifyVnpayRefundResult(attemptId: string, raw: unknown) {
  const provider = config.vnpayLegacyVerification;
  if (!provider.tmnCode || !provider.hashSecret)
    throw orderConflict(
      'VNPAY_REFUND_UNAVAILABLE',
      'Thiếu cấu hình backend để xác minh attempt VNPAY lịch sử.',
    );
  const tmnCode = provider.tmnCode;
  const hashSecret = provider.hashSecret;
  assertOrderTransactionReady();
  return mongoose.connection.transaction(async (session) => {
    const attempt = await RefundAttempt.findById(attemptId).session(session);
    if (!attempt) throw orderNotFound();
    const response =
      raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    let status = interpretVnpayRefundResponse(raw, {
      tmnCode: attempt.tmnCode,
      hashSecret,
      txnRef: attempt.txnRef,
      amountVnd: attempt.amountVnd,
      transactionType: attempt.transactionType,
    });
    if (response.vnp_OrderInfo !== attempt.orderInfo || tmnCode !== attempt.tmnCode) status = 'INVALID';
    if (attempt.status === 'SUCCEEDED_VERIFIED' || attempt.status === 'FAILED_CONFIRMED')
      return result(attempt);
    const payment = await Payment.findById(attempt.paymentId).session(session);
    const order = await Order.findById(attempt.orderId).session(session);
    const entry = await target(attempt.targetKind, attempt.targetId, session);
    if (
      !payment ||
      !order ||
      !entry ||
      String(payment.orderId) !== String(order._id) ||
      String(entry.paymentId) !== String(payment._id)
    )
      throw orderConflict('REFUND_RECONCILIATION_REQUIRED', 'Liên kết hoàn tiền không hợp lệ.');
    await fence(payment, order, session);
    if (status === 'SUCCEEDED_VERIFIED') {
      const capacity = await refundCapacity(payment, session);
      if (
        capacity.allocated > capacity.collected ||
        capacity.refunded + capacity.pending > capacity.collected ||
        entry.amountRefundedVnd + attempt.amountVnd > entry.targetAmountVnd
      )
        throw orderConflict('REFUND_COLLECTION_CAP_EXCEEDED', 'Cần đối soát hạn mức hoàn.');
      const [event] = await PaymentEvent.create(
        [
          {
            eventKind: 'PROVIDER_REFUND_CONFIRMED',
            provider: 'VNPAY',
            providerAccountScope: attempt.tmnCode,
            providerEventId: `refund:${String(response.vnp_TransactionNo)}`,
            providerTransactionId: String(response.vnp_TransactionNo),
            paymentId: payment._id,
            orderId: order._id,
            refundCaseId: attempt.targetKind === 'CASE' ? entry._id : null,
            returnRefundObligationId: attempt.targetKind === 'RETURN' ? entry._id : null,
            source: 'VNPAY_REFUND_RESPONSE',
            amountVnd: attempt.amountVnd,
            currency: 'VND',
            verifiedAt: new Date(),
            observedAt: new Date(),
            processedAt: new Date(),
            actorId: attempt.actorId,
            processingStatus: 'PROCESSED',
            reasonCode: 'SIGNED_REFUND_SUCCESS',
            idempotencyKey: attempt.requestId,
          },
        ],
        { session },
      );
      entry.amountRefundedVnd += attempt.amountVnd;
      const complete = entry.amountRefundedVnd === entry.targetAmountVnd;
      entry.status = complete ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      entry.version += 1;
      if ('refundEventIds' in entry) entry.refundEventIds.push(event!._id);
      else entry.eventIds.push(event!._id);
      if (complete) {
        entry.refundConfirmedBy = attempt.actorId;
        entry.refundedAt = new Date();
        if ('requestId' in entry) {
          const request = await CustomerReturnRequest.findById(entry.requestId).session(session);
          if (!request || request.status !== 'REFUND_PENDING')
            throw orderConflict('REFUND_RECONCILIATION_REQUIRED', 'Yêu cầu hoàn đã thay đổi.');
          request.status = 'COMPLETED';
          request.version += 1;
          request.history.push({
            status: 'COMPLETED',
            at: new Date(),
            actorId: attempt.actorId,
            reason: 'VNPAY_REFUND_CONFIRMED',
          });
          await request.save({ session });
        }
      }
      await entry.save({ session });
      attempt.providerRefundId = String(response.vnp_TransactionNo);
    }
    attempt.status = status === 'INVALID' ? 'UNKNOWN' : status;
    attempt.reason = ['SUCCEEDED_VERIFIED', 'FAILED_CONFIRMED'].includes(status)
      ? 'SIGNED_REFUND_TERMINAL'
      : 'REFUND_QUERY_CONTRACT_UNVERIFIED';
    attempt.responseFingerprint = createHash('sha256')
      .update(JSON.stringify(raw ?? null))
      .digest('hex');
    attempt.version += 1;
    await attempt.save({ session });
    return result(attempt);
  });
}
