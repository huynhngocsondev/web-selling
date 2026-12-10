import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import CustomerReturnRequest, { ACTIVE_RETURN_REQUEST_STATUSES } from '../models/CustomerReturnRequest.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import ReturnEvidence from '../models/ReturnEvidence.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import BusinessEvent from '../models/BusinessEvent.js';
import { costStockTransitionStaged } from '../inventory/cost-stock-transition.js';
import RefundCase from '../models/RefundCase.js';
import User from '../models/User.js';
import { orderConflict, orderInvalid, orderNotFound } from './order-errors.js';
import { assertOrderTransactionReady } from './readiness.js';
import { isWithinReturnWindow, validateReturnQuantities } from './return-eligibility.js';
import { calculateReturnRefundAllocation } from './return-refund-calculation.js';

const REASONS = new Set([
  'WRONG_PRODUCT',
  'MISSING_ACCESSORIES',
  'DAMAGED_ON_DELIVERY',
  'DEFECTIVE_PRODUCT',
  'NOT_AS_DESCRIBED',
]);
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const MAX_INT64 = 9_223_372_036_854_775_807n;
type ReturnInputLine = {
  orderItemId: string;
  requestedQty: string;
  reason: string;
  description: string;
  explanation: string;
  visibleDefect: boolean;
  evidenceIds: string[];
};
type ReturnInput = { expectedOrderVersion: number; idempotencyKey: string; lines: ReturnInputLine[] };

function parseInput(value: unknown): ReturnInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw orderInvalid('Thông tin trả hàng không hợp lệ.');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => !['expectedOrderVersion', 'idempotencyKey', 'lines'].includes(key)) ||
    !Number.isSafeInteger(input.expectedOrderVersion) ||
    Number(input.expectedOrderVersion) < 0 ||
    typeof input.idempotencyKey !== 'string' ||
    !KEY_PATTERN.test(input.idempotencyKey) ||
    !Array.isArray(input.lines) ||
    input.lines.length === 0 ||
    input.lines.length > 100
  ) {
    throw orderInvalid('Phiên bản đơn, mã yêu cầu hoặc danh sách sản phẩm không hợp lệ.');
  }
  const lines = input.lines.map((raw): ReturnInputLine => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw orderInvalid('Dòng trả hàng không hợp lệ.');
    const line = raw as Record<string, unknown>;
    if (
      Object.keys(line).some(
        (key) =>
          ![
            'orderItemId',
            'requestedQty',
            'reason',
            'description',
            'explanation',
            'visibleDefect',
            'evidenceIds',
          ].includes(key),
      ) ||
      typeof line.orderItemId !== 'string' ||
      !/^[a-f\d]{24}$/i.test(line.orderItemId) ||
      typeof line.requestedQty !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(line.requestedQty) ||
      BigInt(line.requestedQty) > MAX_INT64 ||
      typeof line.reason !== 'string' ||
      !REASONS.has(line.reason) ||
      typeof line.description !== 'string' ||
      !line.description.trim() ||
      line.description.length > 2000 ||
      typeof line.explanation !== 'string' ||
      line.explanation.length > 2000 ||
      typeof line.visibleDefect !== 'boolean' ||
      !Array.isArray(line.evidenceIds) ||
      line.evidenceIds.length > 5 ||
      line.evidenceIds.some((id) => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) ||
      (line.visibleDefect && line.evidenceIds.length === 0) ||
      (line.evidenceIds.length === 0 && !line.explanation.trim())
    )
      throw orderInvalid('Thông tin dòng trả hàng hoặc minh chứng không hợp lệ.');
    return {
      orderItemId: line.orderItemId.toLowerCase(),
      requestedQty: line.requestedQty,
      reason: line.reason,
      description: line.description.trim(),
      explanation: line.explanation.trim(),
      visibleDefect: line.visibleDefect,
      evidenceIds: (line.evidenceIds as string[]).map((id) => id.toLowerCase()),
    };
  });
  const lineIds = lines.map((line) => line.orderItemId);
  const evidenceIds = lines.flatMap((line) => line.evidenceIds);
  if (new Set(lineIds).size !== lineIds.length || new Set(evidenceIds).size !== evidenceIds.length)
    throw orderInvalid('Dòng hoặc ảnh minh chứng bị trùng.');
  return {
    expectedOrderVersion: input.expectedOrderVersion as number,
    idempotencyKey: input.idempotencyKey,
    lines,
  };
}

