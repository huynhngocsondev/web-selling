import { Types, type ClientSession } from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryCostBalance from '../models/InventoryCostBalance.js';
import InventoryCostEvent from '../models/InventoryCostEvent.js';
import { MAX_INT64, type CostSource } from '../models/cost-model-validation.js';
import {
  applyPricedReceipt,
  applyReturnedGoods,
  issueFromCostBalance,
  type CostBalance,
} from './cost-calculation.js';
import { costRuntimeEnabled } from './cost-runtime-gate.js';
import { inventoryConflict, inventoryInvalid, inventoryUnavailable } from './inventory-errors.js';

type Change = 'ISSUE' | 'PRICED_RECEIPT' | 'UNKNOWN_RECEIPT' | 'ORIGINAL_COST_RETURN';

/**
 * Shared runtime gate. Guarded _test uses its own flag; development requires a
 * separate explicit flag on loopback furniture_dev. Never fake NODE_ENV=test.
 */
export function costStockTransitionStaged(): boolean {
  return costRuntimeEnabled();
}

export interface StockCostChange {
  variantId: Types.ObjectId;
  sourceKey: string;
  sourceType: string;
  sourceId: Types.ObjectId;
  sourceLineId: Types.ObjectId;
  eventKind: string;
  /** Identity of the original voucher/line when this is a reversal or count correction. */
  reversesSourceType?: string | null;
  reversesSourceId?: Types.ObjectId | null;
  reversesSourceLineId?: Types.ObjectId | null;
  beforeOnHand: bigint;
  afterOnHand: bigint;
  change: Change;
  /** Total cost of the incoming quantity, not a retail price or a guessed zero. */
  incomingCostVnd?: bigint | null;
  actorId?: Types.ObjectId | null;
  reason?: string;
  effectiveAt?: Date;
}

/**
 * Staged primitive: callers must update InventoryBalance in the SAME transaction
 * before calling. Not a standalone stock write. Never infer cost from a sale price.
 * Restricted to the explicit COD cost runtime: guarded _test or enabled local development.
 */
