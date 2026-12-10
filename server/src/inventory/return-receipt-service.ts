import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import { inventoryWriteUnavailable } from './readiness.js';
import ReturnInventoryHandling from '../models/ReturnInventoryHandling.js';
import { costStockTransitionStaged, recordCostForStockChange } from './cost-stock-transition.js';
import { originalReceivedReturnCost } from './return-original-cost.js';
import { recordReceivedCostEvents } from './return-cost-events.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;
let afterReturnStockLineTestHook: (() => void | Promise<void>) | undefined;
export function setAfterReturnStockLineTestHook(hook?: () => void | Promise<void>): () => void {
  const previous = afterReturnStockLineTestHook;
  afterReturnStockLineTestHook = hook;
  return () => {
    afterReturnStockLineTestHook = previous;
  };
}

/** One posted receipt per return request, recording only quantities independently judged sellable. */
export async function postSellableReturnReceipt(
  adminIdValue: string,
  requestIdValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ receiptId: string; idempotent: boolean }> {
  if (
    !Types.ObjectId.isValid(adminIdValue) ||
    !Types.ObjectId.isValid(requestIdValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Thông tin nhập hàng trả không hợp lệ.');
  const body = raw as Record<string, unknown>;
  if (
    Object.keys(body).some((key) => key !== 'lines') ||
    !Array.isArray(body.lines) ||
    !body.lines.length ||
    body.lines.length > 100
  )
    throw orderInvalid('Danh sách nhập hàng không hợp lệ.');
  const lines = body.lines
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item))
        throw orderInvalid('Dòng nhập hàng không hợp lệ.');
      const line = item as Record<string, unknown>;
      if (
        Object.keys(line).some((key) => key !== 'orderItemId' && key !== 'sellableQty') ||
        typeof line.orderItemId !== 'string' ||
        !/^[a-f\d]{24}$/i.test(line.orderItemId) ||
        typeof line.sellableQty !== 'string' ||
        !/^[1-9]\d{0,18}$/.test(line.sellableQty) ||
        BigInt(line.sellableQty) > MAX_INT64
      )
        throw orderInvalid('Số lượng nhập hàng không hợp lệ.');
      return { orderItemId: line.orderItemId.toLowerCase(), sellableQty: line.sellableQty };
    })
    .sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));
  if (new Set(lines.map((line) => line.orderItemId)).size !== lines.length)
    throw orderInvalid('Dòng nhập hàng bị trùng.');
  assertOrderTransactionReady();
  if (inventoryWriteUnavailable(true)) throw orderConflict('INVENTORY_UNAVAILABLE', 'Kho chưa sẵn sàng.');
  const adminId = new Types.ObjectId(adminIdValue);
  const requestId = new Types.ObjectId(requestIdValue);
  const fingerprint = createHash('sha256').update(JSON.stringify(lines)).digest('hex');
  const existing = async () => {
    const receipt = await InventoryReceipt.findOne({ returnRequestId: requestId }).exec();
    if (!receipt) return undefined;
    if (receipt.returnFingerprint !== fingerprint || receipt.status !== 'POSTED')
      throw orderConflict('RETURN_RECEIPT_ALREADY_POSTED', 'Phiếu nhập cho yêu cầu này đã được ghi sổ.');
    return { receiptId: String(receipt._id), idempotent: true };
  };
  const prior = await existing();
  if (prior) return prior;
  if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true })))
    throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi sổ hàng trả.');
  // The new handling workflow already posts stock itself. The legacy receipt path
  // must not add the same physical goods a second time.
  if (await ReturnInventoryHandling.exists({ requestId }).lean().exec()) {
    throw orderConflict('RETURN_HANDLING_ALREADY_RECORDED', 'Kho đã ghi nhận kết quả cho yêu cầu này.');
  }
  const receiptId = new Types.ObjectId();
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)))
        throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi sổ hàng trả.');
      if (await ReturnInventoryHandling.exists({ requestId }).session(session)) {
        throw orderConflict('RETURN_HANDLING_ALREADY_RECORDED', 'Kho đã ghi nhận kết quả cho yêu cầu này.');
      }
      const request = await CustomerReturnRequest.findById(requestId).session(session).exec();
      if (!request || request.type !== 'RETURN_DELIVERED') throw orderNotFound();
      if (!['REFUND_PENDING', 'COMPLETED'].includes(request.status))
        throw orderConflict('RETURN_STATE_CHANGED', 'Cần nhận và kiểm tra hàng trước khi nhập kho.');
      const order = await Order.findById(request.orderId).session(session).exec();
      if (!order || order.status !== 'COMPLETED' || order.demoOnly)
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng không hợp lệ.');
      const receiptLines = lines.map((line) => {
        const returned = request.lines.find((item) => String(item.orderItemId) === line.orderItemId);
        const ordered = order.items.find((item) => String(item._id) === line.orderItemId);
        const quantity = BigInt(line.sellableQty);
        if (
          !returned ||
          !ordered ||
          quantity > returned.acceptedQty ||
          returned.acceptedQty > returned.receivedQty
        )
          throw orderInvalid('Số lượng bán được vượt lượng hàng đã nhận và chấp nhận.');
        return {
          variantId: ordered.variantId,
          skuSnapshot: ordered.sku,
          quantity,
          returnOrderItemId: ordered._id,
        };
      });
      const [receipt] = await InventoryReceipt.create(
        [
          {
            _id: receiptId,
            returnRequestId: requestId,
            returnFingerprint: fingerprint,
            receiptCode: `RET-${requestId}`,
            kind: 'RECEIPT',
            status: 'POSTED',
            receivedAt: now,
            createdBy: adminId,
            postedBy: adminId,
            postedAt: now,
            note: `Nhập hàng đạt kiểm tra từ yêu cầu ${requestId}`,
            lines: receiptLines,
          },
        ],
        { session },
      );
      for (const line of receipt.lines) {
        const update = await InventoryBalance.updateOne(
          {
            variantId: line.variantId,
            openingStatus: 'OPENING_RECORDED',
            onHand: { $lte: MAX_INT64 - line.quantity },
          },
          { $inc: { onHand: line.quantity } },
          { session },
        ).exec();
        if (update.modifiedCount !== 1)
          throw orderConflict('INVENTORY_CHANGED', 'Số dư kho không đủ điều kiện nhập.');
        const balance = await InventoryBalance.findOne({ variantId: line.variantId }).session(session).exec();
        if (!balance || balance.reserved > balance.onHand)
          throw orderConflict('INVENTORY_CHANGED', 'Số dư kho không hợp lệ.');
        if (costStockTransitionStaged()) {
          const prior = await ReturnInventoryHandling.find({ orderId: order._id }).session(session).exec();
          const earlierRequests = await CustomerReturnRequest.find({
            orderId: order._id,
            type: 'RETURN_DELIVERED',
          })
            .select('_id')
            .session(session)
            .lean()
            .exec();
          const earlierReceipts = await InventoryReceipt.find({
            returnRequestId: { $in: earlierRequests.map((entry) => entry._id) },
            status: 'POSTED',
            _id: { $ne: receiptId },
          })
            .session(session)
            .exec();
          const priorPhysicalReceivedQty =
            prior
              .flatMap((handling) => handling.lines)
              .filter((handled) => String(handled.orderItemId) === String(line.returnOrderItemId))
              .reduce((sum, handled) => sum + handled.receivedQty, 0n) +
            earlierReceipts
              .flatMap((entry) => entry.lines)
              .filter((entry) => String(entry.returnOrderItemId) === String(line.returnOrderItemId))
              .reduce((sum, entry) => sum + entry.quantity, 0n);
          const originalCost = await originalReceivedReturnCost(
            {
              orderId: order._id,
              orderItemId: line.returnOrderItemId!,
              priorPhysicalReceivedQty,
              receivedQty: line.quantity,
              sellableQty: line.quantity,
            },
            session,
          );
          await recordReceivedCostEvents(
            {
              order,
              orderItemId: line.returnOrderItemId!,
              variantId: line.variantId,
              sourceType: 'RETURN_RECEIPT',
              sourceId: receiptId,
              actorId: adminId,
              at: now,
              receivedQty: line.quantity,
              sellableQty: line.quantity,
              allocation: originalCost,
              delivered: true,
            },
            session,
          );
          await recordCostForStockChange(
            {
              variantId: line.variantId,
              sourceKey: `return-receipt:${requestId}:${line.returnOrderItemId}`,
              sourceType: 'RETURN_RECEIPT',
              sourceId: receiptId,
              sourceLineId: line._id,
              eventKind: 'RETURN_SELLABLE',
              beforeOnHand: balance.onHand - line.quantity,
              afterOnHand: balance.onHand,
              change: 'ORIGINAL_COST_RETURN',
              incomingCostVnd: originalCost.sellableCostVnd,
              actorId: adminId,
              effectiveAt: now,
            },
            session,
          );
        }
        await InventoryMovement.create(
          [
            {
              operationKey: `return-receipt:${requestId}:${line.returnOrderItemId}`,
              variantId: line.variantId,
              skuSnapshot: line.skuSnapshot,
              kind: 'RECEIPT',
              deltaOnHand: line.quantity,
              deltaReserved: 0n,
              onHandAfter: balance.onHand,
              reservedAfter: balance.reserved,
              referenceType: 'RECEIPT',
              referenceId: receiptId,
              referenceLineId: line._id,
              actorId: adminId,
              reason: 'RETURN_SELLABLE',
            },
          ],
          { session },
        );
        await afterReturnStockLineTestHook?.();
      }
      const fence = await Order.updateOne(
        { _id: order._id, status: 'COMPLETED', version: order.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi.');
    });
  } catch (error) {
    const receipt = await existing();
    if (receipt) return receipt;
    throw error;
  }
  return { receiptId: String(receiptId), idempotent: false };
}