/** Internal boundary; deliberately not exposed until review and evidence workflows are available. */
export async function createDeliveredReturnRequest(
  customerIdValue: string,
  orderIdValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ id: string; idempotent: boolean }> {
  if (
    !Types.ObjectId.isValid(customerIdValue) ||
    !Types.ObjectId.isValid(orderIdValue) ||
    !Number.isFinite(now.getTime())
  )
    throw orderNotFound();
  const input = parseInput(raw);
  assertOrderTransactionReady();
  const customerId = new Types.ObjectId(customerIdValue);
  const orderId = new Types.ObjectId(orderIdValue);
  if (!(await User.exists({ _id: customerId, role: 'CUSTOMER', isActive: true }))) throw orderNotFound();
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        customerId: String(customerId),
        orderId: String(orderId),
        type: 'RETURN_DELIVERED',
        lines: input.lines,
      }),
    )
    .digest('hex');
  const replay = async () => {
    const existing = await CustomerReturnRequest.findOne({
      orderId,
      customerId,
      idempotencyKey: input.idempotencyKey,
    }).exec();
    if (!existing) return undefined;
    if (existing.requestFingerprint !== fingerprint)
      throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
    return { id: String(existing._id), idempotent: true };
  };
  const existing = await replay();
  if (existing) return existing;
  const requestId = new Types.ObjectId();
  try {
    await mongoose.connection.transaction(async (session) => {
      const user = await User.findOne({ _id: customerId, role: 'CUSTOMER', isActive: true })
        .session(session)
        .lean()
        .exec();
      const order = await Order.findOne({ _id: orderId, customerId }).session(session).exec();
      if (!user || !order) throw orderNotFound();
      if (order.status === 'COMPLETED' && !order.deliveredAt) {
        throw orderConflict(
          'RETURN_DELIVERY_TIME_UNAVAILABLE',
          'Đơn hàng chưa có thời điểm giao được ghi nhận. Vui lòng liên hệ hỗ trợ.',
        );
      }
      if (
        order.demoOnly ||
        order.status !== 'COMPLETED' ||
        !order.deliveredAt ||
        !isWithinReturnWindow(order.deliveredAt, now)
      ) {
        throw orderConflict(
          'RETURN_NOT_ELIGIBLE',
          'Đơn hàng không còn trong thời hạn hoặc chưa đủ điều kiện trả hàng.',
        );
      }
      if (order.version !== input.expectedOrderVersion)
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại.');
      const payment = await Payment.findOne({ orderId, customerId, status: 'PAID' }).session(session).exec();
      if (
        !payment ||
        !['COD', 'VNPAY'].includes(payment.method) ||
        (payment.method !== 'COD' && payment.providerId !== payment.method) ||
        payment.verifiedReceivedAmountVnd < order.totalVnd
      ) {
        throw orderConflict('RETURN_NOT_ELIGIBLE', 'Đơn chưa có thanh toán hợp lệ để trả hàng.');
      }
      if (
        await CustomerReturnRequest.exists({
          orderId,
          status: { $in: ACTIVE_RETURN_REQUEST_STATUSES },
        }).session(session)
      ) {
        throw orderConflict('RETURN_REQUEST_ACTIVE', 'Đơn đang có yêu cầu chưa hoàn tất.');
      }
      const previous = await CustomerReturnRequest.find({ orderId, type: 'RETURN_DELIVERED' })
        .session(session)
        .exec();
      const accepted = new Map<string, bigint>();
      for (const request of previous)
        for (const line of request.lines) {
          const id = String(line.orderItemId);
          accepted.set(id, (accepted.get(id) ?? 0n) + line.acceptedQty);
        }
      const snapshots = input.lines.map((line) => {
        const item = order.items.find((candidate) => String(candidate._id) === line.orderItemId);
        if (!item) throw orderInvalid('Sản phẩm không thuộc đơn hàng.');
        try {
          validateReturnQuantities([
            {
              orderItemId: line.orderItemId,
              deliveredQty: item.quantity,
              acceptedQty: accepted.get(line.orderItemId) ?? 0n,
              activeQty: 0n,
              requestedQty: BigInt(line.requestedQty),
            },
          ]);
        } catch {
          throw orderInvalid('Số lượng trả vượt lượng còn đủ điều kiện.');
        }
        return {
          orderItemId: item._id,
          sku: item.sku,
          orderedQty: item.quantity,
          requestedQty: BigInt(line.requestedQty),
          unitPaidVnd: item.unitPriceVnd,
          linePaidVnd: item.lineTotalVnd,
          reason: line.reason,
          description: line.description,
          explanation: line.explanation,
          visibleDefect: line.visibleDefect,
          evidenceIds: line.evidenceIds.map((id) => new Types.ObjectId(id)),
        };
      });
      for (const line of snapshots) {
        for (const evidenceId of line.evidenceIds) {
          const claimed = await ReturnEvidence.updateOne(
            { _id: evidenceId, customerId, requestId: null, orderItemId: null, storageState: 'READY' },
            { $set: { requestId, orderItemId: line.orderItemId } },
            { session },
          ).exec();
          if (claimed.modifiedCount !== 1)
            throw orderInvalid('Ảnh minh chứng không hợp lệ hoặc đã được sử dụng.');
        }
      }
      const fence = await Order.updateOne(
        { _id: orderId, customerId, status: 'COMPLETED', version: input.expectedOrderVersion },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1)
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại.');
      await CustomerReturnRequest.create(
        [
          {
            _id: requestId,
            orderId,
            customerId,
            paymentId: payment._id,
            type: 'RETURN_DELIVERED',
            idempotencyKey: input.idempotencyKey,
            requestFingerprint: fingerprint,
            status: 'SUBMITTED',
            lines: snapshots,
            history: [{ status: 'SUBMITTED', at: now, actorId: customerId, reason: null }],
            createdAt: now,
            updatedAt: now,
            version: 0,
          },
        ],
        { session },
      );
    });
  } catch (error) {
    const recovered = await replay();
    if (recovered) return recovered;
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)
      throw orderConflict('RETURN_REQUEST_ACTIVE', 'Đơn đang có yêu cầu chưa hoàn tất.');
    throw error;
  }
  return { id: String(requestId), idempotent: false };
}