export async function recordCostForStockChange(
  input: StockCostChange,
  session: ClientSession,
): Promise<{
  costState: CostBalance['costState'];
  onHandCostVnd: bigint | null;
  issuedCostVnd: bigint | null;
  costSource: CostSource;
}> {
  if (!costRuntimeEnabled()) {
    throw inventoryUnavailable('Cost transaction chưa được mở trên dữ liệu ứng dụng.');
  }
  const { beforeOnHand, afterOnHand } = input;
  if (
    !session?.inTransaction() ||
    !(input.variantId instanceof Types.ObjectId) ||
    !(input.sourceId instanceof Types.ObjectId) ||
    !(input.sourceLineId instanceof Types.ObjectId) ||
    typeof input.sourceKey !== 'string' ||
    input.sourceKey.length < 8 ||
    input.sourceKey.length > 200 ||
    !input.sourceType ||
    !input.eventKind ||
    beforeOnHand < 0n ||
    beforeOnHand > MAX_INT64 ||
    afterOnHand < 0n ||
    afterOnHand > MAX_INT64
  )
    throw inventoryInvalid('Cost transition không hợp lệ.');
  const quantity = input.change === 'ISSUE' ? beforeOnHand - afterOnHand : afterOnHand - beforeOnHand;
  if (
    quantity <= 0n ||
    quantity > MAX_INT64 ||
    (input.change === 'PRICED_RECEIPT'
      ? typeof input.incomingCostVnd !== 'bigint' ||
        input.incomingCostVnd < 0n ||
        input.incomingCostVnd > MAX_INT64
      : input.change === 'ORIGINAL_COST_RETURN'
        ? input.incomingCostVnd !== null &&
          (typeof input.incomingCostVnd !== 'bigint' ||
            input.incomingCostVnd < 0n ||
            input.incomingCostVnd > MAX_INT64)
        : input.incomingCostVnd !== undefined)
  ) {
    throw inventoryInvalid('Số lượng hoặc nguồn giá của biến động không hợp lệ.');
  }

  const stockAfter = await InventoryBalance.findOne({ variantId: input.variantId }).session(session).exec();
  if (!stockAfter || stockAfter.onHand !== afterOnHand)
    throw inventoryConflict('Stock và cost không cùng snapshot.');
  const stored = await InventoryCostBalance.findOne({ variantId: input.variantId }).session(session).exec();
  if (stored && stored.onHandQuantitySnapshot !== beforeOnHand)
    throw inventoryConflict('Stock đã thay đổi ngoài cost ledger.');
  const previous: CostBalance = stored
    ? stored.costState === 'KNOWN'
      ? {
          onHand: beforeOnHand,
          costState: 'KNOWN',
          onHandCostVnd: stored.onHandCostVnd as bigint,
          costSource: (stored.costSource as CostSource | undefined) ?? 'GROUNDED',
        }
      : { onHand: beforeOnHand, costState: 'INCOMPLETE', onHandCostVnd: null }
    : beforeOnHand === 0n
      ? { onHand: 0n, costState: 'KNOWN', onHandCostVnd: 0n, costSource: 'GROUNDED' }
      : { onHand: beforeOnHand, costState: 'INCOMPLETE', onHandCostVnd: null };
  let issuedCostVnd: bigint | null = null;
  let next: CostBalance;
  if (input.change === 'ISSUE') {
    const issued = issueFromCostBalance(previous, quantity);
    next = issued.next;
    issuedCostVnd = issued.issuedCostVnd;
  } else if (input.change === 'PRICED_RECEIPT') {
    // IncomingCostVnd is the whole line cost. Do not round to a unit cost.
    next = applyPricedReceipt(previous, quantity, input.incomingCostVnd!);
    if (next.costState === 'KNOWN' && (next.onHandCostVnd < 0n || next.onHandCostVnd > MAX_INT64)) {
      throw inventoryInvalid('Giá trị tồn sau nhập vượt int64.');
    }
  } else if (input.change === 'ORIGINAL_COST_RETURN') {
    next = applyReturnedGoods(previous, quantity, input.incomingCostVnd ?? null);
  } else {
    next = applyReturnedGoods(previous, quantity, null);
  }
  if (next.onHand !== afterOnHand) throw inventoryConflict('Giá vốn không khớp lượng tồn sau ghi.');
  const costSource: CostSource = next.costState === 'KNOWN' ? (next.costSource ?? 'GROUNDED') : 'GROUNDED';
  const eventId = new Types.ObjectId();
  const previousValue = previous.costState === 'KNOWN' ? previous.onHandCostVnd : null;
  const nextValue = next.costState === 'KNOWN' ? next.onHandCostVnd : null;
  const deltaCostVnd = previousValue === null || nextValue === null ? null : nextValue - previousValue;
  if (stored) {
    const update = await InventoryCostBalance.updateOne(
      { _id: stored._id, version: stored.version, onHandQuantitySnapshot: beforeOnHand },
      {
        $set: {
          onHandQuantitySnapshot: afterOnHand,
          costState: next.costState,
          onHandCostVnd: nextValue,
          costSource,
          lastEventId: eventId,
        },
        $inc: { version: 1 },
      },
      { session },
    ).exec();
    if (update.modifiedCount !== 1) throw inventoryConflict('Cost balance đã thay đổi.');
  } else {
    await InventoryCostBalance.create(
      [
        {
          variantId: input.variantId,
          onHandQuantitySnapshot: afterOnHand,
          costState: next.costState,
          onHandCostVnd: nextValue,
          costSource,
          version: 1,
          lastEventId: eventId,
        },
      ],
      { session },
    );
  }
  await InventoryCostEvent.create(
    [
      {
        _id: eventId,
        sourceKey: input.sourceKey,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        sourceLineId: input.sourceLineId,
        eventKind: input.eventKind,
        reversesSourceType: input.reversesSourceType ?? null,
        reversesSourceId: input.reversesSourceId ?? null,
        reversesSourceLineId: input.reversesSourceLineId ?? null,
        variantId: input.variantId,
        deltaQuantity: afterOnHand - beforeOnHand,
        deltaCostVnd,
        onHandAfter: afterOnHand,
        costState: next.costState,
        costAfter: nextValue,
        costSource,
        ...(input.actorId ? { actorId: input.actorId } : {}),
        reason: input.reason ?? '',
        effectiveAt: input.effectiveAt ?? new Date(),
      },
    ],
    { session },
  );
  return { costState: next.costState, onHandCostVnd: nextValue, issuedCostVnd, costSource };
}
