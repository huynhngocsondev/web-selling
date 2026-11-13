const RETURN_WINDOW_MS = 168 * 60 * 60 * 1_000;

/** Evaluate the submission time only; later workflow steps do not recheck this window. */
export function isWithinReturnWindow(deliveredAt: Date, submittedAt: Date): boolean {
  const delivered = deliveredAt.getTime();
  const submitted = submittedAt.getTime();
  return Number.isFinite(delivered) && Number.isFinite(submitted) &&
    submitted >= delivered && submitted <= delivered + RETURN_WINDOW_MS;
}

export interface ReturnQuantityLine {
  orderItemId: string;
  deliveredQty: bigint;
  acceptedQty: bigint;
  activeQty: bigint;
  requestedQty: bigint;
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
    if (typeof line.deliveredQty !== 'bigint' || typeof line.acceptedQty !== 'bigint' ||
        typeof line.activeQty !== 'bigint' || typeof line.requestedQty !== 'bigint' ||
        line.deliveredQty <= 0n || line.acceptedQty < 0n || line.activeQty < 0n || line.requestedQty <= 0n ||
        line.acceptedQty + line.activeQty + line.requestedQty > line.deliveredQty) {
      throw new Error('Số lượng trả vượt số lượng còn đủ điều kiện.');
    }
  }
}
