import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import BusinessEvent from '../models/BusinessEvent.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import RefundCase from '../models/RefundCase.js';
import SalesDeductionDecision from '../models/SalesDeductionDecision.js';
import User from '../models/User.js';
import { costStockTransitionStaged } from '../inventory/cost-stock-transition.js';
import {
  inventoryConflict,
  inventoryForbidden,
  inventoryInvalid,
  inventoryNotFound,
  inventoryUnavailable,
} from '../inventory/inventory-errors.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const AMOUNT = /^(0|[1-9]\d{0,18})$/;
const MAX_INT64 = 9_223_372_036_854_775_807n;

/**
 * An evidenced, line-attributed decision without goods return. No refund transfer
 * is inferred or posted here. Late/surplus RefundCases cannot be sale deductions.
 */
export async function decideSaleDeduction(actorValue: string, raw: unknown, now = new Date()) {
  if (!costStockTransitionStaged()) throw inventoryUnavailable('Quyết định giảm trừ chưa được mở.');
  if (
    !Types.ObjectId.isValid(actorValue) ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    !Number.isFinite(now.getTime())
  )
    throw inventoryInvalid('Quyết định không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) =>
        ![
          'orderId',
          'orderItemId',
          'expectedVersion',
          'classification',
          'amountVnd',
          'reason',
          'evidenceReference',
          'idempotencyKey',
        ].includes(key),
    ) ||
    typeof input.orderId !== 'string' ||
    !Types.ObjectId.isValid(input.orderId) ||
    typeof input.orderItemId !== 'string' ||
    !Types.ObjectId.isValid(input.orderItemId) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    Number(input.expectedVersion) < 0 ||
    (input.classification !== 'SALES_DEDUCTION' && input.classification !== 'NOT_DEDUCTION') ||
    typeof input.amountVnd !== 'string' ||
    !AMOUNT.test(input.amountVnd) ||
    BigInt(input.amountVnd) > MAX_INT64 ||
    typeof input.reason !== 'string' ||
    !input.reason.trim() ||
    input.reason.length > 1000 ||
    typeof input.evidenceReference !== 'string' ||
    !input.evidenceReference.trim() ||
    input.evidenceReference.length > 1000 ||
    typeof input.idempotencyKey !== 'string' ||
    !KEY.test(input.idempotencyKey)
  ) {
    throw inventoryInvalid('Cần dòng đơn, phân loại, số tiền, lý do và căn cứ hợp lệ.');
  }
  const amount = BigInt(input.amountVnd);
  if (
    (input.classification === 'NOT_DEDUCTION' && amount !== 0n) ||
    (input.classification === 'SALES_DEDUCTION' && amount === 0n)
  ) {
    throw inventoryInvalid('Không giảm trừ phải bằng 0; giảm trừ phải có số tiền dương.');
  }
  const actorId = new Types.ObjectId(actorValue);
  const orderId = new Types.ObjectId(input.orderId);
  const orderItemId = new Types.ObjectId(input.orderItemId);
  const expectedVersion = Number(input.expectedVersion);
  const key = input.idempotencyKey as string;
  const reason = input.reason.trim();
  const evidenceReference = input.evidenceReference.trim();
  const classification = input.classification as 'SALES_DEDUCTION' | 'NOT_DEDUCTION';
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        actorId: String(actorId),
        orderId: String(orderId),
        orderItemId: String(orderItemId),
        expectedVersion,
        classification,
        amountVnd: amount.toString(),
        reason,
        evidenceReference,
      }),
    )
    .digest('hex');
  if (!(await User.exists({ _id: actorId, role: 'ADMIN', isActive: true }))) throw inventoryForbidden();
  const replay = async () => {
    const decision = await SalesDeductionDecision.findOne({ orderId, orderItemId }).exec();
    const prior = decision?.operations.find((entry) => entry.key === key);
    if (!prior) return null;
    if (prior.fingerprint !== fingerprint)
      throw inventoryConflict('Mã quyết định đã dùng cho nội dung khác.');
    return {
      id: String(decision!._id),
      version: prior.version,
      eventId: prior.eventId ? String(prior.eventId) : null,
      idempotent: true,
    };
  };
  const existing = await replay();
  if (existing) return existing;
  assertOrderTransactionReady();
  // Both unique source identities must be indexed before the first write.
  // This is called only behind the guarded _test switch above.
  await Promise.all([BusinessEvent.init(), SalesDeductionDecision.init()]);
  const decisionId = new Types.ObjectId();
  let result: { id: string; version: number; eventId: string | null; idempotent: boolean } | null = null;
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: actorId, role: 'ADMIN', isActive: true }).session(session)))
        throw inventoryForbidden();
      const order = await Order.findOne({ _id: orderId, status: 'COMPLETED' }).session(session).exec();
      if (!order || !order.items.some((line) => String(line._id) === String(orderItemId)))
        throw inventoryNotFound('Không tìm thấy dòng bán đã giao.');
      // A MongoDB session cannot run concurrent operations inside one transaction.
      const sale = await BusinessEvent.findOne({ orderId, orderItemId, kind: 'SALE' })
        .session(session)
        .exec();
      const payment = await Payment.findOne({ orderId, status: 'PAID' }).session(session).exec();
      const refundCase = await RefundCase.exists({ orderId }).session(session);
      const decision = await SalesDeductionDecision.findOne({ orderId, orderItemId }).session(session).exec();
      const deductions = await BusinessEvent.find({
        orderId,
        orderItemId,
        kind: { $in: ['SALES_DEDUCTION', 'DEDUCTION_COMPENSATION'] },
      })
        .session(session)
        .exec();
      if (
        !sale ||
        typeof sale.amountVnd !== 'bigint' ||
        !payment ||
        payment.verifiedReceivedAmountVnd < order.totalVnd ||
        refundCase ||
        payment.demoOnly !== order.demoOnly
      ) {
        throw inventoryConflict('Thiếu SALE/thu tiền hợp lệ hoặc có khoản hoàn ngoại lệ cần đối soát riêng.');
      }
      const previous = decision?.operations.find((entry) => entry.key === key);
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          throw inventoryConflict('Mã quyết định đã dùng cho nội dung khác.');
        result = {
          id: String(decision!._id),
          version: previous.version,
          eventId: previous.eventId ? String(previous.eventId) : null,
          idempotent: true,
        };
        return;
      }
      if ((decision?.version ?? 0) !== expectedVersion)
        throw inventoryConflict('Quyết định đã thay đổi. Hãy tải lại.');
      const other =
        deductions.reduce((sum, event) => sum + (event.amountVnd ?? 0n), 0n) -
        (decision?.currentAmountVnd ?? 0n);
      if (other < 0n || amount + other > sale.amountVnd || amount > payment.verifiedReceivedAmountVnd) {
        throw inventoryConflict('Giảm trừ vượt giá trị dòng đã bán hoặc tiền đã thu.');
      }
      const fence = await Order.updateOne(
        { _id: orderId, status: 'COMPLETED', version: order.version },
        { $inc: { version: 1 } },
        { session },
      ).exec();
      if (fence.modifiedCount !== 1) throw inventoryConflict('Đơn đã thay đổi. Hãy tải lại.');
      const id = decision?._id ?? decisionId;
      const delta = amount - (decision?.currentAmountVnd ?? 0n);
      let eventId: Types.ObjectId | null = null;
      if (delta !== 0n) {
        eventId = new Types.ObjectId();
        const correction = !!decision?.lastEventId;
        await BusinessEvent.create(
          [
            {
              _id: eventId,
              sourceKey: `sale-deduction:decision:${id}:${expectedVersion + 1}`,
              sourceType: 'NO_GOODS_RETURN_DECISION',
              sourceId: id,
              sourceLineId: orderItemId,
              kind: correction ? 'DEDUCTION_COMPENSATION' : 'SALES_DEDUCTION',
              orderId,
              orderItemId,
              variantId: sale.variantId,
              productIdSnapshot: sale.productIdSnapshot,
              categoryIdSnapshot: sale.categoryIdSnapshot,
              skuSnapshot: sale.skuSnapshot,
              productNameSnapshot: sale.productNameSnapshot,
              productCodeSnapshot: sale.productCodeSnapshot,
              categoryNameSnapshot: sale.categoryNameSnapshot,
              quantity: 0n,
              amountVnd: correction ? delta : amount,
              costState: sale.costState,
              costSource: (sale.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
              scope: sale.scope,
              effectiveAt: now,
              actorId,
              decisionId: id,
              decisionVersion: expectedVersion + 1,
              ...(correction ? { compensatesEventId: decision!.lastEventId } : {}),
            },
          ],
          { session },
        );
      }
      const operation = { key, fingerprint, version: expectedVersion + 1, eventId };
      if (decision) {
        const updated = await SalesDeductionDecision.updateOne(
          { _id: id, version: expectedVersion },
          {
            $set: {
              currentAmountVnd: amount,
              classification,
              reason,
              evidenceReference,
              decidedBy: actorId,
              decidedAt: now,
              ...(eventId ? { lastEventId: eventId } : {}),
            },
            $push: { operations: operation },
            $inc: { version: 1 },
          },
          { session },
        ).exec();
        if (updated.modifiedCount !== 1) throw inventoryConflict('Quyết định đã thay đổi.');
      } else {
        await SalesDeductionDecision.create(
          [
            {
              _id: id,
              orderId,
              orderItemId,
              currentAmountVnd: amount,
              classification,
              version: 1,
              reason,
              evidenceReference,
              decidedBy: actorId,
              decidedAt: now,
              lastEventId: eventId,
              operations: [operation],
            },
          ],
          { session },
        );
      }
      result = {
        id: String(id),
        version: expectedVersion + 1,
        eventId: eventId ? String(eventId) : null,
        idempotent: false,
      };
    });
  } catch (error) {
    const recovered = (await User.exists({ _id: actorId, role: 'ADMIN', isActive: true }))
      ? await replay()
      : null;
    if (recovered) return recovered;
    throw error;
  }
  if (!result) throw inventoryConflict('Quyết định chưa được lưu.');
  return result;
}

