const RETURN_WINDOW_MS = 168 * 60 * 60 * 1_000;

/** Evaluate the submission time only; later workflow steps do not recheck this window. */
export function isWithinReturnWindow(deliveredAt: Date, submittedAt: Date): boolean {
  const delivered = deliveredAt.getTime();
  const submitted = submittedAt.getTime();
  return (
    Number.isFinite(delivered) &&
    Number.isFinite(submitted) &&
    submitted >= delivered &&
    submitted <= delivered + RETURN_WINDOW_MS
  );
}

export interface ReturnQuantityLine {
  orderItemId: string;
  deliveredQty: bigint;
  acceptedQty: bigint;
  activeQty: bigint;
  requestedQty: bigint;
}

export type ReturnEligibilityReason =
  | 'ELIGIBLE'
  | 'ORDER_NOT_COMPLETED'
  | 'DELIVERY_TIME_MISSING'
  | 'OUTSIDE_WINDOW'
  | 'PAYMENT_NOT_PAID'
  | 'ACTIVE_REQUEST'
  | 'QUANTITY_EXHAUSTED';

export interface ReturnEligibilityInput {
  orderStatus: string;
  deliveredAt: Date | null;
  now: Date;
  paymentPaid: boolean;
  activeRequest: boolean;
  lines: readonly ReturnQuantityLine[];
}

/** Backend read model used by CUSTOMER to show only quantities that can still be requested. */
export function getReturnEligibility(input: ReturnEligibilityInput): {
  eligible: boolean;
  reason: ReturnEligibilityReason;
  lines: Array<{
    orderItemId: string;
    deliveredQty: string;
    acceptedQty: string;
    activeQty: string;
    availableQty: string;
  }>;
} {
  let reason: ReturnEligibilityReason = 'ELIGIBLE';
  if (input.orderStatus !== 'COMPLETED') reason = 'ORDER_NOT_COMPLETED';
  else if (!input.deliveredAt) reason = 'DELIVERY_TIME_MISSING';
  else if (!isWithinReturnWindow(input.deliveredAt, input.now)) reason = 'OUTSIDE_WINDOW';
  else if (!input.paymentPaid) reason = 'PAYMENT_NOT_PAID';
  else if (input.activeRequest) reason = 'ACTIVE_REQUEST';
  const lines = input.lines.map((line) => {
    const deliveredQty = BigInt(String(line.deliveredQty));
    const acceptedQty = BigInt(String(line.acceptedQty));
    const activeQty = BigInt(String(line.activeQty));
    const available = deliveredQty - acceptedQty - activeQty;
    return {
      orderItemId: line.orderItemId,
      deliveredQty: deliveredQty.toString(),
      acceptedQty: acceptedQty.toString(),
      activeQty: activeQty.toString(),
      availableQty: (available > 0n ? available : 0n).toString(),
    };
  });
  if (reason === 'ELIGIBLE' && lines.every((line) => line.availableQty === '0'))
    reason = 'QUANTITY_EXHAUSTED';
  return { eligible: reason === 'ELIGIBLE', reason, lines };
}

/** Quantities are counted in the order's original sale units, not components. */
export function validateReturnQuantities(lines: readonly ReturnQuantityLine[]): void {
  if (!lines.length) throw new Error('Chọn ít nhất một dòng hàng để trả.');
  const seen = new Set<string>();
  for (const line of lines) {
    if (!/^[a-f0-9]{24}$/i.test(line.orderItemId) || seen.has(line.orderItemId.toLowerCase())) {
      throw new Error('Dòng hàng không hợp lệ hoặc bị lặp.');
    }
    seen.add(line.orderItemId.toLowerCase());
    if (
      typeof line.deliveredQty !== 'bigint' ||
      typeof line.acceptedQty !== 'bigint' ||
      typeof line.activeQty !== 'bigint' ||
      typeof line.requestedQty !== 'bigint' ||
      line.deliveredQty <= 0n ||
      line.acceptedQty < 0n ||
      line.activeQty < 0n ||
      line.requestedQty <= 0n ||
      line.acceptedQty + line.activeQty + line.requestedQty > line.deliveredQty
    ) {
      throw new Error('Số lượng trả vượt số lượng còn đủ điều kiện.');
    }
  }
}
