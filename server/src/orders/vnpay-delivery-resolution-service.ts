import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import BusinessEvent from '../models/BusinessEvent.js';
import DeliveryLossBatch from '../models/DeliveryLossBatch.js';
import FailedDeliveryReturn from '../models/FailedDeliveryReturn.js';
import InventoryIssue from '../models/InventoryIssue.js';
import VnpayDeliveryResolution from '../models/VnpayDeliveryResolution.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentEvent from '../models/PaymentEvent.js';
import User from '../models/User.js';
import { costStockTransitionStaged } from '../inventory/cost-stock-transition.js';
import {
  MANUAL_REFUND_REFERENCE_SCOPE,
  manualRefundReferenceEventId,
} from '../payments/manual-refund-reference.js';
import { assertNoPendingProviderRefund, refundCapacity } from '../payments/refund-capacity.js';
import { attachRefundEvidence } from '../payments/refund-evidence-service.js';
import { resolveVnpayDeliveryLines, type VnpayMinuteLine } from './vnpay-line-resolution.js';
import { recordDeliveredSaleEvents } from './order-cost-sale-service.js';
import { orderConflict, orderInvalid, orderNotFound } from './order-errors.js';
import { assertOrderTransactionReady } from './readiness.js';

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const AMOUNT = /^(0|[1-9]\d{0,18})$/;
const ID = /^[a-f\d]{24}$/i;
const MAX_INT64 = 9_223_372_036_854_775_807n;

type MinuteInput = {
  expectedOrderVersion: number;
  idempotencyKey: string;
  lines: VnpayMinuteLine[];
  shippingRefundVnd?: bigint;
  shippingAdjustmentReason?: string;
};
type TransferInput = {
  expectedVersion: number;
  amountVnd: bigint;
  refundMethod: 'BANK_TRANSFER' | 'CASH';
  transferReference?: string;
  evidenceIds: string[];
  idempotencyKey: string;
  refundNote?: string;
  actualTransferConfirmed: boolean;
};

function amount(value: unknown, field: string): bigint {
  if (typeof value !== 'string' || !AMOUNT.test(value))
    throw orderInvalid(`${field} phải là số nguyên VND không âm.`);
  const parsed = BigInt(value);
  if (parsed > MAX_INT64) throw orderInvalid(`${field} vượt giới hạn.`);
  return parsed;
}

function parseMinute(raw: unknown): MinuteInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw orderInvalid('Biên bản giao hàng không hợp lệ.');
  const input = raw as Record<string, unknown>;
  const allowed = [
    'expectedOrderVersion',
    'idempotencyKey',
    'lines',
    'shippingRefundVnd',
    'shippingAdjustmentReason',
  ];
  if (
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    !Number.isSafeInteger(input.expectedOrderVersion) ||
    Number(input.expectedOrderVersion) < 0 ||
    typeof input.idempotencyKey !== 'string' ||
    !KEY.test(input.idempotencyKey) ||
    !Array.isArray(input.lines) ||
    input.lines.length < 1 ||
    input.lines.length > 100 ||
    (input.shippingRefundVnd !== undefined && typeof input.shippingRefundVnd !== 'string') ||
    (input.shippingAdjustmentReason !== undefined &&
      (typeof input.shippingAdjustmentReason !== 'string' ||
        input.shippingAdjustmentReason.trim().length < 1 ||
        input.shippingAdjustmentReason.length > 1000))
  ) {
    throw orderInvalid('Biên bản giao hàng cần người duyệt, phiên bản đơn và từng dòng đối chiếu.');
  }
  const lines = input.lines.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw orderInvalid('Dòng biên bản không hợp lệ.');
    const line = value as Record<string, unknown>;
    if (
      Object.keys(line).some(
        (key) =>
          ![
            'orderItemId',
            'orderedQty',
            'deliveredQty',
            'failedQty',
            'storeFault',
            'unitPaidVnd',
            'evidenceReference',
          ].includes(key),
      ) ||
      typeof line.orderItemId !== 'string' ||
      !ID.test(line.orderItemId) ||
      typeof line.storeFault !== 'boolean' ||
      typeof line.evidenceReference !== 'string' ||
      !line.evidenceReference.trim() ||
      line.evidenceReference.length > 1000
    )
      throw orderInvalid('Dòng biên bản thiếu căn cứ đối chiếu.');
    return {
      orderItemId: line.orderItemId.toLowerCase(),
      orderedQty: amount(line.orderedQty, 'orderedQty'),
      deliveredQty: amount(line.deliveredQty, 'deliveredQty'),
      failedQty: amount(line.failedQty, 'failedQty'),
      unitPaidVnd: amount(line.unitPaidVnd, 'unitPaidVnd'),
      storeFault: line.storeFault,
      evidenceReference: line.evidenceReference.trim(),
    };
  });
  return {
    expectedOrderVersion: Number(input.expectedOrderVersion),
    idempotencyKey: input.idempotencyKey,
    lines,
    ...(input.shippingRefundVnd === undefined
      ? {}
      : { shippingRefundVnd: amount(input.shippingRefundVnd, 'shippingRefundVnd') }),
    ...(input.shippingAdjustmentReason === undefined
      ? {}
      : { shippingAdjustmentReason: input.shippingAdjustmentReason.trim() }),
  };
}