export async function readSaleDeductionDecisions(orderValue: unknown) {
  if (!costStockTransitionStaged()) throw inventoryUnavailable('Quyết định giảm trừ chưa được mở.');
  if (typeof orderValue !== 'string' || !Types.ObjectId.isValid(orderValue))
    throw inventoryInvalid('Mã đơn không hợp lệ.');
  const order = await Order.findById(orderValue).select('_id status items totalVnd demoOnly').exec();
  if (!order) throw inventoryNotFound('Không tìm thấy đơn.');
  const [sales, decisions, deductions, caseExists, payment] = await Promise.all([
    BusinessEvent.find({ orderId: order._id, kind: 'SALE' }).exec(),
    SalesDeductionDecision.find({ orderId: order._id }).exec(),
    BusinessEvent.find({
      orderId: order._id,
      kind: { $in: ['SALES_DEDUCTION', 'DEDUCTION_COMPENSATION'] },
    }).exec(),
    RefundCase.exists({ orderId: order._id }),
    Payment.findOne({ orderId: order._id, status: 'PAID' })
      .select('verifiedReceivedAmountVnd demoOnly')
      .exec(),
  ]);
  return {
    orderId: orderValue,
    eligible:
      order.status === 'COMPLETED' &&
      !caseExists &&
      !!payment &&
      payment.demoOnly === order.demoOnly &&
      payment.verifiedReceivedAmountVnd >= order.totalVnd,
    items: sales
      .filter((sale) => sale.orderItemId && typeof sale.amountVnd === 'bigint')
      .map((sale) => {
        const id = String(sale.orderItemId);
        const decision = decisions.find((entry) => String(entry.orderItemId) === id);
        const used = deductions
          .filter((entry) => String(entry.orderItemId) === id)
          .reduce((sum, entry) => sum + (entry.amountVnd ?? 0n), 0n);
        const other = used - (decision?.currentAmountVnd ?? 0n);
        return {
          orderItemId: id,
          sku: sale.skuSnapshot ?? null,
          saleAmountVnd: String(sale.amountVnd),
          otherDeductionsVnd: other.toString(),
          decision: decision
            ? {
                id: String(decision._id),
                version: decision.version,
                classification: decision.classification,
                amountVnd: String(decision.currentAmountVnd),
                reason: decision.reason,
                evidenceReference: decision.evidenceReference,
                decidedAt: decision.decidedAt.toISOString(),
              }
            : null,
        };
      }),
  };
}
