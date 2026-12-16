import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import Order from '../models/Order.js';
import ReturnInventoryHandling from '../models/ReturnInventoryHandling.js';
import User, { type UserRole } from '../models/User.js';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import { inventoryWriteUnavailable } from './readiness.js';
import { costStockTransitionStaged, recordCostForStockChange } from './cost-stock-transition.js';
import { originalReceivedReturnCost } from './return-original-cost.js';
import { recordReceivedCostEvents } from './return-cost-events.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;
type HandlingActor = { id: Types.ObjectId; role: UserRole };
type HandlingLine = {
  orderItemId: string;
  receivedQty: bigint;
  sellableQty: bigint;
  unsellableQty: bigint;
  note: string;
};

function parseLines(raw: unknown): HandlingLine[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw orderInvalid('Thông tin xử lý hàng trả không hợp lệ.');
  const body = raw as Record<string, unknown>;
  if (
    Object.keys(body).some((key) => key !== 'lines') ||
    !Array.isArray(body.lines) ||
    !body.lines.length ||
    body.lines.length > 100
  )
    throw orderInvalid('Cần nhập đủ các dòng hàng trả.');
  const lines = body.lines
    .map((rawLine) => {
      if (!rawLine || typeof rawLine !== 'object' || Array.isArray(rawLine))
        throw orderInvalid('Dòng hàng trả không hợp lệ.');
      const line = rawLine as Record<string, unknown>;
      const quantity = (value: unknown) =>
        typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= MAX_INT64;
      if (
        Object.keys(line).some(
          (key) => !['orderItemId', 'receivedQty', 'sellableQty', 'unsellableQty', 'note'].includes(key),
        ) ||
        typeof line.orderItemId !== 'string' ||
        !/^[a-f\d]{24}$/i.test(line.orderItemId) ||
        !quantity(line.receivedQty) ||
        !quantity(line.sellableQty) ||
        !quantity(line.unsellableQty) ||
        typeof line.note !== 'string' ||
        line.note.length > 1000 ||
        BigInt(line.receivedQty as string) !==
          BigInt(line.sellableQty as string) + BigInt(line.unsellableQty as string) ||
        (BigInt(line.unsellableQty as string) > 0n && !line.note.trim())
      )
        throw orderInvalid('Số lượng hoặc ghi chú xử lý hàng trả không hợp lệ.');
      return {
        orderItemId: line.orderItemId.toLowerCase(),
        receivedQty: BigInt(line.receivedQty as string),
        sellableQty: BigInt(line.sellableQty as string),
        unsellableQty: BigInt(line.unsellableQty as string),
        note: line.note.trim(),
      };
    })
    .sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));
  if (
    new Set(lines.map((line) => line.orderItemId)).size !== lines.length ||
    lines.every((line) => line.receivedQty === 0n)
  )
    throw orderInvalid('Mỗi dòng chỉ xuất hiện một lần và cần có lượng thực nhận.');
  return lines;
}

function toDto(
  record: import('mongoose').Require_id<
    import('mongoose').InferSchemaType<typeof ReturnInventoryHandling.schema>
  >,
  idempotent = false,
) {
  return {
    id: String(record._id),
    requestId: String(record.requestId),
    orderId: String(record.orderId),
    receiptId: record.receiptId ? String(record.receiptId) : null,
    handledAt: record.handledAt.toISOString(),
    idempotent,
    lines: record.lines.map((line) => ({
      orderItemId: String(line.orderItemId),
      sku: line.skuSnapshot,
      receivedQty: String(line.receivedQty),
      sellableQty: String(line.sellableQty),
      unsellableQty: String(line.unsellableQty),
      note: line.note ?? '',
    })),
  };
}

/** Inventory-only read model; no customer, payment, refund or financial details are included. */
export async function listReturnHandlingQueue() {
  const requests = await CustomerReturnRequest.find({
    type: 'RETURN_DELIVERED',
    status: { $in: ['REFUND_PENDING', 'COMPLETED'] },
  })
    .sort({ updatedAt: 1, _id: 1 })
    .exec();
  const pending = [];
  for (const request of requests) {
    const [handling, legacyReceipt, order] = await Promise.all([
      ReturnInventoryHandling.findOne({ requestId: request._id }).lean().exec(),
      InventoryReceipt.findOne({ returnRequestId: request._id, status: 'POSTED' }).exec(),
      Order.findById(request.orderId).select('orderCode items demoOnly').exec(),
    ]);
    if (handling || !order || order.demoOnly) continue;
    const lines = request.lines.map((line) => {
      const item = order.items.find((candidate) => String(candidate._id) === String(line.orderItemId));
      const legacyQty =
        legacyReceipt?.lines
          .filter((receiptLine) => String(receiptLine.returnOrderItemId) === String(line.orderItemId))
          .reduce((sum: bigint, receiptLine) => sum + BigInt(receiptLine.quantity), 0n) ?? 0n;
      return {
        orderItemId: String(line.orderItemId),
        sku: line.sku,
        approvedQty: String(line.approvedQty),
        inspectedReceivedQty: String(line.receivedQty),
        legacySellableQty: legacyQty.toString(),
        remainingQty: (BigInt(line.approvedQty) > legacyQty
          ? BigInt(line.approvedQty) - legacyQty
          : 0n
        ).toString(),
        productName: item?.productName ?? null,
      };
    });
    if (lines.some((line) => BigInt(line.remainingQty) > 0n))
      pending.push({
        requestId: String(request._id),
        orderId: String(order._id),
        orderCode: order.orderCode,
        lines,
      });
  }
  return { requests: pending };
}

