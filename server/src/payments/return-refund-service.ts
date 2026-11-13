import mongoose, { Types } from 'mongoose';
import User from '../models/User.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentEvent from '../models/PaymentEvent.js';
import RefundCase from '../models/RefundCase.js';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import { MANUAL_REFUND_REFERENCE_SCOPE, manualRefundReferenceEventId } from './manual-refund-reference.js';
import { assertNoPendingProviderRefund } from './refund-capacity.js';

interface Input {
  adminId: string; obligationId: string; expectedVersion: number; amountVnd: bigint;
  transferReference: string; idempotencyKey: string; actualTransferConfirmed: boolean; now: Date; successEvidence?: string;
}
let afterRefundEventTestHook: (() => void | Promise<void>) | undefined;
export function setAfterReturnRefundEventTestHook(hook?: () => void | Promise<void>): () => void {
  const previous = afterRefundEventTestHook; afterRefundEventTestHook = hook;
  return () => { afterRefundEventTestHook = previous; };
}

/** Internal manual attestation; the caller must only set actualTransferConfirmed after an actual external transfer. */
export async function recordReturnRefundTransfer(input: Input): Promise<{ status: 'REFUNDED' | 'PARTIALLY_REFUNDED' | 'REPLAY'; amountRefundedVnd: string }> {
  if (!Types.ObjectId.isValid(input.adminId) || !Types.ObjectId.isValid(input.obligationId) ||
      !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0 || typeof input.amountVnd !== 'bigint' || input.amountVnd <= 0n ||
      typeof input.transferReference !== 'string' || !input.transferReference.trim() || input.transferReference.length > 120 ||
      typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(input.idempotencyKey) || !Number.isFinite(input.now.getTime()) ||
      (input.successEvidence !== undefined && (typeof input.successEvidence !== 'string' || input.successEvidence.trim().length > 2000))) throw orderInvalid('Thông tin hoàn tiền không hợp lệ.');
  if (!input.actualTransferConfirmed) throw orderConflict('REFUND_TRANSFER_NOT_CONFIRMED', 'Chỉ ghi nhận sau khi tiền đã chuyển thực tế.');
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(input.adminId); const obligationId = new Types.ObjectId(input.obligationId);
  try { return await mongoose.connection.transaction(async (session) => {
    if (!await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)) throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hoàn tiền.');
    const obligation = await ReturnRefundObligation.findById(obligationId).session(session).exec();
    if (!obligation) throw orderNotFound();
    const existing = await PaymentEvent.findOne({ eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED', paymentId: obligation.paymentId, idempotencyKey: input.idempotencyKey }).session(session).exec();
    if (existing) {
      if (String(existing.returnRefundObligationId) !== String(obligationId) || existing.amountVnd !== input.amountVnd || existing.bankReference !== input.transferReference.trim() ||
          String(existing.actorId) !== input.adminId || (existing.refundSuccessEvidence ?? null) !== (input.successEvidence?.trim() || null)) throw orderConflict('REFUND_IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho khoản hoàn khác.');
      return { status: 'REPLAY' as const, amountRefundedVnd: obligation.amountRefundedVnd.toString() };
    }
    if (await PaymentEvent.exists({ eventKind: { $in: ['RETURN_REFUND_TRANSFER_CONFIRMED', 'REFUND_TRANSFER_CONFIRMED'] }, bankReference: input.transferReference.trim() }).session(session)) throw orderConflict('REFUND_TRANSFER_ALREADY_RECORDED', 'Tham chiếu chuyển tiền đã được ghi nhận.');
    if (obligation.version !== input.expectedVersion || obligation.status === 'REFUNDED') throw orderConflict('REFUND_VERSION_CONFLICT', 'Nghĩa vụ hoàn đã thay đổi.');
    const payment = await Payment.findById(obligation.paymentId).session(session).exec();
    const order = await Order.findById(obligation.orderId).session(session).exec();
    const request = await CustomerReturnRequest.findById(obligation.requestId).session(session).exec();
     const validReturn = (payment?.method === 'COD' || ((payment?.method === 'MOMO' || payment?.method === 'VNPAY') && payment.providerId === payment.method)) && order?.status === 'COMPLETED' && request?.type === 'RETURN_DELIVERED';
     const validCancellation = (payment?.method === 'MOMO' || payment?.method === 'VNPAY') && payment.providerId === payment.method && order?.status === 'CANCELLED' && order.cancelReason === 'PAID_CANCEL_APPROVED' && request?.type === 'CANCEL_PAID_BEFORE_SHIPPING';
    if (!payment || payment.status !== 'PAID' || payment.demoOnly || !order || order.demoOnly || (!validReturn && !validCancellation) ||
        !request || request.status !== 'REFUND_PENDING' || String(payment.orderId) !== String(order._id) || String(request.orderId) !== String(order._id)) throw orderConflict('REFUND_NOT_ELIGIBLE', 'Không thể ghi nhận hoàn cho trạng thái hiện tại.');
    const successEvidence = input.successEvidence?.trim() ?? '';
    if (successEvidence.length < 8) throw orderInvalid('Cần ghi thông tin bằng chứng thành công của khoản hoàn.');
    if (await RefundCase.exists({ paymentId: payment._id }).session(session)) throw orderConflict('REFUND_RECONCILIATION_REQUIRED', 'Khoản hoàn cũ cần đối soát.');
    await assertNoPendingProviderRefund(payment._id, session);
    const all = await ReturnRefundObligation.find({ paymentId: payment._id }).session(session).exec();
    const allocated = all.reduce((sum, entry) => sum + entry.targetAmountVnd, 0n);
    const refunded = all.reduce((sum, entry) => sum + entry.amountRefundedVnd, 0n);
    const next = obligation.amountRefundedVnd + input.amountVnd;
    if (allocated > payment.verifiedReceivedAmountVnd || refunded + input.amountVnd > payment.verifiedReceivedAmountVnd || next > obligation.targetAmountVnd) throw orderConflict('REFUND_AMOUNT_EXCEEDS_TARGET', 'Số tiền hoàn vượt phần được hoàn.');
    const paymentFence = await Payment.updateOne({ _id: payment._id, version: payment.version, status: 'PAID' }, { $inc: { version: 1 } }, { session }).exec();
    const orderFence = await Order.updateOne({ _id: order._id, version: order.version, status: order.status }, { $inc: { version: 1 } }, { session }).exec();
    if (paymentFence.modifiedCount !== 1 || orderFence.modifiedCount !== 1) throw orderConflict('REFUND_VERSION_CONFLICT', 'Đơn hoặc thanh toán đã thay đổi.');
    const [event] = await PaymentEvent.create([{ eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED', provider: 'ADMIN_MANUAL', providerAccountScope: MANUAL_REFUND_REFERENCE_SCOPE,
      providerEventId: manualRefundReferenceEventId(input.transferReference), source: 'ADMIN_MANUAL_REFUND', refundSuccessEvidence: successEvidence,
      returnRefundObligationId: obligationId, paymentId: payment._id, orderId: order._id, bankReference: input.transferReference.trim(),
      amountVnd: input.amountVnd, currency: 'VND', observedAt: input.now, verifiedAt: input.now, processedAt: input.now,
      actorId: adminId, processingStatus: 'PROCESSED', claimState: 'UNCLAIMED', reasonCode: 'ADMIN_CONFIRMED_ACTUAL_TRANSFER', idempotencyKey: input.idempotencyKey }], { session });
    await afterRefundEventTestHook?.();
    const complete = next === obligation.targetAmountVnd;
    obligation.amountRefundedVnd = next; obligation.status = complete ? 'REFUNDED' : 'PARTIALLY_REFUNDED'; obligation.version += 1;
    obligation.refundEventIds.push(event!._id);
    if (complete) { obligation.refundConfirmedBy = adminId; obligation.refundedAt = input.now; request.status = 'COMPLETED'; request.version += 1; request.history.push({ status: 'COMPLETED', at: input.now, actorId: adminId, reason: 'REFUND_CONFIRMED' }); await request.save({ session }); }
    await obligation.save({ session });
    return { status: complete ? 'REFUNDED' as const : 'PARTIALLY_REFUNDED' as const, amountRefundedVnd: next.toString() };
  }); } catch (error) {
    if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)) throw error;
    const existing = await PaymentEvent.findOne({ eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED', returnRefundObligationId: obligationId, idempotencyKey: input.idempotencyKey }).exec();
    if (existing && existing.amountVnd === input.amountVnd && existing.bankReference === input.transferReference.trim() && String(existing.actorId) === input.adminId &&
        (existing.refundSuccessEvidence ?? null) === (input.successEvidence?.trim() || null)) {
      const obligation = await ReturnRefundObligation.findById(obligationId).exec(); if (!obligation) throw orderNotFound();
      return { status: 'REPLAY', amountRefundedVnd: obligation.amountRefundedVnd.toString() };
    }
    throw orderConflict('REFUND_TRANSFER_ALREADY_RECORDED', 'Tham chiếu chuyển tiền đã được ghi nhận.');
  }
}
