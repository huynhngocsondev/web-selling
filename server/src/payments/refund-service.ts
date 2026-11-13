import mongoose, { Types } from 'mongoose';
import PaymentEvent from '../models/PaymentEvent.js';
import Payment from '../models/Payment.js';
import RefundCase from '../models/RefundCase.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { MANUAL_REFUND_REFERENCE_SCOPE, manualRefundReferenceEventId } from './manual-refund-reference.js';
import { assertNoPendingProviderRefund, refundCapacity } from './refund-capacity.js';

export interface RecordRefundTransferInput {
  refundCaseId: string;
  adminId: string;
  amountVnd: bigint;
  transferReference: string;
  idempotencyKey: string;
  expectedVersion: number;
  now: Date;
  actualTransferConfirmed: boolean;
  successEvidence?: string;
}

export type RecordRefundTransferResult =
  | { status: 'PARTIALLY_REFUNDED' | 'REFUNDED' | 'REPLAY'; refundCaseId: string; amountRefundedVnd: string; targetAmountVnd: string; version: number }
  ;

export async function recordRefundTransfer(
  input: RecordRefundTransferInput,
): Promise<RecordRefundTransferResult> {
  if (!Types.ObjectId.isValid(input.refundCaseId) || !Types.ObjectId.isValid(input.adminId) ||
      typeof input.amountVnd !== 'bigint' || input.amountVnd <= 0n ||
      !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0 ||
      !Number.isFinite(input.now.getTime()) || !input.transferReference.trim() || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(input.idempotencyKey) ||
      (input.successEvidence !== undefined && (typeof input.successEvidence !== 'string' || input.successEvidence.trim().length > 2000))) {
    throw orderInvalid('Thông tin xác nhận chuyển hoàn không hợp lệ.');
  }
  if (!input.actualTransferConfirmed) {
    throw orderConflict('REFUND_TRANSFER_NOT_CONFIRMED', 'Chỉ ghi nhận khoản hoàn sau khi ADMIN xác nhận tiền đã chuyển thực tế.');
  }

  try {
    return await mongoose.connection.transaction(async (session) => {
      if (!await User.exists({ _id: input.adminId, role: 'ADMIN', isActive: true }).session(session)) throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hoàn tiền.');
      const refundCase = await RefundCase.findById(input.refundCaseId).session(session).exec();
      if (!refundCase) throw orderNotFound();
      const payment = await Payment.findById(refundCase.paymentId).session(session).exec();
      if (!payment) throw orderNotFound();
      if (refundCase.demoOnly || payment.demoOnly || payment.method === 'LOCAL_SIMULATOR' || payment.providerId === 'LOCAL_SIMULATOR') {
        throw orderConflict('REFUND_DEMO_ONLY', 'Hồ sơ thanh toán mô phỏng không được ghi nhận là đã chuyển tiền thật.');
      }
      const existing = await PaymentEvent.findOne({
        eventKind: 'REFUND_TRANSFER_CONFIRMED',
        refundCaseId: refundCase._id,
        idempotencyKey: input.idempotencyKey,
      }).session(session).exec();
      if (existing) {
        if (existing.amountVnd !== input.amountVnd || existing.bankReference !== input.transferReference.trim() ||
            String(existing.actorId) !== input.adminId || (existing.refundSuccessEvidence ?? null) !== (input.successEvidence?.trim() || null)) {
          throw orderConflict('REFUND_IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu hoàn đã được dùng cho khoản chuyển khác.');
        }
        return replayResult(refundCase);
      }
      const sameTransferReference = await PaymentEvent.findOne({
        eventKind: 'REFUND_TRANSFER_CONFIRMED',
        refundCaseId: refundCase._id,
        bankReference: input.transferReference.trim(),
      }).session(session).exec();
      if (sameTransferReference) {
        if (sameTransferReference.amountVnd !== input.amountVnd || String(sameTransferReference.actorId) !== input.adminId ||
            (sameTransferReference.refundSuccessEvidence ?? null) !== (input.successEvidence?.trim() || null)) {
          throw orderConflict('REFUND_TRANSFER_ALREADY_RECORDED', 'Tham chiếu chuyển khoản này đã được dùng cho một khoản khác.');
        }
        return replayResult(refundCase);
      }
      if (await PaymentEvent.exists({ eventKind: { $in: ['REFUND_TRANSFER_CONFIRMED', 'RETURN_REFUND_TRANSFER_CONFIRMED'] },
        bankReference: input.transferReference.trim(), refundCaseId: { $ne: refundCase._id } }).session(session)) {
        throw orderConflict('REFUND_TRANSFER_ALREADY_RECORDED', 'Tham chiếu chuyển khoản này đã được ghi nhận cho hồ sơ khác.');
      }
      if (refundCase.version !== input.expectedVersion) {
        throw orderConflict('REFUND_VERSION_CONFLICT', 'Hồ sơ hoàn đã thay đổi. Hãy tải lại trước khi thử lại.');
      }
      if (refundCase.status === 'REFUNDED') throw orderConflict('REFUND_ALREADY_COMPLETE', 'Hồ sơ này đã được hoàn đủ.');
      await assertNoPendingProviderRefund(payment._id, session);
      const successEvidence = input.successEvidence?.trim() ?? '';
      if ((payment.method === 'COD' || payment.method === 'MOMO' || payment.method === 'VNPAY') && successEvidence.length < 8) {
        throw orderInvalid('Cần ghi thông tin bằng chứng thành công của khoản hoàn.');
      }
      const nextAmountRefunded = refundCase.amountRefundedVnd + input.amountVnd;
      if (nextAmountRefunded > refundCase.targetAmountVnd) {
        throw orderConflict('REFUND_AMOUNT_EXCEEDS_TARGET', 'Số tiền chuyển vượt phần còn cần hoàn.');
      }
      const order = await Order.findById(refundCase.orderId).session(session).exec();
      if (!order || String(payment.orderId) !== String(order._id) || order.demoOnly) throw orderConflict('REFUND_RECONCILIATION_REQUIRED', 'Không xác định được đơn hoặc thanh toán hợp lệ.');
      const { allocated, refunded, collected, pending } = await refundCapacity(payment, session);
      if (allocated > collected || refunded + pending + input.amountVnd > collected) throw orderConflict('REFUND_COLLECTION_CAP_EXCEEDED', 'Tổng nghĩa vụ hoặc số hoàn vượt khoản đã thu; cần đối soát.');
      const complete = nextAmountRefunded === refundCase.targetAmountVnd;
      const eventId = new Types.ObjectId();
      const paymentFence = await Payment.updateOne({ _id: payment._id, version: payment.version }, { $inc: { version: 1 } }, { session }).exec();
      const orderFence = await Order.updateOne({ _id: order._id, version: order.version, status: order.status }, { $inc: { version: 1 } }, { session }).exec();
      if (paymentFence.modifiedCount !== 1 || orderFence.modifiedCount !== 1) throw orderConflict('REFUND_VERSION_CONFLICT', 'Đơn hoặc thanh toán đã thay đổi.');
      await PaymentEvent.create([{
        _id: eventId,
        eventKind: 'REFUND_TRANSFER_CONFIRMED',
        provider: 'ADMIN_MANUAL',
        providerAccountScope: MANUAL_REFUND_REFERENCE_SCOPE,
        providerEventId: manualRefundReferenceEventId(input.transferReference),
        providerTransactionId: null,
        refundCaseId: refundCase._id,
        source: 'ADMIN_MANUAL_REFUND',
        bankReference: input.transferReference.trim(),
        refundSuccessEvidence: successEvidence || null,
        amountVnd: input.amountVnd,
        currency: 'VND',
        observedAt: input.now,
        verifiedAt: input.now,
        processedAt: input.now,
        actorId: new Types.ObjectId(input.adminId),
        processingStatus: 'PROCESSED',
        attemptCount: 0,
        claimState: 'UNCLAIMED',
        reasonCode: 'ADMIN_CONFIRMED_ACTUAL_TRANSFER',
        idempotencyKey: input.idempotencyKey,
      }], { session, ordered: true });

      const updated = await RefundCase.updateOne({
        _id: refundCase._id,
        version: input.expectedVersion,
        status: { $ne: 'REFUNDED' },
        amountRefundedVnd: refundCase.amountRefundedVnd,
      }, {
        $set: {
          amountRefundedVnd: nextAmountRefunded,
          status: complete ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
          resolvedBy: new Types.ObjectId(input.adminId),
          ...(complete ? { refundConfirmedBy: new Types.ObjectId(input.adminId), refundedAt: input.now } : {}),
        },
        $push: { eventIds: eventId },
        $inc: { version: 1 },
      }, { session, runValidators: true }).exec();
      if (updated.modifiedCount !== 1) throw orderConflict('REFUND_VERSION_CONFLICT', 'Hồ sơ hoàn đã được cập nhật bởi thao tác khác.');
      return {
        status: complete ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
        refundCaseId: String(refundCase._id),
        amountRefundedVnd: nextAmountRefunded.toString(),
        targetAmountVnd: refundCase.targetAmountVnd.toString(),
        version: refundCase.version + 1,
      };
    });
  } catch (error) {
    const duplicateKey = typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === 11000;
    if (!duplicateKey) throw error;
    const existing = await PaymentEvent.findOne({
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      refundCaseId: new Types.ObjectId(input.refundCaseId),
      $or: [
        { idempotencyKey: input.idempotencyKey },
        { bankReference: input.transferReference.trim() },
      ],
    }).lean().exec();
    if (!existing || existing.amountVnd !== input.amountVnd || existing.bankReference !== input.transferReference.trim() ||
        String(existing.actorId) !== input.adminId || (existing.refundSuccessEvidence ?? null) !== (input.successEvidence?.trim() || null)) throw orderConflict('REFUND_TRANSFER_ALREADY_RECORDED', 'Tham chiếu chuyển khoản đã được ghi nhận.');
    const refundCase = await RefundCase.findById(input.refundCaseId).lean().exec();
    if (!refundCase) throw orderNotFound();
    return replayResult(refundCase);
  }
}

function replayResult(refundCase: Pick<InstanceType<typeof RefundCase>, '_id' | 'amountRefundedVnd' | 'targetAmountVnd' | 'version'>) {
  return {
    status: 'REPLAY' as const,
    refundCaseId: String(refundCase._id),
    amountRefundedVnd: refundCase.amountRefundedVnd.toString(),
    targetAmountVnd: refundCase.targetAmountVnd.toString(),
    version: refundCase.version,
  };
}
