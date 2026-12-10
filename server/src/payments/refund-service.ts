import mongoose, { Types } from 'mongoose';
import PaymentEvent from '../models/PaymentEvent.js';
import Payment from '../models/Payment.js';
import RefundCase from '../models/RefundCase.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { MANUAL_REFUND_REFERENCE_SCOPE, manualRefundReferenceEventId } from './manual-refund-reference.js';
import { assertNoPendingProviderRefund, refundCapacity } from './refund-capacity.js';
import { randomBytes } from 'node:crypto';
import { attachRefundEvidence } from './refund-evidence-service.js';

export interface RecordRefundTransferInput {
  refundCaseId: string;
  adminId: string;
  amountVnd: bigint;
  refundMethod: 'BANK_TRANSFER' | 'CASH';
  transferReference?: string;
  evidenceIds: string[];
  refundNote?: string;
  idempotencyKey: string;
  expectedVersion: number;
  now: Date;
  actualTransferConfirmed: boolean;
}

export type RecordRefundTransferResult = {
  status: 'PARTIALLY_REFUNDED' | 'REFUNDED' | 'REPLAY';
  refundCaseId: string;
  amountRefundedVnd: string;
  targetAmountVnd: string;
  version: number;
  refundMethod: 'BANK_TRANSFER' | 'CASH';
  bankReference: string | null;
  cashVoucherCode: string | null;
};

const sameEvidenceIds = (left: unknown, right: string[]) =>
  Array.isArray(left) &&
  left.length === right.length &&
  left.every((id, index) => String(id) === right[index]);

