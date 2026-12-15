import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryCostBalance from '../models/InventoryCostBalance.js';
import InventoryCostEvent from '../models/InventoryCostEvent.js';
import CostValuationDeclaration from '../models/CostValuationDeclaration.js';
import User from '../models/User.js';
import {
  inventoryConflict,
  inventoryForbidden,
  inventoryInvalid,
  inventoryUnavailable,
} from './inventory-errors.js';
import { costRuntimeEnabled } from './cost-runtime-gate.js';
import { parseCostVnd } from './cost-calculation.js';
import { isCostSource, type CostSource } from '../models/cost-model-validation.js';

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const OBJECT_ID = /^[a-f\d]{24}$/i;

interface ValuationInput {
  variantId: Types.ObjectId;
  expectedOnHand: bigint;
  expectedReserved: bigint;
  expectedVersion: number;
  totalCostVnd: bigint;
  costSource: CostSource;
  reason: string;
  sourceNote: string;
  idempotencyKey: string;
}

export function parseValuationInput(raw: unknown): ValuationInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw inventoryInvalid('Khai báo giá vốn không hợp lệ.');
  const value = raw as Record<string, unknown>;
  const fields = [
    'variantId',
    'expectedOnHand',
    'expectedReserved',
    'expectedVersion',
    'totalCostVnd',
    'costSource',
    'reason',
    'sourceNote',
    'idempotencyKey',
    'confirmIncludesPricedReceipts',
    'confirmEstimatedCost',
  ];
  const costSource = value.costSource === undefined ? 'GROUNDED' : value.costSource;
  if (
    Object.keys(value).some((key) => !fields.includes(key)) ||
    typeof value.variantId !== 'string' ||
    !OBJECT_ID.test(value.variantId) ||
    typeof value.expectedVersion !== 'number' ||
    !Number.isSafeInteger(value.expectedVersion) ||
    value.expectedVersion < 0 ||
    typeof value.idempotencyKey !== 'string' ||
    !KEY.test(value.idempotencyKey) ||
    typeof value.reason !== 'string' ||
    !value.reason.trim() ||
    value.reason.length > 1000 ||
    typeof value.sourceNote !== 'string' ||
    !value.sourceNote.trim() ||
    value.sourceNote.length > 1000 ||
    !isCostSource(costSource)
  ) {
    throw inventoryInvalid('Cần đủ giá trị, chứng từ và nguồn giá vốn hợp lệ.');
  }
  if (costSource === 'GROUNDED') {
    if (value.confirmIncludesPricedReceipts !== true || value.confirmEstimatedCost === true) {
      throw inventoryInvalid('Giá có căn cứ phải xác nhận đã gồm phiếu nhập có giá.');
    }
  } else if (value.confirmEstimatedCost !== true || value.confirmIncludesPricedReceipts === true) {
    throw inventoryInvalid('Giá ước tính phải được xác nhận riêng, không gắn với phiếu nhập có giá.');
  }
  let expectedOnHand: bigint;
  let expectedReserved: bigint;
  let totalCostVnd: bigint;
  try {
    expectedOnHand = parseCostVnd(value.expectedOnHand);
    expectedReserved = parseCostVnd(value.expectedReserved);
    totalCostVnd = parseCostVnd(value.totalCostVnd);
  } catch {
    throw inventoryInvalid('Số lượng và giá trị phải là số nguyên int64 không âm.');
  }
  if (expectedReserved > expectedOnHand || expectedOnHand === 0n) {
    throw inventoryInvalid('Khai báo chỉ áp dụng cho toàn bộ tồn hiện tại lớn hơn 0 (kể cả hàng giữ).');
  }
  return {
    variantId: new Types.ObjectId(value.variantId),
    expectedOnHand,
    expectedReserved,
    expectedVersion: value.expectedVersion,
    totalCostVnd,
    costSource,
    reason: value.reason.trim(),
    sourceNote: value.sourceNote.trim(),
    idempotencyKey: value.idempotencyKey,
  };
}

export function valuationFingerprint(actorId: string, input: ValuationInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        actorId,
        variantId: String(input.variantId),
        expectedOnHand: String(input.expectedOnHand),
        expectedReserved: String(input.expectedReserved),
        expectedVersion: input.expectedVersion,
        totalCostVnd: String(input.totalCostVnd),
        costSource: input.costSource,
        reason: input.reason,
        sourceNote: input.sourceNote,
      }),
    )
    .digest('hex');
}

function isConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (('code' in error && error.code === 11000) ||
      ('hasErrorLabel' in error &&
        typeof error.hasErrorLabel === 'function' &&
        error.hasErrorLabel('TransientTransactionError')))
  );
}

/**
 * Writes only through the shared COD cost gate. ADMIN may declare a grounded
 * value or an explicitly confirmed ESTIMATED value for existing stock; the
 * runtime never infers or fills a missing cost by itself.
 */
