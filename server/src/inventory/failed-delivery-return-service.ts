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
import DeliveryLossBatch from '../models/DeliveryLossBatch.js';
import BusinessEvent from '../models/BusinessEvent.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { assertMatchingPostedIssue } from '../orders/order-fulfillment-service.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import { inventoryWriteUnavailable } from './readiness.js';
import { costStockTransitionStaged, recordCostForStockChange } from './cost-stock-transition.js';
import { originalReceivedReturnCost } from './return-original-cost.js';
import { recordReceivedCostEvents } from './return-cost-events.js';
import { allocateIssuedCost } from './cost-calculation.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
export async function recordFailedDeliveryReturn(
  adminValue: string,
  orderValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ batchId: string; receiptId: string | null; idempotent: boolean }> {
  // Receiving failed COD goods writes stock and cost events. It is part of the
  // Feature 012 runtime surface and must not bypass the cost/stock gate.
  if (!costStockTransitionStaged())
    throw orderConflict('COST_UNAVAILABLE', 'Nhận hàng giao thất bại chưa được mở.');
  return recordIssuedGoodsReturn(adminValue, orderValue, raw, now, 'COD_FAILED');
}

/** Only stock explicitly found after an evidenced VNPAY loss is received; payment/order remain unchanged. */
export async function recordVnpayFoundDeliveryReturn(
  adminValue: string,
  orderValue: string,
  raw: unknown,
  now = new Date(),
): Promise<{ batchId: string; receiptId: string | null; idempotent: boolean }> {
  if (!costStockTransitionStaged())
    throw orderConflict('COST_UNAVAILABLE', 'Nhận hàng tìm lại chưa được mở.');
  return recordIssuedGoodsReturn(adminValue, orderValue, raw, now, 'VNPAY_FOUND');
}

