import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import User from '../models/User.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import InventoryIssue from '../models/InventoryIssue.js';
import InventoryReservation from '../models/InventoryReservation.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import FailedDeliveryReturn from '../models/FailedDeliveryReturn.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { assertMatchingPostedIssue } from '../orders/order-fulfillment-service.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import { inventoryWriteUnavailable } from './readiness.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
export async function recordFailedDeliveryReturn(adminValue: string, orderValue: string, raw: unknown, now = new Date()): Promise<{ batchId: string; receiptId: string | null; idempotent: boolean }> {
  if (!Types.ObjectId.isValid(adminValue) || !Types.ObjectId.isValid(orderValue) || !Number.isFinite(now.getTime()) || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw orderInvalid('Thông tin nhận hàng không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (Object.keys(input).some((key) => !['expectedVersion', 'idempotencyKey', 'lines'].includes(key)) || !Number.isSafeInteger(input.expectedVersion) || Number(input.expectedVersion) < 0 ||
      typeof input.idempotencyKey !== 'string' || !KEY.test(input.idempotencyKey) || !Array.isArray(input.lines) || input.lines.length === 0 || input.lines.length > 100) throw orderInvalid('Danh sách nhận hàng không hợp lệ.');
  const lines = input.lines.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw orderInvalid('Dòng nhận hàng không hợp lệ.');
    const line = value as Record<string, unknown>;
    if (Object.keys(line).some((key) => !['orderItemId', 'receivedQty', 'sellableQty', 'conditionNote'].includes(key)) ||
        typeof line.orderItemId !== 'string' || !/^[a-f\d]{24}$/i.test(line.orderItemId) ||
        typeof line.receivedQty !== 'string' || !/^[1-9]\d{0,18}$/.test(line.receivedQty) || BigInt(line.receivedQty) > MAX_INT64 ||
        typeof line.sellableQty !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(line.sellableQty) || BigInt(line.sellableQty) > BigInt(line.receivedQty) ||
        typeof line.conditionNote !== 'string' || line.conditionNote.length > 2000 || (BigInt(line.sellableQty) < BigInt(line.receivedQty) && !line.conditionNote.trim())) throw orderInvalid('Số lượng nhận, bán được hoặc ghi chú không hợp lệ.');
    return { orderItemId: line.orderItemId.toLowerCase(), receivedQty: line.receivedQty, sellableQty: line.sellableQty, conditionNote: line.conditionNote.trim() };
  }).sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));
  if (new Set(lines.map((line) => line.orderItemId)).size !== lines.length) throw orderInvalid('Dòng nhận hàng bị trùng.');
  assertOrderTransactionReady(); if (inventoryWriteUnavailable(true)) throw orderConflict('INVENTORY_UNAVAILABLE', 'Kho chưa sẵn sàng.');
  const adminId = new Types.ObjectId(adminValue); const orderId = new Types.ObjectId(orderValue); const key = input.idempotencyKey;
  if (!await User.exists({ _id: adminId, role: 'ADMIN', isActive: true })) throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hàng về.');
  const fingerprint = createHash('sha256').update(JSON.stringify({ adminId: String(adminId), orderId: String(orderId), expectedVersion: input.expectedVersion, lines })).digest('hex');
  const replay = async () => {
    const batch = await FailedDeliveryReturn.findOne({ orderId, idempotencyKey: key }).exec(); if (!batch) return undefined;
    if (batch.requestFingerprint !== fingerprint) throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
    return { batchId: String(batch._id), receiptId: batch.inventoryReceiptId ? String(batch.inventoryReceiptId) : null, idempotent: true };
  };
  const existing = await replay(); if (existing) return existing;
  const batchId = new Types.ObjectId(); const receiptId = lines.some((line) => BigInt(line.sellableQty) > 0n) ? new Types.ObjectId() : null;
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)) throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hàng về.');
      const order = await Order.findById(orderId).session(session).exec(); if (!order) throw orderNotFound();
      if (order.demoOnly || order.deadlinePolicyVersion !== 'COD_V1' || order.status !== 'CANCELLED' || order.cancelReason !== 'DELIVERY_FAILED' || order.version !== input.expectedVersion) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng không còn đủ điều kiện nhận hàng.');
      const payment = await Payment.findOne({ orderId, method: 'COD', status: 'CANCELLED', verifiedReceivedAmountVnd: 0n }).session(session).exec();
      if (!payment) throw orderConflict('ORDER_STATE_CHANGED', 'Thanh toán không phù hợp để ghi nhận hàng về.');
      const issue = await InventoryIssue.findOne({ orderId }).session(session).exec(); assertMatchingPostedIssue(order, issue);
      const reservations = await InventoryReservation.find({ orderId }).session(session).exec();
      if (reservations.length !== order.items.length || order.items.some((item) => !reservations.some((entry) => String(entry.orderItemId) === String(item._id) && String(entry.variantId) === String(item.variantId) && entry.quantity === item.quantity && entry.status === 'CONSUMED'))) throw orderConflict('ORDER_STATE_CHANGED', 'Chứng từ xuất không còn khớp với đơn hàng.');
      const previous = await FailedDeliveryReturn.find({ orderId }).session(session).exec();
      const snapshots = lines.map((line) => {
        const item = order.items.find((candidate) => String(candidate._id) === line.orderItemId); if (!item) throw orderInvalid('Dòng hàng không thuộc đơn.');
        const prior = previous.flatMap((batch) => batch.lines).filter((entry) => String(entry.orderItemId) === line.orderItemId).reduce((sum, entry) => sum + entry.receivedQty, 0n);
        if (prior + BigInt(line.receivedQty) > item.quantity) throw orderConflict('RETURN_QUANTITY_EXCEEDED', 'Số lượng đã nhận vượt số lượng đã giao.');
        return { orderItemId: item._id, variantId: item.variantId, sku: item.sku, receivedQty: BigInt(line.receivedQty), sellableQty: BigInt(line.sellableQty), conditionNote: line.conditionNote };
      });
      const fence = await Order.updateOne({ _id: orderId, status: 'CANCELLED', cancelReason: 'DELIVERY_FAILED', version: order.version }, { $inc: { version: 1 } }, { session }).exec();
      if (fence.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi.');
      await FailedDeliveryReturn.create([{ _id: batchId, orderId, idempotencyKey: key, requestFingerprint: fingerprint, actorId: adminId, receivedAt: now, inventoryReceiptId: receiptId, lines: snapshots }], { session });
      if (receiptId) {
        const [receipt] = await InventoryReceipt.create([{ _id: receiptId, deliveryReturnBatchId: batchId, receiptCode: `FDR-${batchId}`, kind: 'RECEIPT', status: 'POSTED',
          receivedAt: now, createdBy: adminId, postedBy: adminId, postedAt: now, note: `Hàng giao thất bại đã nhận và kiểm tra: ${order.orderCode}`,
          lines: snapshots.filter((line) => line.sellableQty > 0n).map((line) => ({ variantId: line.variantId, skuSnapshot: line.sku, quantity: line.sellableQty, returnOrderItemId: line.orderItemId })) }], { session });
        for (const line of receipt.lines) {
          const update = await InventoryBalance.updateOne({ variantId: line.variantId, openingStatus: 'OPENING_RECORDED', onHand: { $lte: MAX_INT64 - line.quantity } }, { $inc: { onHand: line.quantity } }, { session }).exec();
          if (update.modifiedCount !== 1) throw orderConflict('INVENTORY_CHANGED', 'Số dư kho không đủ điều kiện nhập.');
          const balance = await InventoryBalance.findOne({ variantId: line.variantId }).session(session).exec();
          if (!balance || balance.reserved > balance.onHand) throw orderConflict('INVENTORY_CHANGED', 'Số dư kho không hợp lệ.');
          await InventoryMovement.create([{ operationKey: `failed-delivery-return:${batchId}:${line.returnOrderItemId}`, variantId: line.variantId, skuSnapshot: line.skuSnapshot,
            kind: 'RECEIPT', deltaOnHand: line.quantity, deltaReserved: 0n, onHandAfter: balance.onHand, reservedAfter: balance.reserved,
            referenceType: 'RECEIPT', referenceId: receiptId, referenceLineId: line._id, actorId: adminId, reason: 'FAILED_DELIVERY_SELLABLE' }], { session });
        }
      }
    });
  } catch (error) { const recovered = await replay(); if (recovered) return recovered; throw error; }
  return { batchId: String(batchId), receiptId: receiptId ? String(receiptId) : null, idempotent: false };
}

export async function listFailedDeliveryReturns(orderValue: string) {
  if (!Types.ObjectId.isValid(orderValue)) throw orderNotFound();
  const order = await Order.findById(orderValue).lean().exec(); if (!order || order.cancelReason !== 'DELIVERY_FAILED') throw orderNotFound();
  const batches = await FailedDeliveryReturn.find({ orderId: order._id }).sort({ receivedAt: 1, _id: 1 }).lean().exec();
  return batches.map((batch) => ({ id: String(batch._id), actorId: String(batch.actorId), receivedAt: batch.receivedAt.toISOString(),
    receiptId: batch.inventoryReceiptId ? String(batch.inventoryReceiptId) : null,
    lines: batch.lines.map((line) => ({ orderItemId: String(line.orderItemId), sku: line.sku, receivedQty: String(line.receivedQty), sellableQty: String(line.sellableQty), conditionNote: line.conditionNote })) }));
}