/** Review is internal until the public return workflow and refund ledger are complete. */
export async function reviewDeliveredReturnRequest(
  adminIdValue: string,
  requestIdValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ id: string; status: 'WAITING_RETURN' | 'REJECTED'; version: number }> {
  if (
    !Types.ObjectId.isValid(adminIdValue) ||
    !Types.ObjectId.isValid(requestIdValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Thông tin xét duyệt không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => !['expectedVersion', 'idempotencyKey', 'lines'].includes(key)) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    Number(input.expectedVersion) < 0 ||
    (input.idempotencyKey !== undefined &&
      (typeof input.idempotencyKey !== 'string' || !KEY_PATTERN.test(input.idempotencyKey))) ||
    !Array.isArray(input.lines) ||
    input.lines.length === 0 ||
    input.lines.length > 100
  )
    throw orderInvalid('Thông tin xét duyệt không hợp lệ.');
  const decisions = input.lines.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw orderInvalid('Dòng xét duyệt không hợp lệ.');
    const item = value as Record<string, unknown>;
    if (
      Object.keys(item).some((key) => !['orderItemId', 'approvedQty', 'decisionReason'].includes(key)) ||
      typeof item.orderItemId !== 'string' ||
      !/^[a-f\d]{24}$/i.test(item.orderItemId) ||
      typeof item.approvedQty !== 'string' ||
      !/^(0|[1-9]\d{0,18})$/.test(item.approvedQty) ||
      BigInt(item.approvedQty) > MAX_INT64 ||
      typeof item.decisionReason !== 'string' ||
      item.decisionReason.length > 2000
    )
      throw orderInvalid('Dòng xét duyệt không hợp lệ.');
    return {
      orderItemId: item.orderItemId.toLowerCase(),
      approvedQty: BigInt(item.approvedQty),
      decisionReason: item.decisionReason.trim(),
    };
  });
  if (new Set(decisions.map((line) => line.orderItemId)).size !== decisions.length)
    throw orderInvalid('Dòng xét duyệt bị trùng.');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        action: 'review',
        actor: adminIdValue,
        expectedVersion: input.expectedVersion,
        lines: decisions
          .map((line) => ({ ...line, approvedQty: line.approvedQty.toString() }))
          .sort((a, b) => a.orderItemId.localeCompare(b.orderItemId)),
      }),
    )
    .digest('hex');
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(adminIdValue);
  const requestId = new Types.ObjectId(requestIdValue);
  return mongoose.connection.transaction(async (session) => {
    const admin = await User.findOne({ _id: adminId, role: 'ADMIN', isActive: true })
      .session(session)
      .lean()
      .exec();
    if (!admin) throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được xét duyệt trả hàng.');
    const request = await CustomerReturnRequest.findById(requestId).session(session).exec();
    if (!request || request.type !== 'RETURN_DELIVERED') throw orderNotFound();
    if (typeof input.idempotencyKey === 'string') {
      if (request.reviewReceipt?.key === input.idempotencyKey) {
        if (request.reviewReceipt.fingerprint !== fingerprint)
          throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
        return {
          id: String(request._id),
          status: request.reviewReceipt.status as 'WAITING_RETURN' | 'REJECTED',
          version: request.reviewReceipt.version,
        };
      }
      if (
        request.idempotencyKey === input.idempotencyKey ||
        request.inspectionReceipt?.key === input.idempotencyKey
      )
        throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho thao tác khác.');
    }
    if (request.status !== 'SUBMITTED' || request.version !== input.expectedVersion)
      throw orderConflict('RETURN_STATE_CHANGED', 'Yêu cầu đã thay đổi. Hãy tải lại.');
    if (decisions.length !== request.lines.length) throw orderInvalid('Cần xét duyệt tất cả các dòng.');
    for (const line of request.lines) {
      const decision = decisions.find((item) => item.orderItemId === String(line.orderItemId));
      if (
        !decision ||
        decision.approvedQty > line.requestedQty ||
        (decision.approvedQty < line.requestedQty && !decision.decisionReason)
      ) {
        throw orderInvalid('Số lượng duyệt hoặc lý do từ chối không hợp lệ.');
      }
      line.approvedQty = decision.approvedQty;
      line.decisionReason = decision.decisionReason || null;
    }
    const order = await Order.findById(request.orderId).session(session).exec();
    if (!order || order.status !== 'COMPLETED')
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi.');
    const fence = await Order.updateOne(
      { _id: order._id, status: 'COMPLETED', version: order.version },
      { $inc: { version: 1 } },
      { session },
    ).exec();
    if (fence.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi.');
    const status = request.lines.some((line) => line.approvedQty > 0n) ? 'WAITING_RETURN' : 'REJECTED';
    request.status = status;
    request.version += 1;
    if (typeof input.idempotencyKey === 'string')
      request.reviewReceipt = { key: input.idempotencyKey, fingerprint, status, version: request.version };
    request.history.push({ status, at: now, actorId: adminId, reason: null });
    await request.save({ session });
    return { id: String(request._id), status, version: request.version };
  });
}