function minuteFingerprint(adminId: Types.ObjectId, orderId: Types.ObjectId, input: MinuteInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        action: 'VNPAY_DELIVERY_RESOLUTION',
        adminId: String(adminId),
        orderId: String(orderId),
        expectedOrderVersion: input.expectedOrderVersion,
        lines: input.lines
          .map((line) => ({
            orderItemId: line.orderItemId.toLowerCase(),
            orderedQty: line.orderedQty.toString(),
            deliveredQty: line.deliveredQty.toString(),
            failedQty: line.failedQty.toString(),
            storeFault: line.storeFault,
            unitPaidVnd: line.unitPaidVnd.toString(),
            evidenceReference: line.evidenceReference,
          }))
          .sort((left, right) => left.orderItemId.localeCompare(right.orderItemId)),
        shippingRefundVnd: input.shippingRefundVnd?.toString() ?? null,
        shippingAdjustmentReason: input.shippingAdjustmentReason ?? null,
      }),
    )
    .digest('hex');
}

function parseTransfer(raw: unknown): TransferInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw orderInvalid('Thông tin hoàn tiền không hợp lệ.');
  const input = raw as Record<string, unknown>;
  const allowed = [
    'expectedVersion',
    'amountVnd',
    'refundMethod',
    'transferReference',
    'evidenceIds',
    'idempotencyKey',
    'refundNote',
    'actualTransferConfirmed',
  ];
  if (
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    Number(input.expectedVersion) < 0 ||
    typeof input.amountVnd !== 'string' ||
    !AMOUNT.test(input.amountVnd) ||
    BigInt(input.amountVnd) > MAX_INT64 ||
    (input.refundMethod !== 'BANK_TRANSFER' && input.refundMethod !== 'CASH') ||
    (input.refundMethod === 'BANK_TRANSFER' &&
      (typeof input.transferReference !== 'string' || !KEY.test(input.transferReference))) ||
    (input.refundMethod === 'CASH' && input.transferReference !== undefined) ||
    !Array.isArray(input.evidenceIds) ||
    input.evidenceIds.length < 1 ||
    input.evidenceIds.length > 5 ||
    input.evidenceIds.some((id) => typeof id !== 'string' || !ID.test(id)) ||
    typeof input.idempotencyKey !== 'string' ||
    !KEY.test(input.idempotencyKey) ||
    (input.refundNote !== undefined &&
      (typeof input.refundNote !== 'string' || input.refundNote.trim().length > 1000)) ||
    typeof input.actualTransferConfirmed !== 'boolean'
  ) {
    throw orderInvalid('Thông tin hoàn tiền hoặc chứng từ không hợp lệ.');
  }
  return {
    expectedVersion: Number(input.expectedVersion),
    amountVnd: BigInt(input.amountVnd),
    refundMethod: input.refundMethod,
    transferReference: input.transferReference as string | undefined,
    evidenceIds: (input.evidenceIds as string[]).map((id) => id.toLowerCase()),
    idempotencyKey: input.idempotencyKey,
    refundNote: input.refundNote as string | undefined,
    actualTransferConfirmed: input.actualTransferConfirmed,
  };
}

