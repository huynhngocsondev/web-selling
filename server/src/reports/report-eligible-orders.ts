import Order from '../models/Order.js';

/** A historical scope label is not evidence of a sale. Only non-simulated orders
 * contribute order-linked ledger/payment events to the business report. */
export async function eligibleReportOrderIds(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const orders = await Order.find({
    _id: { $in: ids },
    demoOnly: { $ne: true },
    simulationProviderId: { $ne: 'LOCAL_SIMULATOR' },
  })
    .select('_id')
    .lean()
    .exec();
  return new Set(orders.map((order) => String(order._id)));
}

export function isReportOrderEligible(
  orderId: string | null,
  eligibleIds: Set<string>,
  kind: string,
): boolean {
  if (orderId) return eligibleIds.has(orderId);
  // Losses can originate from stock operations without an order. A detached
  // SALE/COGS/deduction cannot be attributed to a non-simulated order.
  return kind === 'DAMAGE_LOSS' || kind === 'DELIVERY_LOSS' || kind === 'LOSS_COMPENSATION';
}
