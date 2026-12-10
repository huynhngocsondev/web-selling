import { Types, type ClientSession } from 'mongoose';
import BusinessEvent from '../models/BusinessEvent.js';
import Order from '../models/Order.js';
import { type allocateReceivedOriginalCost } from './return-original-cost.js';
import { normalizeReportScope } from '../reports/report-scope.js';

type Allocation = ReturnType<typeof allocateReceivedOriginalCost>;

/** The financial reclassification is attached to physical receipt, not a refund transfer. */
export async function recordReceivedCostEvents(
  input: {
    order: InstanceType<typeof Order>;
    orderItemId: Types.ObjectId;
    variantId: Types.ObjectId;
    sourceType: string;
    sourceId: Types.ObjectId;
    actorId: Types.ObjectId;
    at: Date;
    receivedQty: bigint;
    sellableQty: bigint;
    allocation: Allocation;
    delivered: boolean;
  },
  session: ClientSession,
): Promise<void> {
  const damagedQty = input.receivedQty - input.sellableQty;
  const sale = input.delivered
    ? await BusinessEvent.findOne({ orderId: input.order._id, orderItemId: input.orderItemId, kind: 'SALE' })
        .session(session)
        .exec()
    : null;
  const base = {
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    sourceLineId: input.orderItemId,
    orderId: input.order._id,
    orderItemId: input.orderItemId,
    variantId: input.variantId,
    productIdSnapshot: sale?.productIdSnapshot ?? null,
    categoryIdSnapshot: sale?.categoryIdSnapshot ?? null,
    skuSnapshot: sale?.skuSnapshot ?? null,
    productNameSnapshot: sale?.productNameSnapshot ?? null,
    productCodeSnapshot: sale?.productCodeSnapshot ?? null,
    categoryNameSnapshot: sale?.categoryNameSnapshot ?? null,
    scope: normalizeReportScope(sale?.scope ?? 'UNCLASSIFIED'),
    effectiveAt: input.at,
    actorId: input.actorId,
    costState: input.allocation.receivedCostVnd === null ? 'INCOMPLETE' : 'KNOWN',
    costSource: (sale?.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
  } as const;
  const entries: Record<string, unknown>[] = [];
  // A legacy COMPLETED order may have no SALE ledger at cutover. Never manufacture
  // an unpaired COGS reversal or retroactively recognize historical revenue.
  if (input.delivered && sale) {
    entries.push({
      ...base,
      sourceKey: `cost-reversal:${input.sourceType}:${input.sourceId}:${input.orderItemId}`,
      kind: 'COGS_REVERSAL',
      quantity: input.receivedQty,
      amountVnd: input.allocation.receivedCostVnd,
    });
  }
  if (damagedQty > 0n) {
    entries.push({
      ...base,
      sourceKey: `damage-loss:${input.sourceType}:${input.sourceId}:${input.orderItemId}`,
      kind: input.delivered ? 'DAMAGE_LOSS' : 'DELIVERY_LOSS',
      quantity: damagedQty,
      amountVnd: input.allocation.damagedCostVnd,
    });
  }
  if (entries.length) await BusinessEvent.create(entries, { session, ordered: true });
}