const sameEvidence = (left: unknown, right: string[]) =>
  Array.isArray(left) &&
  left.length === right.length &&
  left.every((id, index) => String(id) === right[index]);

function unavailable() {
  return orderConflict(
    'VNPAY_DELIVERY_NOT_AVAILABLE',
    'Chốt biên bản giao hàng VNPAY chưa được mở trên dữ liệu này.',
  );
}

async function ensureIndexes(): Promise<void> {
  await VnpayDeliveryResolution.init();
  await PaymentEvent.init();
  await BusinessEvent.init();
}

/**
 * ADMIN minute for a VNPAY PAID/SHIPPING order with recovered goods. The refund
 * obligation is stored before the terminal order status; no money is moved and
 * the Payment record stays PAID.
 */
export async function resolveVnpayDelivery(
  adminIdValue: string,
  orderIdValue: string,
  raw: unknown,
  now = new Date(),
) {
  if (!costStockTransitionStaged()) throw unavailable();
  if (
    !Types.ObjectId.isValid(adminIdValue) ||
    !Types.ObjectId.isValid(orderIdValue) ||
    !Number.isFinite(now.getTime())
  )
    throw orderNotFound();
  const input = parseMinute(raw);
  assertOrderTransactionReady();
  await ensureIndexes();
  const adminId = new Types.ObjectId(adminIdValue);
  const orderId = new Types.ObjectId(orderIdValue);
  const fingerprint = minuteFingerprint(adminId, orderId, input);
  if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }))) {
    throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được chốt biên bản giao hàng.');
  }
  const replay = async () => {
    const existing = await VnpayDeliveryResolution.findOne({
      orderId,
      idempotencyKey: input.idempotencyKey,
    }).exec();
    if (!existing) return undefined;
    if (existing.fingerprint !== fingerprint)
      throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã biên bản đã dùng cho nội dung khác.');
    return {
      id: String(existing._id),
      mode: existing.mode,
      terminalStatus: existing.orderTerminalStatus,
      obligationVnd: existing.originalTargetVnd.toString(),
      idempotent: true,
    };
  };
  const recovered = await replay();
  if (recovered) return recovered;
  const resolutionId = new Types.ObjectId();
  let summary: {
    mode: 'PARTIAL' | 'ALL_FAILED';
    terminalStatus: 'COMPLETED' | 'CANCELLED';
    obligationVnd: string;
  };
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session))) {
        throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được chốt biên bản giao hàng.');
      }
      const order = await Order.findById(orderId).session(session).exec();
      if (
        !order ||
        order.status !== 'SHIPPING' ||
        order.deadlinePolicyVersion === 'COD_V1' ||
        order.demoOnly
      ) {
        throw orderConflict(
          'VNPAY_DELIVERY_NOT_ELIGIBLE',
          'Đơn VNPAY đang giao không còn đủ điều kiện chốt biên bản.',
        );
      }
      const payment = await Payment.findOne({ orderId, status: 'PAID' }).session(session).exec();
      if (
        !payment ||
        payment.method !== 'VNPAY' ||
        payment.providerId !== 'VNPAY' ||
        payment.demoOnly ||
        payment.amountDueVnd !== order.totalVnd ||
        payment.verifiedReceivedAmountVnd < order.totalVnd
      ) {
        throw orderConflict('VNPAY_DELIVERY_NOT_ELIGIBLE', 'Thanh toán VNPAY đã xác nhận không khớp đơn.');
      }
      const issue = await InventoryIssue.findOne({ orderId, status: 'POSTED' }).session(session).exec();
      if (!issue) throw orderConflict('ORDER_STATE_CHANGED', 'Thiếu phiếu xuất đã ghi sổ.');
      const losses = await DeliveryLossBatch.find({ orderId }).session(session);
      const foundReturns = await FailedDeliveryReturn.find({ orderId }).session(session);
      if (input.lines.length !== order.items.length) {
        throw orderInvalid('Biên bản phải chốt đúng từng dòng của đơn.');
      }
      const minuteLines = input.lines.map((line) => {
        const item = order.items.find((candidate) => String(candidate._id) === line.orderItemId);
        if (!item || line.orderedQty !== item.quantity || line.unitPaidVnd !== item.unitPriceVnd) {
          throw orderInvalid('Dòng biên bản không khớp giá và số lượng đã đặt.');
        }
        const lostQty = losses
          .flatMap((batch) => batch.lines)
          .filter((entry) => String(entry.orderItemId) === line.orderItemId)
          .reduce((sum, entry) => sum + entry.quantity, 0n);
        const foundQty = foundReturns
          .flatMap((batch) => batch.lines)
          .filter((entry) => String(entry.orderItemId) === line.orderItemId && entry.foundLossEventId)
          .reduce((sum, entry) => sum + entry.receivedQty, 0n);
        if (lostQty !== line.failedQty || foundQty > lostQty) {
          throw orderConflict(
            'VNPAY_DELIVERY_LOSS_MISMATCH',
            'Lượng không giao phải có biên bản thất lạc hoặc hàng tìm lại đối chiếu đúng từng dòng.',
          );
        }
        return line;
      });
      const calculated = resolveVnpayDeliveryLines({
        shippingFeeVnd: order.shippingFeeVnd,
        lines: minuteLines,
        ...(input.shippingRefundVnd === undefined ? {} : { shippingRefundVnd: input.shippingRefundVnd }),
        ...(input.shippingAdjustmentReason === undefined
          ? {}
          : { shippingAdjustmentReason: input.shippingAdjustmentReason }),
      });
      if (calculated.totalRefundVnd > payment.verifiedReceivedAmountVnd) {
        throw orderConflict('REFUND_AMOUNT_EXCEEDS_TARGET', 'Số tiền hoàn vượt tiền đã thu của đơn.');
      }
      await assertNoPendingProviderRefund(payment._id, session);
      const capacity = await refundCapacity(payment, session);
      if (
        capacity.allocated + calculated.totalRefundVnd > capacity.collected ||
        capacity.refunded + calculated.totalRefundVnd > capacity.collected
      ) {
        throw orderConflict('REFUND_AMOUNT_EXCEEDS_TARGET', 'Tổng nghĩa vụ hoàn vượt tiền đã thu của đơn.');
      }
      await VnpayDeliveryResolution.create(
        [
          {
            _id: resolutionId,
            orderId,
            paymentId: payment._id,
            customerId: order.customerId,
            adminId,
            idempotencyKey: input.idempotencyKey,
            fingerprint,
            mode: calculated.mode,
            orderTerminalStatus: calculated.mode === 'PARTIAL' ? 'COMPLETED' : 'CANCELLED',
            lines: calculated.lines.map((line) => ({
              orderItemId: new Types.ObjectId(line.orderItemId),
              orderedQty: line.orderedQty,
              deliveredQty: line.deliveredQty,
              failedQty: line.failedQty,
              unitPaidVnd: line.unitPaidVnd,
              deliveredSalesVnd: line.deliveredSalesVnd,
              goodsRefundVnd: line.goodsRefundVnd,
              storeFault: line.storeFault,
              evidenceReference: line.evidenceReference,
            })),
            goodsRefundVnd: calculated.goodsRefundVnd,
            shippingRefundVnd: calculated.shippingRefundVnd,
            shippingAdjustmentReason: calculated.shippingAdjustmentReason,
            originalTargetVnd: calculated.totalRefundVnd,
            amountTransferredVnd: 0n,
            overTargetVnd: 0n,
            transferEventIds: [],
            status: 'PENDING',
            version: 0,
            createdAt: now,
            updatedAt: now,
          },
        ],
        { session },
      );
      if (calculated.mode === 'PARTIAL') {
        await recordDeliveredSaleEvents(
          order,
          issue,
          calculated.lines.map((line) => ({
            orderItemId: new Types.ObjectId(line.orderItemId),
            quantity: line.deliveredQty,
            salesAmountVnd: line.deliveredSalesVnd,
          })),
          adminId,
          now,
          session,
        );
      }
      const terminal =
        calculated.mode === 'PARTIAL'
          ? { status: 'COMPLETED' as const, deliveredAt: now, cancelReason: null }
          : { status: 'CANCELLED' as const, deliveredAt: null, cancelReason: 'DELIVERY_FAILED' };
      const fence = await Order.updateOne(
        { _id: orderId, status: 'SHIPPING', version: input.expectedOrderVersion },
        {
          $set: terminal,
          $inc: { version: 1 },
          $push: {
            statusHistory: {
              status: terminal.status,
              at: now,
              actorId: adminId,
              reason: `VNPAY_DELIVERY_${calculated.mode}`,
            },
          },
        },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1)
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn đã thay đổi. Hãy tải lại biên bản.');
      summary = {
        mode: calculated.mode,
        terminalStatus: calculated.mode === 'PARTIAL' ? 'COMPLETED' : 'CANCELLED',
        obligationVnd: calculated.totalRefundVnd.toString(),
      };
    });
  } catch (error) {
    const existing = await replay();
    if (existing) return existing;
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      throw orderConflict('VNPAY_DELIVERY_CONFLICT', 'Biên bản hoặc tham chiếu hoàn đã được ghi nhận.');
    }
    throw error;
  }
  return { id: String(resolutionId), ...summary!, idempotent: false };
}