export async function handleReturnedGoods(
  actor: HandlingActor,
  requestIdValue: string,
  raw: unknown,
  now = new Date(),
) {
  if (
    !(actor.id instanceof Types.ObjectId) ||
    !Types.ObjectId.isValid(requestIdValue) ||
    !Number.isFinite(now.getTime())
  )
    throw orderInvalid('Yêu cầu kho không hợp lệ.');
  const lines = parseLines(raw);
  assertOrderTransactionReady();
  if (inventoryWriteUnavailable(true)) throw orderConflict('INVENTORY_UNAVAILABLE', 'Kho chưa sẵn sàng.');
  const requestId = new Types.ObjectId(requestIdValue);
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify(
        lines.map((line) => ({
          orderItemId: line.orderItemId,
          receivedQty: line.receivedQty.toString(),
          sellableQty: line.sellableQty.toString(),
          unsellableQty: line.unsellableQty.toString(),
          note: line.note,
        })),
      ),
    )
    .digest('hex');
  const replay = async () => {
    const record = await ReturnInventoryHandling.findOne({ requestId }).lean().exec();
    if (!record) return undefined;
    if (record.fingerprint !== fingerprint)
      throw orderConflict(
        'RETURN_HANDLING_ALREADY_RECORDED',
        'Kho đã ghi nhận kết quả khác cho yêu cầu này.',
      );
    return toDto(record, true);
  };
  const prior = await replay();
  if (prior) return prior;
  const handlingId = new Types.ObjectId();
  const receiptId = new Types.ObjectId();
  try {
    await mongoose.connection.transaction(async (session) => {
      const user = await User.findOne({ _id: actor.id, role: actor.role, isActive: true })
        .session(session)
        .lean()
        .exec();
      if (!user || !['ADMIN', 'STAFF'].includes(actor.role))
        throw orderConflict('FORBIDDEN', 'Bạn không có quyền xử lý hàng trả trong kho.');
      const request = await CustomerReturnRequest.findById(requestId).session(session).exec();
      if (
        !request ||
        request.type !== 'RETURN_DELIVERED' ||
        !['REFUND_PENDING', 'COMPLETED'].includes(request.status)
      )
        throw orderNotFound();
      const order = await Order.findById(request.orderId).session(session).exec();
      if (!order || order.status !== 'COMPLETED' || order.demoOnly)
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng không còn đủ điều kiện xử lý kho.');
      if (await ReturnInventoryHandling.exists({ requestId }).session(session))
        throw orderConflict('RETURN_HANDLING_ALREADY_RECORDED', 'Kho đã ghi nhận kết quả cho yêu cầu này.');
      const legacyReceipt = await InventoryReceipt.findOne({ returnRequestId: requestId, status: 'POSTED' })
        .session(session)
        .exec();
      const priorHandling = costStockTransitionStaged()
        ? await ReturnInventoryHandling.find({ orderId: order._id }).session(session).exec()
        : [];
      const earlierRequests = costStockTransitionStaged()
        ? await CustomerReturnRequest.find({ orderId: order._id, type: 'RETURN_DELIVERED' })
            .select('_id')
            .session(session)
            .lean()
            .exec()
        : [];
      const earlierReceipts = earlierRequests.length
        ? await InventoryReceipt.find({
            returnRequestId: { $in: earlierRequests.map((entry) => entry._id) },
            status: 'POSTED',
          })
            .session(session)
            .exec()
        : [];
      if (lines.length !== request.lines.length)
        throw orderInvalid('Cần ghi nhận đầy đủ từng dòng của yêu cầu.');
      const snapshots = [];
      for (const returned of request.lines) {
        const orderItemId = String(returned.orderItemId);
        const submitted = lines.find((line) => line.orderItemId === orderItemId);
        const ordered = order.items.find((item) => String(item._id) === orderItemId);
        if (!submitted || !ordered) throw orderInvalid('Dòng hàng không thuộc đơn hàng.');
        const legacyQty =
          legacyReceipt?.lines
            .filter((line) => String(line.returnOrderItemId) === orderItemId)
            .reduce((sum, line) => sum + line.quantity, 0n) ?? 0n;
        const capacity = returned.approvedQty > legacyQty ? returned.approvedQty - legacyQty : 0n;
        if (
          submitted.receivedQty > capacity ||
          submitted.sellableQty > submitted.receivedQty ||
          submitted.unsellableQty > submitted.receivedQty
        )
          throw orderInvalid('Lượng thực nhận vượt số lượng được duyệt còn lại.');
        snapshots.push({
          ...submitted,
          orderItemId: returned.orderItemId,
          variantId: ordered.variantId,
          skuSnapshot: ordered.sku,
        });
      }
      const returnCosts = new Map<string, Awaited<ReturnType<typeof originalReceivedReturnCost>>>();
      if (costStockTransitionStaged()) {
        for (const line of snapshots) {
          if (line.receivedQty === 0n) continue;
          const orderItemId = String(line.orderItemId);
          const priorHandlingQty = priorHandling
            .flatMap((entry) => entry.lines)
            .filter((entry) => String(entry.orderItemId) === orderItemId)
            .reduce((total, entry) => total + entry.receivedQty, 0n);
          const priorLegacyQty = earlierReceipts
            .flatMap((entry) => entry.lines)
            .filter((entry) => String(entry.returnOrderItemId) === orderItemId)
            .reduce((total, entry) => total + entry.quantity, 0n);
          const allocation = await originalReceivedReturnCost(
            {
              orderId: order._id,
              orderItemId: line.orderItemId,
              priorPhysicalReceivedQty: priorHandlingQty + priorLegacyQty,
              receivedQty: line.receivedQty,
              sellableQty: line.sellableQty,
            },
            session,
          );
          returnCosts.set(orderItemId, allocation);
          await recordReceivedCostEvents(
            {
              order,
              orderItemId: line.orderItemId,
              variantId: line.variantId,
              sourceType: 'RETURN_HANDLING',
              sourceId: handlingId,
              actorId: actor.id,
              at: now,
              receivedQty: line.receivedQty,
              sellableQty: line.sellableQty,
              allocation,
              delivered: true,
            },
            session,
          );
        }
      }
      const sellable = snapshots.filter((line) => line.sellableQty > 0n);
      const [receipt] = sellable.length
        ? await InventoryReceipt.create(
            [
              {
                _id: receiptId,
                returnHandlingId: handlingId,
                receiptCode: `RTH-${requestId}`,
                kind: 'RECEIPT',
                status: 'POSTED',
                receivedAt: now,
                createdBy: actor.id,
                postedBy: actor.id,
                postedAt: now,
                note: `Hàng bán được từ yêu cầu trả ${requestId}`,
                lines: sellable.map((line) => ({
                  variantId: line.variantId,
                  skuSnapshot: line.skuSnapshot,
                  quantity: line.sellableQty,
                  returnOrderItemId: line.orderItemId,
                })),
              },
            ],
            { session },
          )
        : [null];
      const [record] = await ReturnInventoryHandling.create(
        [
          {
            _id: handlingId,
            requestId,
            orderId: order._id,
            receiptId: receipt?._id ?? null,
            fingerprint,
            lines: snapshots,
            actorId: actor.id,
            handledAt: now,
          },
        ],
        { session },
      );
      for (const line of receipt?.lines ?? []) {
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
          const originalCost = returnCosts.get(String(line.returnOrderItemId));
          if (!originalCost)
            throw orderConflict('INVENTORY_CHANGED', 'Thiếu phân bổ giá vốn hàng thực nhận.');
          await recordCostForStockChange(
            {
              variantId: line.variantId,
              sourceKey: `return-handling:${handlingId}:${line.returnOrderItemId}`,
              sourceType: 'RETURN_HANDLING',
              sourceId: handlingId,
              sourceLineId: line._id,
              eventKind: 'RETURN_SELLABLE',
              beforeOnHand: balance.onHand - line.quantity,
              afterOnHand: balance.onHand,
              change: 'ORIGINAL_COST_RETURN',
              incomingCostVnd: originalCost.sellableCostVnd,
              actorId: actor.id,
              effectiveAt: now,
            },
            session,
          );
        }
        await InventoryMovement.create(
          [
            {
              operationKey: `return-handling:${handlingId}:${line.returnOrderItemId}`,
              variantId: line.variantId,
              skuSnapshot: line.skuSnapshot,
              kind: 'RECEIPT',
              deltaOnHand: line.quantity,
              deltaReserved: 0n,
              onHandAfter: balance.onHand,
              reservedAfter: balance.reserved,
              referenceType: 'RECEIPT',
              referenceId: receipt!._id,
              referenceLineId: line._id,
              actorId: actor.id,
              reason: 'RETURN_SELLABLE',
            },
          ],
          { session },
        );
      }
      const fence = await Order.updateOne(
        { _id: order._id, status: 'COMPLETED', version: order.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1)
        throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi. Hãy tải lại.');
      return record;
    });
  } catch (error) {
    const recovered = await replay();
    if (recovered) return recovered;
    throw error;
  }
  return toDto((await ReturnInventoryHandling.findById(handlingId).lean().exec())!, false);
}