export async function declareCurrentCost(
  adminValue: string,
  raw: unknown,
): Promise<{
  id: string;
  costState: 'KNOWN';
  costSource: CostSource;
  onHandCostVnd: string;
  postedAt: string;
  idempotent: boolean;
}> {
  if (!costRuntimeEnabled()) {
    throw inventoryUnavailable('Ghi giá vốn chưa được mở trên dữ liệu ứng dụng.');
  }
  if (typeof adminValue !== 'string' || !OBJECT_ID.test(adminValue)) throw inventoryForbidden();
  const adminId = new Types.ObjectId(adminValue);
  if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }))) throw inventoryForbidden();
  const input = parseValuationInput(raw);
  const fingerprint = valuationFingerprint(String(adminId), input);
  const replay = async () => {
    const record = await CostValuationDeclaration.findOne({ operationKey: input.idempotencyKey }).exec();
    if (!record) return null;
    if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }))) throw inventoryForbidden();
    if (record.payloadFingerprint !== fingerprint)
      throw inventoryConflict('Mã yêu cầu đã dùng cho nội dung khác.');
    return {
      id: String(record._id),
      costState: 'KNOWN' as const,
      costSource: (record.costSource as CostSource | undefined) ?? 'GROUNDED',
      onHandCostVnd: String(record.declaredTotalCostVnd),
      postedAt: record.postedAt.toISOString(),
      idempotent: true,
    };
  };
  // Replay still requires a current ADMIN, including after a user's role is revoked.
  const existing = await replay();
  if (existing) return existing;

  const declarationId = new Types.ObjectId();
  const eventId = new Types.ObjectId();
  const now = new Date();
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }).session(session)))
        throw inventoryForbidden();
      const stock = await InventoryBalance.findOne({ variantId: input.variantId }).session(session).exec();
      if (
        !stock ||
        stock.openingStatus !== 'OPENING_RECORDED' ||
        stock.onHand !== input.expectedOnHand ||
        stock.reserved !== input.expectedReserved
      ) {
        throw inventoryConflict('Tồn kho hoặc hàng giữ đã thay đổi. Hãy tải lại trước khi khai báo.');
      }
      const cost = await InventoryCostBalance.findOne({ variantId: input.variantId }).session(session).exec();
      if (
        cost &&
        (cost.costState !== 'INCOMPLETE' ||
          cost.version !== input.expectedVersion ||
          cost.onHandQuantitySnapshot !== stock.onHand)
      ) {
        throw inventoryConflict('Giá vốn đã được khai báo hoặc trạng thái giá vốn đã thay đổi.');
      }
      if (!cost && input.expectedVersion !== 0) throw inventoryConflict('Phiên bản giá vốn đã thay đổi.');
      // Write the stock document as a transaction fence without changing quantity or reservation.
      const fenced = await InventoryBalance.updateOne(
        { _id: stock._id, openingStatus: 'OPENING_RECORDED', onHand: stock.onHand, reserved: stock.reserved },
        { $inc: { __v: 1 } },
        { session },
      ).exec();
      if (fenced.modifiedCount !== 1) throw inventoryConflict('Tồn kho đã thay đổi.');
      if (cost) {
        const updated = await InventoryCostBalance.updateOne(
          {
            _id: cost._id,
            version: cost.version,
            costState: 'INCOMPLETE',
            onHandQuantitySnapshot: stock.onHand,
          },
          {
            $set: {
              costState: 'KNOWN',
              onHandCostVnd: input.totalCostVnd,
              costSource: input.costSource,
               lastEventId: eventId,
             },
             $inc: { version: 1 },
           },
          // This first valuation supplies the source for a previously unvalued balance.
          { session, overwriteImmutable: true },
        ).exec();
        if (updated.modifiedCount !== 1) throw inventoryConflict('Giá vốn đã thay đổi.');
      } else {
        await InventoryCostBalance.create(
          [
            {
              variantId: input.variantId,
              onHandQuantitySnapshot: stock.onHand,
              costState: 'KNOWN',
              onHandCostVnd: input.totalCostVnd,
              costSource: input.costSource,
              version: 1,
              lastEventId: eventId,
            },
          ],
          { session },
        );
      }
      await CostValuationDeclaration.create(
        [
          {
            _id: declarationId,
            variantId: input.variantId,
            onHandSnapshot: stock.onHand,
            reservedSnapshot: stock.reserved,
            declaredTotalCostVnd: input.totalCostVnd,
            costSource: input.costSource,
            includesPricedReceipts: input.costSource === 'GROUNDED',
            reason: input.reason,
            sourceNote: input.sourceNote,
            actorId: adminId,
            postedAt: now,
            operationKey: input.idempotencyKey,
            payloadFingerprint: fingerprint,
          },
        ],
        { session },
      );
      await InventoryCostEvent.create(
        [
          {
            _id: eventId,
            sourceKey: `valuation:${declarationId}`,
            sourceType: 'VALUATION',
            sourceId: declarationId,
            eventKind: 'VALUATION',
            variantId: input.variantId,
            // The previous stock valuation is unknown, so a numerical delta would be misleading.
            deltaQuantity: 0n,
            deltaCostVnd: null,
            onHandAfter: stock.onHand,
            costState: 'KNOWN',
            costAfter: input.totalCostVnd,
            costSource: input.costSource,
            effectiveAt: now,
            actorId: adminId,
            reason: input.reason,
          },
        ],
        { session },
      );
    });
  } catch (error) {
    const recovered = await replay();
    if (recovered) return recovered;
    if (isConflict(error)) throw inventoryConflict('Tồn kho hoặc giá vốn đã thay đổi.');
    throw error;
  }
  if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true }))) throw inventoryForbidden();
  return {
    id: String(declarationId),
    costState: 'KNOWN',
    costSource: input.costSource,
    onHandCostVnd: input.totalCostVnd.toString(),
    postedAt: now.toISOString(),
    idempotent: false,
  };
}