/** ADMIN attests money actually transferred outside the app; the minute is never rewritten. */
export async function recordVnpayDeliveryRefundTransfer(
  adminIdValue: string,
  resolutionIdValue: string,
  raw: unknown,
  now = new Date(),
) {
  if (!costStockTransitionStaged()) throw unavailable();
  if (
    !Types.ObjectId.isValid(adminIdValue) ||
    !Types.ObjectId.isValid(resolutionIdValue) ||
    !Number.isFinite(now.getTime())
  )
    throw orderNotFound();
  const input = parseTransfer(raw);
  if (!input.actualTransferConfirmed) {
    throw orderConflict('REFUND_TRANSFER_NOT_CONFIRMED', 'Chỉ ghi nhận sau khi tiền đã chuyển thực tế.');
  }
  assertOrderTransactionReady();
  await ensureIndexes();
  const adminId = new Types.ObjectId(adminIdValue);
  const resolutionId = new Types.ObjectId(resolutionIdValue);
  if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }))) {
    throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hoàn tiền.');
  }
  const bankReference = input.refundMethod === 'BANK_TRANSFER' ? input.transferReference!.trim() : null;
  const cashVoucherCode =
    input.refundMethod === 'CASH'
      ? `PH-${now.toISOString().slice(0, 10).replaceAll('-', '')}-${randomBytes(6).toString('hex').toUpperCase()}`
      : null;
  const note = input.refundNote?.trim() || null;
  try {
    return await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session))) {
        throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hoàn tiền.');
      }
      const resolution = await VnpayDeliveryResolution.findById(resolutionId).session(session).exec();
      if (!resolution) throw orderNotFound();
      const existing = await PaymentEvent.findOne({
        eventKind: 'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
        vnpayDeliveryResolutionId: resolutionId,
        idempotencyKey: input.idempotencyKey,
      })
        .session(session)
        .exec();
      if (existing) {
        if (
          existing.amountVnd !== input.amountVnd ||
          existing.refundMethod !== input.refundMethod ||
          existing.bankReference !== bankReference ||
          (existing.refundNote ?? null) !== note ||
          !sameEvidence(existing.refundEvidenceIds, input.evidenceIds) ||
          String(existing.actorId) !== adminIdValue
        ) {
          throw orderConflict('REFUND_IDEMPOTENCY_KEY_REUSED', 'Mã hoàn tiền đã dùng cho khoản khác.');
        }
        return {
          id: String(existing._id),
          idempotent: true,
          status: resolution.status,
          amountTransferredVnd: resolution.amountTransferredVnd.toString(),
          targetVnd: resolution.originalTargetVnd.toString(),
        };
      }
      if (resolution.version !== input.expectedVersion) {
        throw orderConflict('REFUND_VERSION_CONFLICT', 'Nghĩa vụ hoàn đã thay đổi. Hãy tải lại.');
      }
      const order = await Order.findById(resolution.orderId).session(session).exec();
      const payment = await Payment.findById(resolution.paymentId).session(session).exec();
      if (
        !order ||
        !payment ||
        String(payment.orderId) !== String(order._id) ||
        order.status !== resolution.orderTerminalStatus ||
        (order.status === 'CANCELLED' && order.cancelReason !== 'DELIVERY_FAILED') ||
        payment.status !== 'PAID' ||
        payment.method !== 'VNPAY' ||
        payment.providerId !== 'VNPAY' ||
        payment.demoOnly ||
        order.demoOnly
      ) {
        throw orderConflict(
          'VNPAY_DELIVERY_NOT_ELIGIBLE',
          'Không thể ghi nhận hoàn cho trạng thái hiện tại.',
        );
      }
      await assertNoPendingProviderRefund(payment._id, session);
      const remaining = resolution.originalTargetVnd - resolution.amountTransferredVnd;
      if (input.amountVnd <= 0n || input.amountVnd > remaining) {
        throw orderConflict('REFUND_OVER_TARGET', 'Số tiền chuyển vượt nghĩa vụ còn lại của biên bản.');
      }
      const capacity = await refundCapacity(payment, session);
      if (capacity.refunded + input.amountVnd > capacity.collected) {
        throw orderConflict('REFUND_AMOUNT_EXCEEDS_TARGET', 'Tổng hoàn vượt tiền đã thu của đơn.');
      }
      if (
        bankReference &&
        (await PaymentEvent.exists({
          bankReference,
          eventKind: { $ne: 'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED' },
        }).session(session))
      ) {
        throw orderConflict('REFUND_TRANSFER_ALREADY_RECORDED', 'Tham chiếu chuyển tiền đã được ghi nhận.');
      }
      const orderFence = await Order.updateOne(
        { _id: order._id, status: order.status, version: order.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      const paymentFence = await Payment.updateOne(
        { _id: payment._id, status: 'PAID', version: payment.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (orderFence.modifiedCount !== 1 || paymentFence.modifiedCount !== 1) {
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hoặc thanh toán đã thay đổi.');
      }
      const [event] = await PaymentEvent.create(
        [
          {
            eventKind: 'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
            provider: 'ADMIN_MANUAL',
            providerAccountScope: MANUAL_REFUND_REFERENCE_SCOPE,
            providerEventId: manualRefundReferenceEventId(bankReference ?? cashVoucherCode!),
            source: 'ADMIN_MANUAL_VNPAY_DELIVERY_REFUND',
            vnpayDeliveryResolutionId: resolutionId,
            paymentId: payment._id,
            orderId: order._id,
            bankReference,
            refundMethod: input.refundMethod,
            cashVoucherCode,
            refundNote: note,
            refundEvidenceIds: input.evidenceIds.map((id) => new Types.ObjectId(id)),
            amountVnd: input.amountVnd,
            currency: 'VND',
            observedAt: now,
            verifiedAt: now,
            processedAt: now,
            actorId: adminId,
            processingStatus: 'PROCESSED',
            claimState: 'UNCLAIMED',
            reasonCode: 'ADMIN_CONFIRMED_ACTUAL_TRANSFER',
            idempotencyKey: input.idempotencyKey,
          },
        ],
        { session },
      );
      await attachRefundEvidence(
        {
          adminId: adminIdValue,
          targetKind: 'VNPAY_DELIVERY',
          targetId: resolutionId,
          customerId: resolution.customerId,
          orderId: order._id,
          eventId: event!._id,
          evidenceIds: input.evidenceIds,
        },
        session,
      );
      const transferred = resolution.amountTransferredVnd + input.amountVnd;
      resolution.amountTransferredVnd = transferred;
      resolution.status = transferred >= resolution.originalTargetVnd ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      resolution.version += 1;
      resolution.transferEventIds.push(event!._id);
      await resolution.save({ session });
      return {
        id: String(event!._id),
        idempotent: false,
        status: resolution.status,
        amountTransferredVnd: transferred.toString(),
        targetVnd: resolution.originalTargetVnd.toString(),
      };
    });
  } catch (error) {
    if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 11000))
      throw error;
    const existing = await PaymentEvent.findOne({
      eventKind: 'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
      vnpayDeliveryResolutionId: resolutionId,
      idempotencyKey: input.idempotencyKey,
    }).exec();
    if (
      existing &&
      existing.amountVnd === input.amountVnd &&
      existing.refundMethod === input.refundMethod &&
      existing.bankReference === bankReference &&
      (existing.refundNote ?? null) === note &&
      sameEvidence(existing.refundEvidenceIds, input.evidenceIds) &&
      String(existing.actorId) === adminIdValue
    ) {
      const resolution = await VnpayDeliveryResolution.findById(resolutionId).exec();
      if (!resolution) throw orderNotFound();
      return {
        id: String(existing._id),
        idempotent: true,
        status: resolution.status,
        amountTransferredVnd: resolution.amountTransferredVnd.toString(),
        targetVnd: resolution.originalTargetVnd.toString(),
      };
    }
    throw orderConflict('REFUND_TRANSFER_ALREADY_RECORDED', 'Tham chiếu chuyển tiền đã được ghi nhận.');
  }
}