/** Inspection and allocation are one transaction; this does not record any refund transfer or add stock. */
export async function inspectDeliveredReturnRequest(
  adminIdValue: string,
  requestIdValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ id: string; status: 'REFUND_PENDING' | 'REJECTED' | 'COMPLETED'; version: number }> {
  if (
    !Types.ObjectId.isValid(adminIdValue) ||
    !Types.ObjectId.isValid(requestIdValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Thông tin kiểm tra hàng không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) =>
        !['expectedVersion', 'idempotencyKey', 'manualShippingVnd', 'manualShippingReason', 'lines'].includes(
          key,
        ),
    ) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    (input.idempotencyKey !== undefined &&
      (typeof input.idempotencyKey !== 'string' || !KEY_PATTERN.test(input.idempotencyKey))) ||
    Number(input.expectedVersion) < 0 ||
    !Array.isArray(input.lines) ||
    !input.lines.length ||
    input.lines.length > 100 ||
    (input.manualShippingVnd !== undefined &&
      (typeof input.manualShippingVnd !== 'string' ||
        !/^(0|[1-9]\d{0,18})$/.test(input.manualShippingVnd) ||
        BigInt(input.manualShippingVnd) > MAX_INT64)) ||
    (input.manualShippingReason !== undefined &&
      (typeof input.manualShippingReason !== 'string' || input.manualShippingReason.length > 2000))
  )
    throw orderInvalid('Thông tin kiểm tra hàng không hợp lệ.');
  const manualShippingVnd = BigInt((input.manualShippingVnd as string | undefined) ?? '0');
  const manualShippingReason = ((input.manualShippingReason as string | undefined) ?? '').trim();
  if (manualShippingVnd > 0n && !manualShippingReason)
    throw orderInvalid('Cần ghi lý do điều chỉnh phí giao hàng.');
  const decisions = input.lines.map((rawLine) => {
    if (!rawLine || typeof rawLine !== 'object' || Array.isArray(rawLine))
      throw orderInvalid('Dòng kiểm tra không hợp lệ.');
    const line = rawLine as Record<string, unknown>;
    if (
      Object.keys(line).some(
        (key) =>
          !['orderItemId', 'receivedQty', 'acceptedQty', 'storeFault', 'inspectionReason'].includes(key),
      ) ||
      typeof line.orderItemId !== 'string' ||
      !/^[a-f\d]{24}$/i.test(line.orderItemId) ||
      typeof line.receivedQty !== 'string' ||
      !/^(0|[1-9]\d{0,18})$/.test(line.receivedQty) ||
      BigInt(line.receivedQty) > MAX_INT64 ||
      typeof line.acceptedQty !== 'string' ||
      !/^(0|[1-9]\d{0,18})$/.test(line.acceptedQty) ||
      BigInt(line.acceptedQty) > MAX_INT64 ||
      typeof line.storeFault !== 'boolean' ||
      typeof line.inspectionReason !== 'string' ||
      line.inspectionReason.length > 2000
    )
      throw orderInvalid('Dòng kiểm tra không hợp lệ.');
    return {
      orderItemId: line.orderItemId.toLowerCase(),
      receivedQty: BigInt(line.receivedQty),
      acceptedQty: BigInt(line.acceptedQty),
      storeFault: line.storeFault,
      inspectionReason: line.inspectionReason.trim(),
    };
  });
  if (new Set(decisions.map((line) => line.orderItemId)).size !== decisions.length)
    throw orderInvalid('Dòng kiểm tra bị trùng.');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        action: 'inspect',
        actor: adminIdValue,
        expectedVersion: input.expectedVersion,
        manualShippingVnd: manualShippingVnd.toString(),
        manualShippingReason,
        lines: decisions
          .map((line) => ({
            ...line,
            receivedQty: line.receivedQty.toString(),
            acceptedQty: line.acceptedQty.toString(),
          }))
          .sort((a, b) => a.orderItemId.localeCompare(b.orderItemId)),
      }),
    )
    .digest('hex');
  assertOrderTransactionReady();
  const adminId = new Types.ObjectId(adminIdValue);
  const requestId = new Types.ObjectId(requestIdValue);
  return mongoose.connection.transaction(async (session) => {
    if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)))
      throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được kiểm tra hàng trả.');
    const request = await CustomerReturnRequest.findById(requestId).session(session).exec();
    if (!request || request.type !== 'RETURN_DELIVERED') throw orderNotFound();
    if (typeof input.idempotencyKey === 'string') {
      if (request.inspectionReceipt?.key === input.idempotencyKey) {
        if (request.inspectionReceipt.fingerprint !== fingerprint)
          throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
        return {
          id: String(request._id),
          status: request.inspectionReceipt.status as 'REFUND_PENDING' | 'REJECTED' | 'COMPLETED',
          version: request.inspectionReceipt.version,
        };
      }
      if (
        request.idempotencyKey === input.idempotencyKey ||
        request.reviewReceipt?.key === input.idempotencyKey
      )
        throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho thao tác khác.');
    }
    if (request.status !== 'WAITING_RETURN' || request.version !== input.expectedVersion)
      throw orderConflict('RETURN_STATE_CHANGED', 'Yêu cầu đã thay đổi. Hãy tải lại.');
    if (decisions.length !== request.lines.length) throw orderInvalid('Cần kiểm tra tất cả dòng.');
    for (const line of request.lines) {
      const decision = decisions.find((item) => item.orderItemId === String(line.orderItemId));
      if (
        !decision ||
        decision.receivedQty > line.approvedQty ||
        decision.acceptedQty > decision.receivedQty ||
        (decision.acceptedQty < line.approvedQty && !decision.inspectionReason)
      )
        throw orderInvalid('Số lượng nhận, chấp nhận hoặc lý do không hợp lệ.');
      line.receivedQty = decision.receivedQty;
      line.acceptedQty = decision.acceptedQty;
      line.storeFault = decision.acceptedQty > 0n ? decision.storeFault : null;
      line.inspectionReason = decision.inspectionReason || null;
    }
    const order = await Order.findById(request.orderId).session(session).exec();
    const payment = await Payment.findById(request.paymentId).session(session).exec();
    if (
      !order ||
      order.status !== 'COMPLETED' ||
      !payment ||
      !['COD', 'VNPAY'].includes(payment.method) ||
      (payment.method !== 'COD' && payment.providerId !== payment.method) ||
      payment.status !== 'PAID' ||
      String(payment.orderId) !== String(order._id)
    )
      throw orderConflict('RETURN_NOT_ELIGIBLE', 'Đơn hàng hoặc thanh toán không còn đủ điều kiện.');
    if (await RefundCase.exists({ paymentId: payment._id }).session(session))
      throw orderConflict(
        'REFUND_RECONCILIATION_REQUIRED',
        'Khoản hoàn cũ cần được đối soát trước khi xử lý tiếp.',
      );
    const previousRequests = await CustomerReturnRequest.find({
      orderId: order._id,
      type: 'RETURN_DELIVERED',
      _id: { $ne: requestId },
    })
      .session(session)
      .exec();
    const previousObligations = await ReturnRefundObligation.find({ paymentId: payment._id })
      .session(session)
      .exec();
    const previouslyAllocatedVnd = previousObligations.reduce(
      (sum, obligation) => sum + obligation.targetAmountVnd,
      0n,
    );
    const shippingAllocatedVnd = previousObligations.reduce(
      (sum, obligation) => sum + obligation.shippingAmountVnd,
      0n,
    );
    const allStoreFault = [...previousRequests.flatMap((prior) => prior.lines), ...request.lines]
      .filter((line) => line.acceptedQty > 0n)
      .every((line) => line.storeFault === true);
    const snapshotLines = order.items.map((item) => ({
      orderItemId: String(item._id),
      deliveredQty: item.quantity,
      unitPaidVnd: item.unitPriceVnd,
      previouslyAcceptedQty: previousRequests
        .flatMap((prior) => prior.lines)
        .filter((line) => String(line.orderItemId) === String(item._id))
        .reduce((sum, line) => sum + line.acceptedQty, 0n),
      acceptedNowQty:
        request.lines.find((line) => String(line.orderItemId) === String(item._id))?.acceptedQty ?? 0n,
    }));
    const anyAccepted = request.lines.some((line) => line.acceptedQty > 0n);
    if (!anyAccepted && manualShippingVnd > 0n)
      throw orderInvalid('Chưa có sản phẩm được chấp nhận để điều chỉnh phí giao.');
    let allocation: ReturnType<typeof calculateReturnRefundAllocation> | null = null;
    try {
      allocation = anyAccepted
        ? calculateReturnRefundAllocation({
            lines: snapshotLines,
            shippingPaidVnd: order.shippingFeeVnd,
            shippingAllocatedVnd,
            previouslyAllocatedVnd,
            collectedVnd: payment.verifiedReceivedAmountVnd,
            allAcceptedStoreFault: allStoreFault,
            manualShippingVnd,
            manualShippingReason,
          })
        : null;
    } catch {
      throw orderInvalid('Phí giao hoặc số tiền hoàn vượt giới hạn cho phép.');
    }
    if (manualShippingVnd > 0n && allocation?.shippingAmountVnd !== manualShippingVnd)
      throw orderInvalid('Đơn trả toàn bộ đã được tính phần phí giao còn lại.');
    // A separate no-goods-return sale decision may already use part of this
    // line's sale value. Never let the inspection writer exceed the same cap.
    if (costStockTransitionStaged() && allocation) {
      for (const line of allocation.lines) {
        const item = order.items.find((entry) => String(entry._id) === line.orderItemId);
        if (!item) throw orderInvalid('Dòng hoàn không thuộc đơn.');
        const priorDeductions = await BusinessEvent.find({
          orderId: order._id,
          orderItemId: item._id,
          kind: { $in: ['SALES_DEDUCTION', 'DEDUCTION_COMPENSATION'] },
        })
          .session(session)
          .exec();
        const priorAmount = priorDeductions.reduce((sum, event) => sum + (event.amountVnd ?? 0n), 0n);
        if (priorAmount < 0n || priorAmount + line.amountVnd > item.lineTotalVnd) {
          throw orderConflict(
            'DEDUCTION_LIMIT',
            'Dòng bán đã có giảm trừ; cần đối chiếu trước khi duyệt thêm.',
          );
        }
      }
    }
    const orderFence = await Order.updateOne(
      { _id: order._id, status: 'COMPLETED', version: order.version },
      { $inc: { version: 1 } },
      { session },
    ).exec();
    const paymentFence = await Payment.updateOne(
      { _id: payment._id, status: 'PAID', version: payment.version },
      { $inc: { version: 1 } },
      { session },
    ).exec();
    if (orderFence.modifiedCount !== 1 || paymentFence.modifiedCount !== 1)
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hoặc thanh toán đã thay đổi.');
    if (allocation && allocation.targetAmountVnd > 0n)
      await ReturnRefundObligation.create(
        [
          {
            requestId,
            orderId: order._id,
            paymentId: payment._id,
            targetAmountVnd: allocation.targetAmountVnd,
            shippingAmountVnd: allocation.shippingAmountVnd,
            ...(manualShippingVnd > 0n
              ? {
                  shippingAdjustmentReason: manualShippingReason,
                  shippingAdjustmentBy: adminId,
                  shippingAdjustmentAt: now,
                }
              : {}),
            lines: allocation.lines.map((line) => ({
              orderItemId: new Types.ObjectId(line.orderItemId),
              quantity: line.quantity,
              amountVnd: line.amountVnd,
            })),
          },
        ],
        { session },
      );
    if (costStockTransitionStaged() && allocation && allocation.targetAmountVnd > 0n) {
      for (const line of allocation.lines) {
        if (line.amountVnd === 0n) continue;
        const sale = await BusinessEvent.findOne({
          orderId: order._id,
          orderItemId: new Types.ObjectId(line.orderItemId),
          kind: 'SALE',
        })
          .session(session)
          .exec();
        // A legacy order with no sale ledger is never retroactively recognized
        // from its refund obligation. Financial refund events remain separate.
        if (!sale) continue;
        await BusinessEvent.create(
          [
            {
              sourceKey: `sales-deduction:return-inspection:${requestId}:${line.orderItemId}`,
              sourceType: 'RETURN_INSPECTION',
              sourceId: requestId,
              sourceLineId: new Types.ObjectId(line.orderItemId),
              kind: 'SALES_DEDUCTION',
              orderId: order._id,
              orderItemId: sale.orderItemId,
              variantId: sale.variantId,
              productIdSnapshot: sale.productIdSnapshot,
              categoryIdSnapshot: sale.categoryIdSnapshot,
              skuSnapshot: sale.skuSnapshot,
              productNameSnapshot: sale.productNameSnapshot,
              productCodeSnapshot: sale.productCodeSnapshot,
              categoryNameSnapshot: sale.categoryNameSnapshot,
              quantity: line.quantity,
              amountVnd: line.amountVnd,
              costState: sale.costState,
              costSource: (sale.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
              scope: sale.scope,
              effectiveAt: now,
              actorId: adminId,
              decisionId: requestId,
              decisionVersion: request.version + 1,
            },
          ],
          { session },
        );
      }
    }
    const status = !anyAccepted
      ? 'REJECTED'
      : allocation!.targetAmountVnd === 0n
        ? 'COMPLETED'
        : 'REFUND_PENDING';
    request.status = status;
    request.version += 1;
    request.history.push({ status, at: now, actorId: adminId, reason: null });
    if (typeof input.idempotencyKey === 'string')
      request.inspectionReceipt = {
        key: input.idempotencyKey,
        fingerprint,
        status,
        version: request.version,
      };
    await request.save({ session });
    return { id: String(request._id), status, version: request.version };
  });
}
