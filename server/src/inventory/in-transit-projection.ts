import { allocateIssuedCost } from './cost-calculation.js';
import { MAX_INT64 } from '../models/cost-model-validation.js';

export interface InTransitLine {
  issuedQty: bigint;
  issuedCostVnd: bigint | null;
  orderStatus: 'SHIPPING' | 'CANCELLED' | 'COMPLETED';
  receivedQty: bigint;
  confirmedLostQty: bigint;
  ordinaryReceivedQty?: bigint;
  originalLostQty?: bigint;
  /** Explicit delivered quantity from an ADMIN VNPAY minute; defaults to the whole issue on COMPLETED. */
  deliveredQty?: bigint;
}

/** Physical receipts (good AND damaged) leave transit; only unreceived losses add lostQty. */
export function projectIssuedTransit(line: InTransitLine) {
  const { issuedQty, issuedCostVnd, receivedQty, confirmedLostQty } = line;
  const ordinaryReceivedQty = line.ordinaryReceivedQty ?? receivedQty;
  const originalLostQty = line.originalLostQty ?? confirmedLostQty;
  if (
    issuedQty <= 0n ||
    issuedQty > MAX_INT64 ||
    receivedQty < 0n ||
    confirmedLostQty < 0n ||
    receivedQty + confirmedLostQty > issuedQty ||
    ordinaryReceivedQty < 0n ||
    ordinaryReceivedQty > receivedQty ||
    originalLostQty < confirmedLostQty ||
    ordinaryReceivedQty + originalLostQty > issuedQty ||
    receivedQty - ordinaryReceivedQty !== originalLostQty - confirmedLostQty ||
    (issuedCostVnd !== null && (issuedCostVnd < 0n || issuedCostVnd > MAX_INT64))
  ) {
    throw new RangeError('Issue, physical receipt and unreceived loss do not reconcile.');
  }
  const deliveredQty = line.deliveredQty ?? (line.orderStatus === 'COMPLETED' ? issuedQty : 0n);
  if (
    deliveredQty < 0n ||
    deliveredQty > issuedQty ||
    deliveredQty + receivedQty + confirmedLostQty > issuedQty
  ) {
    throw new RangeError('Delivered, returned and lost quantities exceed the original issue.');
  }
  const unresolvedQty = issuedQty - deliveredQty - receivedQty - confirmedLostQty;
  const unresolvedCostVnd =
    unresolvedQty === 0n
      ? 0n
      : issuedCostVnd === null
        ? null
        : allocateIssuedCost(issuedCostVnd, issuedQty, issuedQty - originalLostQty) -
          allocateIssuedCost(issuedCostVnd, issuedQty, ordinaryReceivedQty);
  return {
    issuedQty: issuedQty.toString(),
    deliveredQty: deliveredQty.toString(),
    returnedQty: receivedQty.toString(),
    lostQty: confirmedLostQty.toString(),
    unresolvedQty: unresolvedQty.toString(),
    costState: unresolvedCostVnd === null ? ('INCOMPLETE' as const) : ('KNOWN' as const),
    unresolvedCostVnd: unresolvedCostVnd === null ? null : unresolvedCostVnd.toString(),
  };
}