/** Readback for ADMIN and the owning CUSTOMER; evidence bytes are not returned. */
export async function readVnpayDeliveryResolution(actorIdValue: string, resolutionIdValue: string) {
  if (!costStockTransitionStaged()) throw unavailable();
  if (!Types.ObjectId.isValid(actorIdValue) || !Types.ObjectId.isValid(resolutionIdValue))
    throw orderNotFound();
  const resolution = await VnpayDeliveryResolution.findById(resolutionIdValue).exec();
  if (!resolution) throw orderNotFound();
  const actor = await User.findById(actorIdValue).select('role').exec();
  if (
    !actor ||
    (actor.role !== 'ADMIN' &&
      !(actor.role === 'CUSTOMER' && String(resolution.customerId) === String(actorIdValue)))
  ) {
    throw orderConflict('FORBIDDEN', 'Không có quyền xem biên bản giao hàng này.');
  }
  const order = await Order.findById(resolution.orderId).select('status cancelReason').exec();
  const payment = await Payment.findById(resolution.paymentId).select('status').exec();
  return {
    id: String(resolution._id),
    mode: resolution.mode,
    status: resolution.status,
    orderStatus: order?.status ?? null,
    cancelReason: order?.cancelReason ?? null,
    paymentStatus: payment?.status ?? null,
    lines: resolution.lines.map((line) => ({
      orderItemId: String(line.orderItemId),
      deliveredQty: line.deliveredQty.toString(),
      failedQty: line.failedQty.toString(),
      storeFault: line.storeFault,
      evidenceReference: line.evidenceReference,
    })),
    goodsRefundVnd: resolution.goodsRefundVnd.toString(),
    shippingRefundVnd: resolution.shippingRefundVnd.toString(),
    shippingAdjustmentReason: resolution.shippingAdjustmentReason,
    targetVnd: resolution.originalTargetVnd.toString(),
    amountTransferredVnd: resolution.amountTransferredVnd.toString(),
    remainingVnd: (resolution.originalTargetVnd - resolution.amountTransferredVnd).toString(),
    transferEventIds: resolution.transferEventIds.map(String),
  };
}
