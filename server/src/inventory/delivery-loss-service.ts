import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import BusinessEvent from '../models/BusinessEvent.js';
import DeliveryLossBatch from '../models/DeliveryLossBatch.js';
import FailedDeliveryReturn from '../models/FailedDeliveryReturn.js';
import InventoryIssue from '../models/InventoryIssue.js';
import IssuedLineCostSnapshot from '../models/IssuedLineCostSnapshot.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { allocateIssuedCost } from './cost-calculation.js';
import { costStockTransitionStaged } from './cost-stock-transition.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { assertMatchingPostedIssue } from '../orders/order-fulfillment-service.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const QUANTITY = /^[1-9]\d{0,18}$/;
const MAX = 9_223_372_036_854_775_807n;

/** Confirm only *unreceived* issued stock; no inventory or payment mutation. */
export async function confirmDeliveryLoss(
  actorValue: string,
  orderValue: string,
  raw: unknown,
  now = new Date(),
) {
  if (!costStockTransitionStaged())
    throw orderConflict('COST_UNAVAILABLE', 'Đối chiếu hàng đang giao chưa được mở.');
  if (
    !Types.ObjectId.isValid(actorValue) ||
    !Types.ObjectId.isValid(orderValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Yêu cầu xác nhận thất lạc không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => !['expectedOrderVersion', 'idempotencyKey', 'lines'].includes(key)) ||
    !Number.isSafeInteger(input.expectedOrderVersion) ||
    Number(input.expectedOrderVersion) < 0 ||
    typeof input.idempotencyKey !== 'string' ||
    !KEY.test(input.idempotencyKey) ||
    !Array.isArray(input.lines) ||
    input.lines.length < 1 ||
    input.lines.length > 100
  )
    throw orderInvalid('Yêu cầu xác nhận thất lạc không hợp lệ.');
  const lines = input.lines
    .map((rawLine) => {
      if (!rawLine || typeof rawLine !== 'object' || Array.isArray(rawLine))
        throw orderInvalid('Dòng thất lạc không hợp lệ.');
      const line = rawLine as Record<string, unknown>;
      if (
        Object.keys(line).some(
          (key) => !['orderItemId', 'quantity', 'reason', 'evidenceReference'].includes(key),
        ) ||
        typeof line.orderItemId !== 'string' ||
        !/^[a-f\d]{24}$/i.test(line.orderItemId) ||
        typeof line.quantity !== 'string' ||
        !QUANTITY.test(line.quantity) ||
        BigInt(line.quantity) > MAX ||
        typeof line.reason !== 'string' ||
        !line.reason.trim() ||
        line.reason.length > 1000 ||
        typeof line.evidenceReference !== 'string' ||
        !line.evidenceReference.trim() ||
        line.evidenceReference.length > 1000
      ) {
        throw orderInvalid('Dòng thất lạc cần số lượng, lý do và căn cứ.');
      }
      return {
        orderItemId: line.orderItemId.toLowerCase(),
        quantity: line.quantity,
        reason: line.reason.trim(),
        evidenceReference: line.evidenceReference.trim(),
      };
    })
    .sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));
  if (new Set(lines.map((line) => line.orderItemId)).size !== lines.length)
    throw orderInvalid('Dòng thất lạc trùng.');
  assertOrderTransactionReady();
  const actorId = new Types.ObjectId(actorValue);
  const orderId = new Types.ObjectId(orderValue);
  const key = input.idempotencyKey;
  if (!(await User.exists({ _id: actorId, role: 'ADMIN', isActive: true })))
    throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được xác nhận thất lạc.');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        actorValue,
        orderValue,
        expectedOrderVersion: input.expectedOrderVersion,
        lines,
      }),
    )
    .digest('hex');
  const replay = async () => {
    const existing = await DeliveryLossBatch.findOne({ orderId, idempotencyKey: key }).exec();
    if (!existing) return null;
    if (existing.requestFingerprint !== fingerprint)
      throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho dữ liệu khác.');
    return { batchId: String(existing._id), idempotent: true };
  };
  const existing = await replay();
  if (existing) return existing;
  const batchId = new Types.ObjectId();
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: actorId, role: 'ADMIN', isActive: true }).session(session))) {
        throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được xác nhận thất lạc.');
      }
      const order = await Order.findById(orderId).session(session).exec();
      if (!order) throw orderNotFound();
      if (
        order.demoOnly ||
        order.version !== input.expectedOrderVersion ||
        !(
          (order.status === 'CANCELLED' && order.cancelReason === 'DELIVERY_FAILED') ||
          (order.status === 'SHIPPING' && order.deadlinePolicyVersion !== 'COD_V1')
        )
      ) {
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn không còn ở trạng thái xác nhận thất lạc.');
      }
      const issue = await InventoryIssue.findOne({ orderId, status: 'POSTED' }).session(session).exec();
      assertMatchingPostedIssue(order, issue);
      const previous = await DeliveryLossBatch.find({ orderId }).session(session).exec();
      const received = await FailedDeliveryReturn.find({ orderId }).session(session).exec();
      const snapshots = await IssuedLineCostSnapshot.find({ orderId }).session(session).exec();
      const compensations = await BusinessEvent.find({
        orderId,
        sourceType: 'DELIVERY_LOSS_FOUND',
        kind: 'LOSS_COMPENSATION',
      })
        .session(session)
        .exec();
      const events = lines.map((line) => {
        const issueLine = issue!.lines.find((entry) => String(entry.orderItemId) === line.orderItemId);
        if (!issueLine || !issueLine.orderItemId) throw orderInvalid('Dòng thất lạc không thuộc phiếu xuất.');
        const priorLoss = previous
          .flatMap((batch) => batch.lines)
          .filter((entry) => String(entry.orderItemId) === line.orderItemId)
          .reduce((total, entry) => total + entry.quantity, 0n);
        const alreadyFound = compensations
          .filter((event) => String(event.orderItemId) === line.orderItemId)
          .reduce((total, event) => total + event.quantity, 0n);
        const receivedQty = received
          .flatMap((batch) => batch.lines)
          .filter((entry) => String(entry.orderItemId) === line.orderItemId)
          .reduce((total, entry) => total + entry.receivedQty, 0n);
        const quantity = BigInt(line.quantity);
        if (receivedQty + priorLoss - alreadyFound + quantity > issueLine.quantity) {
          throw orderConflict('RETURN_QUANTITY_EXCEEDED', 'Hàng đã nhận và xác nhận mất vượt lượng đã xuất.');
        }
        const snapshot = snapshots.find((entry) => String(entry.issueLineId) === String(issueLine._id));
        if (
          !snapshot ||
          snapshot.quantity !== issueLine.quantity ||
          String(snapshot.orderItemId) !== line.orderItemId
        ) {
          throw orderConflict('COST_SNAPSHOT_MISSING', 'Thiếu snapshot giá vốn phiếu xuất.');
        }
        if (snapshot.costState === 'KNOWN' && snapshot.allocatedCostVnd == null) {
          throw orderConflict('COST_SNAPSHOT_MISSING', 'Snapshot giá vốn đã biết nhưng không có số tiền.');
        }
        const issuedQuantity = issueLine.quantity;
        // Received quantities consume the prefix of the immutable issue allocation;
        // outstanding losses consume its suffix, so they never reuse received cost.
        const amountVnd =
          snapshot.costState === 'KNOWN' && snapshot.allocatedCostVnd != null
            ? allocateIssuedCost(snapshot.allocatedCostVnd, issuedQuantity, issuedQuantity - priorLoss) -
              allocateIssuedCost(
                snapshot.allocatedCostVnd,
                issuedQuantity,
                issuedQuantity - priorLoss - quantity,
              )
            : null;
        return {
          sourceKey: `delivery-loss:${batchId}:${line.orderItemId}`,
          sourceType: 'DELIVERY_LOSS_CONFIRM',
          sourceId: batchId,
          sourceLineId: issueLine._id,
          kind: 'DELIVERY_LOSS' as const,
          orderId,
          orderItemId: issueLine.orderItemId,
          variantId: issueLine.variantId,
          quantity,
          amountVnd,
          costState: (amountVnd === null ? 'INCOMPLETE' : 'KNOWN') as 'INCOMPLETE' | 'KNOWN',
          costSource: (snapshot.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
          scope: 'UNCLASSIFIED' as const,
          effectiveAt: now,
          actorId,
        };
      });
      const fence = await Order.updateOne(
        { _id: orderId, status: order.status, version: order.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn đã thay đổi.');
      await DeliveryLossBatch.create(
        [
          {
            _id: batchId,
            orderId,
            actorId,
            idempotencyKey: key,
            requestFingerprint: fingerprint,
            confirmedAt: now,
            lines: lines.map((line) => ({
              orderItemId: new Types.ObjectId(line.orderItemId),
              quantity: BigInt(line.quantity),
              reason: line.reason,
              evidenceReference: line.evidenceReference,
            })),
          },
        ],
        { session },
      );
      await BusinessEvent.create(events, { session, ordered: true });
    });
  } catch (error) {
    const recovered = await replay();
    if (recovered) return recovered;
    throw error;
  }
  return { batchId: String(batchId), idempotent: false };
}