async function recordIssuedGoodsReturn(
  adminValue: string,
  orderValue: string,
  raw: unknown,
  now: Date,
  mode: 'COD_FAILED' | 'VNPAY_FOUND',
): Promise<{ batchId: string; receiptId: string | null; idempotent: boolean }> {
  if (
    !Types.ObjectId.isValid(adminValue) ||
    !Types.ObjectId.isValid(orderValue) ||
    !Number.isFinite(now.getTime()) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    throw orderInvalid('Thông tin nhận hàng không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => !['expectedVersion', 'idempotencyKey', 'lines'].includes(key)) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    Number(input.expectedVersion) < 0 ||
    typeof input.idempotencyKey !== 'string' ||
    !KEY.test(input.idempotencyKey) ||
    !Array.isArray(input.lines) ||
    input.lines.length === 0 ||
    input.lines.length > 100
  )
    throw orderInvalid('Danh sách nhận hàng không hợp lệ.');
  const lines = input.lines
    .map((value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw orderInvalid('Dòng nhận hàng không hợp lệ.');
      const line = value as Record<string, unknown>;
      if (
        Object.keys(line).some(
          (key) =>
            !['orderItemId', 'receivedQty', 'sellableQty', 'conditionNote', 'foundLossEventId'].includes(key),
        ) ||
        typeof line.orderItemId !== 'string' ||
        !/^[a-f\d]{24}$/i.test(line.orderItemId) ||
        (line.foundLossEventId !== undefined &&
          (typeof line.foundLossEventId !== 'string' || !/^[a-f\d]{24}$/i.test(line.foundLossEventId))) ||
        (line.foundLossEventId !== undefined &&
          (typeof line.conditionNote !== 'string' || !line.conditionNote.trim())) ||
        typeof line.receivedQty !== 'string' ||
        !/^[1-9]\d{0,18}$/.test(line.receivedQty) ||
        BigInt(line.receivedQty) > MAX_INT64 ||
        typeof line.sellableQty !== 'string' ||
        !/^(0|[1-9]\d{0,18})$/.test(line.sellableQty) ||
        BigInt(line.sellableQty) > BigInt(line.receivedQty) ||
        typeof line.conditionNote !== 'string' ||
        line.conditionNote.length > 2000 ||
        (BigInt(line.sellableQty) < BigInt(line.receivedQty) && !line.conditionNote.trim())
      )
        throw orderInvalid('Số lượng nhận, bán được hoặc ghi chú không hợp lệ.');
      return {
        orderItemId: line.orderItemId.toLowerCase(),
        receivedQty: line.receivedQty,
        sellableQty: line.sellableQty,
        conditionNote: line.conditionNote.trim(),
        foundLossEventId:
          typeof line.foundLossEventId === 'string' ? line.foundLossEventId.toLowerCase() : null,
      };
    })
    .sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));
  if (new Set(lines.map((line) => line.orderItemId)).size !== lines.length)
    throw orderInvalid('Dòng nhận hàng bị trùng.');
  if (mode === 'VNPAY_FOUND' && lines.some((line) => !line.foundLossEventId)) {
    throw orderInvalid('Hàng tìm lại cần biên bản thất lạc của từng dòng.');
  }
  if (lines.some((line) => line.foundLossEventId) && !costStockTransitionStaged()) {
    throw orderConflict('COST_UNAVAILABLE', 'Nhận lại hàng đã khai mất chưa được mở.');
  }
  assertOrderTransactionReady();
  if (inventoryWriteUnavailable(true)) throw orderConflict('INVENTORY_UNAVAILABLE', 'Kho chưa sẵn sàng.');
  const adminId = new Types.ObjectId(adminValue);
  const orderId = new Types.ObjectId(orderValue);
  const key = input.idempotencyKey;
  if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true })))
    throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hàng về.');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        adminId: String(adminId),
        orderId: String(orderId),
        expectedVersion: input.expectedVersion,
        lines,
      }),
    )
    .digest('hex');
  const replay = async () => {
    const batch = await FailedDeliveryReturn.findOne({ orderId, idempotencyKey: key }).exec();
    if (!batch) return undefined;
    if (batch.requestFingerprint !== fingerprint)
      throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Mã yêu cầu đã dùng cho nội dung khác.');
    return {
      batchId: String(batch._id),
      receiptId: batch.inventoryReceiptId ? String(batch.inventoryReceiptId) : null,
      idempotent: true,
    };
  };
  const existing = await replay();
  if (existing) return existing;
  const batchId = new Types.ObjectId();
  const receiptId = lines.some((line) => BigInt(line.sellableQty) > 0n) ? new Types.ObjectId() : null;
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)))
        throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được ghi nhận hàng về.');
      const order = await Order.findById(orderId).session(session).exec();
      if (!order) throw orderNotFound();
      if (
        order.demoOnly ||
        order.version !== input.expectedVersion ||
        (mode === 'COD_FAILED'
          ? order.deadlinePolicyVersion !== 'COD_V1' ||
            order.status !== 'CANCELLED' ||
            order.cancelReason !== 'DELIVERY_FAILED'
          : order.deadlinePolicyVersion !== '008_V1' || order.status !== 'SHIPPING')
      ) {
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng không còn đủ điều kiện nhận hàng.');
      }
      const payment = await Payment.findOne(
        mode === 'COD_FAILED'
          ? { orderId, method: 'COD', status: 'CANCELLED', verifiedReceivedAmountVnd: 0n }
          : {
              orderId,
              method: 'VNPAY',
              providerId: 'VNPAY',
              status: 'PAID',
              verifiedReceivedAmountVnd: order.totalVnd,
            },
      )
        .session(session)
        .exec();
      if (!payment)
        throw orderConflict('ORDER_STATE_CHANGED', 'Thanh toán không phù hợp để ghi nhận hàng về.');
      const issue = await InventoryIssue.findOne({ orderId }).session(session).exec();
      assertMatchingPostedIssue(order, issue);
      const reservations = await InventoryReservation.find({ orderId }).session(session).exec();
      if (
        reservations.length !== order.items.length ||
        order.items.some(
          (item) =>
            !reservations.some(
              (entry) =>
                String(entry.orderItemId) === String(item._id) &&
                String(entry.variantId) === String(item.variantId) &&
                entry.quantity === item.quantity &&
                entry.status === 'CONSUMED',
            ),
        )
      )
        throw orderConflict('ORDER_STATE_CHANGED', 'Chứng từ xuất không còn khớp với đơn hàng.');
      const previous = await FailedDeliveryReturn.find({ orderId }).session(session).exec();
      const losses = await DeliveryLossBatch.find({ orderId }).session(session).exec();
      const lossEvents = await BusinessEvent.find({
        orderId,
        sourceType: 'DELIVERY_LOSS_CONFIRM',
        kind: 'DELIVERY_LOSS',
      })
        .session(session)
        .exec();
      const compensations = await BusinessEvent.find({
        orderId,
        sourceType: 'DELIVERY_LOSS_FOUND',
        kind: 'LOSS_COMPENSATION',
      })
        .session(session)
        .exec();
      const snapshots = lines.map((line) => {
        const item = order.items.find((candidate) => String(candidate._id) === line.orderItemId);
        if (!item) throw orderInvalid('Dòng hàng không thuộc đơn.');
        const prior = previous
          .flatMap((batch) => batch.lines)
          .filter((entry) => String(entry.orderItemId) === line.orderItemId)
          .reduce((sum, entry) => sum + entry.receivedQty, 0n);
        const lost = losses
          .flatMap((batch) => batch.lines)
          .filter((entry) => String(entry.orderItemId) === line.orderItemId)
          .reduce((sum, entry) => sum + entry.quantity, 0n);
        const alreadyFound = compensations
          .filter((event) => String(event.orderItemId) === line.orderItemId)
          .reduce((sum, event) => sum + event.quantity, 0n);
        const quantity = BigInt(line.receivedQty);
        if (prior + lost - alreadyFound + (line.foundLossEventId ? 0n : quantity) > item.quantity) {
          throw orderConflict(
            'RETURN_QUANTITY_EXCEEDED',
            'Số lượng đã nhận và thất lạc vượt số lượng đã xuất.',
          );
        }
        const originalLoss = line.foundLossEventId
          ? lossEvents.find(
              (event) =>
                String(event._id) === line.foundLossEventId && String(event.orderItemId) === line.orderItemId,
            )
          : null;
        if (line.foundLossEventId && !originalLoss)
          throw orderConflict('LOSS_NOT_FOUND', 'Không tìm thấy biên bản thất lạc của dòng hàng.');
        if (originalLoss) {
          const foundQty = compensations
            .filter((event) => String(event.compensatesEventId) === String(originalLoss._id))
            .reduce((sum, event) => sum + event.quantity, 0n);
          if (foundQty + quantity > originalLoss.quantity)
            throw orderConflict('RETURN_QUANTITY_EXCEEDED', 'Hàng tìm lại vượt lượng đã khai mất.');
        }
        return {
          orderItemId: item._id,
          variantId: item.variantId,
          sku: item.sku,
          receivedQty: quantity,
          sellableQty: BigInt(line.sellableQty),
          conditionNote: line.conditionNote,
          foundLossEventId: originalLoss?._id ?? null,
        };
      });
      const fence = await Order.updateOne(
        {
          _id: orderId,
          status: mode === 'COD_FAILED' ? 'CANCELLED' : 'SHIPPING',
          ...(mode === 'COD_FAILED' ? { cancelReason: 'DELIVERY_FAILED' } : {}),
          version: order.version,
        },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1) throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi.');
      await FailedDeliveryReturn.create(
        [
          {
            _id: batchId,
            orderId,
            idempotencyKey: key,
            requestFingerprint: fingerprint,
            actorId: adminId,
            receivedAt: now,
            inventoryReceiptId: receiptId,
            lines: snapshots,
          },
        ],
        { session },
      );
      const returnCosts = new Map<string, Awaited<ReturnType<typeof originalReceivedReturnCost>>>();
      if (costStockTransitionStaged()) {
        for (const line of snapshots) {
          const priorPhysicalReceivedQty = previous
            .flatMap((batch) => batch.lines)
            .filter((entry) => String(entry.orderItemId) === String(line.orderItemId))
            .reduce((total, entry) => total + entry.receivedQty, 0n);
          const foundLoss = line.foundLossEventId
            ? lossEvents.find((event) => String(event._id) === String(line.foundLossEventId))
            : null;
          const allocation = foundLoss
            ? (() => {
                const alreadyFound = compensations
                  .filter((event) => String(event.compensatesEventId) === String(foundLoss._id))
                  .reduce((sum, event) => sum + event.quantity, 0n);
                if (foundLoss.costState === 'KNOWN' && foundLoss.amountVnd == null)
                  throw orderConflict('COST_SNAPSHOT_MISSING', 'Giá vốn hàng mất không hợp lệ.');
                if (foundLoss.costState !== 'KNOWN')
                  return { receivedCostVnd: null, sellableCostVnd: null, damagedCostVnd: null };
                const amount = foundLoss.amountVnd!;
                const base = allocateIssuedCost(amount, foundLoss.quantity, alreadyFound);
                const sellableCostVnd =
                  allocateIssuedCost(amount, foundLoss.quantity, alreadyFound + line.sellableQty) - base;
                const receivedCostVnd =
                  allocateIssuedCost(amount, foundLoss.quantity, alreadyFound + line.receivedQty) - base;
                return {
                  receivedCostVnd,
                  sellableCostVnd,
                  damagedCostVnd: receivedCostVnd - sellableCostVnd,
                };
              })()
            : await originalReceivedReturnCost(
                {
                  orderId,
                  orderItemId: line.orderItemId,
                  priorPhysicalReceivedQty:
                    priorPhysicalReceivedQty -
                    previous
                      .flatMap((batch) => batch.lines)
                      .filter(
                        (entry) =>
                          String(entry.orderItemId) === String(line.orderItemId) && !!entry.foundLossEventId,
                      )
                      .reduce((total, entry) => total + entry.receivedQty, 0n),
                  receivedQty: line.receivedQty,
                  sellableQty: line.sellableQty,
                },
                session,
              );
          returnCosts.set(String(line.orderItemId), allocation);
          if (foundLoss) {
            await BusinessEvent.create(
              [
                {
                  sourceKey: `loss-found:${batchId}:${line.orderItemId}`,
                  sourceType: 'DELIVERY_LOSS_FOUND',
                  sourceId: batchId,
                  sourceLineId: line.orderItemId,
                  kind: 'LOSS_COMPENSATION',
                  orderId,
                  orderItemId: line.orderItemId,
                  variantId: line.variantId,
                  quantity: line.receivedQty,
                  amountVnd: allocation.receivedCostVnd === null ? null : -allocation.receivedCostVnd,
                  costState: allocation.receivedCostVnd === null ? 'INCOMPLETE' : 'KNOWN',
                  costSource: (foundLoss.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
                  scope: foundLoss.scope,
                  effectiveAt: now,
                  actorId: adminId,
                  compensatesEventId: foundLoss._id,
                },
              ],
              { session },
            );
          }
          await recordReceivedCostEvents(
            {
              order,
              orderItemId: line.orderItemId,
              variantId: line.variantId,
              sourceType: 'FAILED_DELIVERY_RETURN',
              sourceId: batchId,
              actorId: adminId,
              at: now,
              receivedQty: line.receivedQty,
              sellableQty: line.sellableQty,
              allocation,
              delivered: false,
            },
            session,
          );
        }
      }
      if (receiptId) {
        const [receipt] = await InventoryReceipt.create(
          [
            {
              _id: receiptId,
              deliveryReturnBatchId: batchId,
              receiptCode: `FDR-${batchId}`,
              kind: 'RECEIPT',
              status: 'POSTED',
              receivedAt: now,
              createdBy: adminId,
              postedBy: adminId,
              postedAt: now,
              note: `${mode === 'COD_FAILED' ? 'Hàng giao thất bại' : 'Hàng tìm lại sau thất lạc'} đã nhận và kiểm tra: ${order.orderCode}`,
              lines: snapshots
                .filter((line) => line.sellableQty > 0n)
                .map((line) => ({
                  variantId: line.variantId,
                  skuSnapshot: line.sku,
                  quantity: line.sellableQty,
                  returnOrderItemId: line.orderItemId,
                })),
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
          const balance = await InventoryBalance.findOne({ variantId: line.variantId })
            .session(session)
            .exec();
          if (!balance || balance.reserved > balance.onHand)
            throw orderConflict('INVENTORY_CHANGED', 'Số dư kho không hợp lệ.');
          if (costStockTransitionStaged()) {
            const originalCost = returnCosts.get(String(line.returnOrderItemId));
            if (!originalCost)
              throw orderConflict('INVENTORY_CHANGED', 'Thiếu phân bổ giá vốn hàng thực nhận.');
            await recordCostForStockChange(
              {
                variantId: line.variantId,
                sourceKey: `failed-delivery-return:${batchId}:${line.returnOrderItemId}`,
                sourceType: 'FAILED_DELIVERY_RETURN',
                sourceId: batchId,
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
                operationKey: `failed-delivery-return:${batchId}:${line.returnOrderItemId}`,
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
                reason: 'FAILED_DELIVERY_SELLABLE',
              },
            ],
            { session },
          );
        }
      }
    });
  } catch (error) {
    const recovered = await replay();
    if (recovered) return recovered;
    throw error;
  }
  return { batchId: String(batchId), receiptId: receiptId ? String(receiptId) : null, idempotent: false };
}

export async function listFailedDeliveryReturns(orderValue: string) {
  if (!Types.ObjectId.isValid(orderValue)) throw orderNotFound();
  const order = await Order.findById(orderValue).lean().exec();
  if (!order || order.cancelReason !== 'DELIVERY_FAILED') throw orderNotFound();
  const batches = await FailedDeliveryReturn.find({ orderId: order._id })
    .sort({ receivedAt: 1, _id: 1 })
    .lean()
    .exec();
  return batches.map((batch) => ({
    id: String(batch._id),
    actorId: String(batch.actorId),
    receivedAt: batch.receivedAt.toISOString(),
    receiptId: batch.inventoryReceiptId ? String(batch.inventoryReceiptId) : null,
    lines: batch.lines.map((line) => ({
      orderItemId: String(line.orderItemId),
      sku: line.sku,
      receivedQty: String(line.receivedQty),
      sellableQty: String(line.sellableQty),
      conditionNote: line.conditionNote,
      foundLossEventId: line.foundLossEventId ? String(line.foundLossEventId) : null,
    })),
  }));
}