export async function recordRefundTransfer(
  input: RecordRefundTransferInput,
): Promise<RecordRefundTransferResult> {
  if (
    !Types.ObjectId.isValid(input.refundCaseId) ||
    !Types.ObjectId.isValid(input.adminId) ||
    typeof input.amountVnd !== 'bigint' ||
    input.amountVnd <= 0n ||
    !['BANK_TRANSFER', 'CASH'].includes(input.refundMethod) ||
    (input.refundMethod === 'BANK_TRANSFER' &&
      (typeof input.transferReference !== 'string' ||
        !input.transferReference.trim() ||
        input.transferReference.trim().length > 120)) ||
    (input.refundMethod === 'CASH' && input.transferReference !== undefined) ||
    !Array.isArray(input.evidenceIds) ||
    input.evidenceIds.length < 1 ||
    input.evidenceIds.length > 5 ||
    !Number.isSafeInteger(input.expectedVersion) ||
    input.expectedVersion < 0 ||
    !Number.isFinite(input.now.getTime()) ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(input.idempotencyKey) ||
    (input.refundNote !== undefined &&
      (typeof input.refundNote !== 'string' || input.refundNote.trim().length > 1000))
  ) {
    throw orderInvalid('Thông tin xác nhận chuyển hoàn không hợp lệ.');
  }
  if (!input.actualTransferConfirmed) {
    throw orderConflict(
      'REFUND_TRANSFER_NOT_CONFIRMED',
      'Chỉ ghi nhận khoản hoàn sau khi ADMIN xác nhận tiền đã chuyển thực tế.',
    );
  }

  try {
    return await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: input.adminId, role: 'ADMIN', isActive: true }).session(session)))
        throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hoàn tiền.');
      const refundCase = await RefundCase.findById(input.refundCaseId).session(session).exec();
      if (!refundCase) throw orderNotFound();
      const payment = await Payment.findById(refundCase.paymentId).session(session).exec();
      if (!payment) throw orderNotFound();
      if (
        refundCase.demoOnly ||
        payment.demoOnly ||
        payment.method === 'LOCAL_SIMULATOR' ||
        payment.providerId === 'LOCAL_SIMULATOR'
      ) {
        throw orderConflict(
          'REFUND_DEMO_ONLY',
          'Hồ sơ thanh toán mô phỏng không được ghi nhận là đã chuyển tiền thật.',
        );
      }
      const order = await Order.findById(refundCase.orderId).session(session).exec();
      if (!order || String(payment.orderId) !== String(order._id) || order.demoOnly)
        throw orderConflict(
          'REFUND_RECONCILIATION_REQUIRED',
          'Không xác định được đơn hoặc thanh toán hợp lệ.',
        );
      const bankReference = input.refundMethod === 'BANK_TRANSFER' ? input.transferReference!.trim() : null;
      const refundNote = input.refundNote?.trim() || null;
      const existing = await PaymentEvent.findOne({
        eventKind: 'REFUND_TRANSFER_CONFIRMED',
        refundCaseId: refundCase._id,
        idempotencyKey: input.idempotencyKey,
      })
        .session(session)
        .exec();
      if (existing) {
        if (
          existing.amountVnd !== input.amountVnd ||
          existing.refundMethod !== input.refundMethod ||
          existing.bankReference !== bankReference ||
          (existing.refundNote ?? null) !== refundNote ||
          !sameEvidenceIds(existing.refundEvidenceIds, input.evidenceIds) ||
          String(existing.actorId) !== input.adminId
        ) {
          throw orderConflict(
            'REFUND_IDEMPOTENCY_KEY_REUSED',
            'Mã yêu cầu hoàn đã được dùng cho khoản chuyển khác.',
          );
        }
        return replayResult(refundCase, existing);
      }
      const sameTransferReference = bankReference
        ? await PaymentEvent.findOne({
            eventKind: 'REFUND_TRANSFER_CONFIRMED',
            refundCaseId: refundCase._id,
            bankReference,
          })
            .session(session)
            .exec()
        : null;
      if (sameTransferReference) {
        if (
          sameTransferReference.amountVnd !== input.amountVnd ||
          sameTransferReference.refundMethod !== input.refundMethod ||
          String(sameTransferReference.actorId) !== input.adminId ||
          (sameTransferReference.refundNote ?? null) !== refundNote ||
          !sameEvidenceIds(sameTransferReference.refundEvidenceIds, input.evidenceIds)
        ) {
          throw orderConflict(
            'REFUND_TRANSFER_ALREADY_RECORDED',
            'Tham chiếu chuyển khoản này đã được dùng cho một khoản khác.',
          );
        }
        return replayResult(refundCase, sameTransferReference);
      }
      if (
        bankReference &&
        (await PaymentEvent.exists({
          eventKind: { $in: ['REFUND_TRANSFER_CONFIRMED', 'RETURN_REFUND_TRANSFER_CONFIRMED'] },
          bankReference,
          refundCaseId: { $ne: refundCase._id },
        }).session(session))
      ) {
        throw orderConflict(
          'REFUND_TRANSFER_ALREADY_RECORDED',
          'Tham chiếu chuyển khoản này đã được ghi nhận cho hồ sơ khác.',
        );
      }
      if (refundCase.version !== input.expectedVersion) {
        throw orderConflict(
          'REFUND_VERSION_CONFLICT',
          'Hồ sơ hoàn đã thay đổi. Hãy tải lại trước khi thử lại.',
        );
      }
      if (refundCase.status === 'REFUNDED')
        throw orderConflict('REFUND_ALREADY_COMPLETE', 'Hồ sơ này đã được hoàn đủ.');
      await assertNoPendingProviderRefund(payment._id, session);
      const nextAmountRefunded = refundCase.amountRefundedVnd + input.amountVnd;
      if (nextAmountRefunded > refundCase.targetAmountVnd) {
        throw orderConflict('REFUND_AMOUNT_EXCEEDS_TARGET', 'Số tiền chuyển vượt phần còn cần hoàn.');
      }
      const { allocated, refunded, collected, pending } = await refundCapacity(payment, session);
      if (allocated > collected || refunded + pending + input.amountVnd > collected)
        throw orderConflict(
          'REFUND_COLLECTION_CAP_EXCEEDED',
          'Tổng nghĩa vụ hoặc số hoàn vượt khoản đã thu; cần đối soát.',
        );
      const complete = nextAmountRefunded === refundCase.targetAmountVnd;
      const eventId = new Types.ObjectId();
      const cashVoucherCode =
        input.refundMethod === 'CASH'
          ? `PH-${input.now.toISOString().slice(0, 10).replaceAll('-', '')}-${randomBytes(6).toString('hex').toUpperCase()}`
          : null;
      const paymentFence = await Payment.updateOne(
        { _id: payment._id, version: payment.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      const orderFence = await Order.updateOne(
        { _id: order._id, version: order.version, status: order.status },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (paymentFence.modifiedCount !== 1 || orderFence.modifiedCount !== 1)
        throw orderConflict('REFUND_VERSION_CONFLICT', 'Đơn hoặc thanh toán đã thay đổi.');
      await PaymentEvent.create(
        [
          {
            _id: eventId,
            eventKind: 'REFUND_TRANSFER_CONFIRMED',
            provider: 'ADMIN_MANUAL',
            providerAccountScope: MANUAL_REFUND_REFERENCE_SCOPE,
            providerEventId: manualRefundReferenceEventId(bankReference ?? cashVoucherCode!),
            providerTransactionId: null,
            refundCaseId: refundCase._id,
            paymentId: payment._id,
            orderId: order._id,
            source: 'ADMIN_MANUAL_REFUND',
            bankReference,
            refundMethod: input.refundMethod,
            cashVoucherCode,
            refundNote,
            refundEvidenceIds: input.evidenceIds.map((id) => new Types.ObjectId(id)),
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
          },
        ],
        { session, ordered: true },
      );
      await attachRefundEvidence(
        {
          adminId: input.adminId,
          targetKind: 'CASE',
          targetId: refundCase._id,
          customerId: payment.customerId,
          orderId: order._id,
          eventId,
          evidenceIds: input.evidenceIds,
        },
        session,
      );

      const updated = await RefundCase.updateOne(
        {
          _id: refundCase._id,
          version: input.expectedVersion,
          status: { $ne: 'REFUNDED' },
          amountRefundedVnd: refundCase.amountRefundedVnd,
        },
        {
          $set: {
            amountRefundedVnd: nextAmountRefunded,
            status: complete ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
            resolvedBy: new Types.ObjectId(input.adminId),
            ...(complete
              ? { refundConfirmedBy: new Types.ObjectId(input.adminId), refundedAt: input.now }
              : {}),
          },
          $push: { eventIds: eventId },
          $inc: { version: 1 },
        },
        { session, runValidators: true },
      ).exec();
      if (updated.modifiedCount !== 1)
        throw orderConflict('REFUND_VERSION_CONFLICT', 'Hồ sơ hoàn đã được cập nhật bởi thao tác khác.');
      return {
        status: complete ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
        refundCaseId: String(refundCase._id),
        amountRefundedVnd: nextAmountRefunded.toString(),
        targetAmountVnd: refundCase.targetAmountVnd.toString(),
        version: refundCase.version + 1,
        refundMethod: input.refundMethod,
        bankReference,
        cashVoucherCode,
      };
    });
  } catch (error) {
    const duplicateKey =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000;
    if (!duplicateKey) throw error;
    const existing = await PaymentEvent.findOne({
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      refundCaseId: new Types.ObjectId(input.refundCaseId),
      $or: [
        { idempotencyKey: input.idempotencyKey },
        ...(input.refundMethod === 'BANK_TRANSFER'
          ? [{ bankReference: input.transferReference?.trim() }]
          : []),
      ],
    })
      .lean()
      .exec();
    if (
      !existing ||
      existing.amountVnd !== input.amountVnd ||
      existing.refundMethod !== input.refundMethod ||
      existing.bankReference !==
        (input.refundMethod === 'BANK_TRANSFER' ? input.transferReference?.trim() : null) ||
      (existing.refundNote ?? null) !== (input.refundNote?.trim() || null) ||
      !sameEvidenceIds(existing.refundEvidenceIds, input.evidenceIds) ||
      String(existing.actorId) !== input.adminId
    ) {
      throw orderConflict('REFUND_TRANSFER_ALREADY_RECORDED', 'Tham chiếu chuyển khoản đã được ghi nhận.');
    }
    const refundCase = await RefundCase.findById(input.refundCaseId).lean().exec();
    if (!refundCase) throw orderNotFound();
    return replayResult(refundCase, existing);
  }
}

function replayResult(
  refundCase: Pick<
    InstanceType<typeof RefundCase>,
    '_id' | 'amountRefundedVnd' | 'targetAmountVnd' | 'version'
  >,
  event: Pick<InstanceType<typeof PaymentEvent>, 'refundMethod' | 'bankReference' | 'cashVoucherCode'>,
): RecordRefundTransferResult {
  return {
    status: 'REPLAY' as const,
    refundCaseId: String(refundCase._id),
    amountRefundedVnd: refundCase.amountRefundedVnd.toString(),
    targetAmountVnd: refundCase.targetAmountVnd.toString(),
    version: refundCase.version,
    refundMethod: event.refundMethod as 'BANK_TRANSFER' | 'CASH',
    bankReference: event.bankReference ?? null,
    cashVoucherCode: event.cashVoucherCode ?? null,
  };
}
