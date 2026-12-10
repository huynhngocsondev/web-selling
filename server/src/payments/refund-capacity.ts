import type { ClientSession, Types } from 'mongoose';
import RefundAttempt from '../models/RefundAttempt.js';
import RefundCase from '../models/RefundCase.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import VnpayDeliveryResolution from '../models/VnpayDeliveryResolution.js';
import PaymentEvent from '../models/PaymentEvent.js';
import { orderConflict } from '../orders/order-errors.js';

export const ACTIVE_REFUND_STATUSES = ['SUBMITTING', 'PENDING', 'UNKNOWN'] as const;
export async function assertNoPendingProviderRefund(paymentId: Types.ObjectId, session: ClientSession) {
  if (await RefundAttempt.exists({ paymentId, status: { $in: ACTIVE_REFUND_STATUSES } }).session(session)) {
    throw orderConflict(
      'REFUND_RESULT_UNKNOWN',
      'Có lần hoàn VNPAY chưa rõ kết quả. Cần xác minh chính lần hoàn đó trước khi hoàn tiếp.',
    );
  }
}

export async function refundCapacity(
  payment: { _id: Types.ObjectId; verifiedReceivedAmountVnd: bigint },
  session: ClientSession,
) {
  const cases = await RefundCase.find({ paymentId: payment._id }).session(session);
  const obligations = await ReturnRefundObligation.find({ paymentId: payment._id }).session(session);
  const vnpayResolutions = await VnpayDeliveryResolution.find({ paymentId: payment._id }).session(session);
  const receipts = await PaymentEvent.find({
    eventKind: 'VERIFIED_RECEIPT',
    currency: 'VND',
    demoOnly: { $ne: true },
    $or: [
      { paymentId: payment._id },
      { _id: { $in: cases.flatMap((entry) => entry.receiptEventIds) }, paymentId: null },
    ],
  }).session(session);
  const receiptTotal = receipts.reduce((sum, event) => sum + (event.amountVnd ?? 0n), 0n);
  const collected =
    receiptTotal > payment.verifiedReceivedAmountVnd ? receiptTotal : payment.verifiedReceivedAmountVnd;
  const targets = [
    ...cases.map((entry) => ({
      targetAmountVnd: entry.targetAmountVnd,
      refundedVnd: entry.amountRefundedVnd,
    })),
    ...obligations.map((entry) => ({
      targetAmountVnd: entry.targetAmountVnd,
      refundedVnd: entry.amountRefundedVnd,
    })),
    ...vnpayResolutions.map((entry) => ({
      targetAmountVnd: entry.originalTargetVnd,
      refundedVnd: entry.amountTransferredVnd,
    })),
  ];
  const allocated = targets.reduce((sum, entry) => sum + entry.targetAmountVnd, 0n);
  const refunded = targets.reduce((sum, entry) => sum + entry.refundedVnd, 0n);
  const attempts = await RefundAttempt.find({
    paymentId: payment._id,
    status: { $in: ACTIVE_REFUND_STATUSES },
  }).session(session);
  const pending = attempts.reduce((sum, entry) => sum + entry.amountVnd, 0n);
  return { allocated, refunded, collected, pending };
}

export async function listRefundAttempts(targetKind: 'CASE' | 'RETURN', targetId: string) {
  const attempts = await RefundAttempt.find({ targetKind, targetId }).sort({ createdAt: -1 }).exec();
  return attempts.map((entry) => ({
    id: String(entry._id),
    requestId: entry.requestId,
    amountVnd: entry.amountVnd.toString(),
    status: entry.status === 'SUBMITTING' ? 'UNKNOWN' : entry.status,
    reason: entry.reason,
    createdAt: entry.createdAt.toISOString(),
    reserved: ACTIVE_REFUND_STATUSES.some((status) => status === entry.status),
  }));
}
