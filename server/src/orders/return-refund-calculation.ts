const MAX_INT64 = 9_223_372_036_854_775_807n;

export interface ReturnRefundCalculationInput {
  lines: ReadonlyArray<{
    orderItemId: string;
    deliveredQty: bigint;
    unitPaidVnd: bigint;
    previouslyAcceptedQty: bigint;
    acceptedNowQty: bigint;
  }>;
  shippingPaidVnd: bigint;
  shippingAllocatedVnd: bigint;
  previouslyAllocatedVnd: bigint;
  collectedVnd: bigint;
  allAcceptedStoreFault: boolean;
  manualShippingVnd?: bigint;
  manualShippingReason?: string;
}

/** Pure calculation over server snapshots. Callers must lock/fence the order and payment in the same transaction. */
export function calculateReturnRefundAllocation(input: ReturnRefundCalculationInput): {
  lines: Array<{ orderItemId: string; quantity: bigint; amountVnd: bigint }>;
  shippingAmountVnd: bigint;
  targetAmountVnd: bigint;
} {
  const nonNegative = (n: unknown): n is bigint => typeof n === 'bigint' && n >= 0n && n <= MAX_INT64;
  if (
    input.lines.length === 0 ||
    !nonNegative(input.shippingPaidVnd) ||
    !nonNegative(input.shippingAllocatedVnd) ||
    input.shippingAllocatedVnd > input.shippingPaidVnd ||
    !nonNegative(input.previouslyAllocatedVnd) ||
    !nonNegative(input.collectedVnd) ||
    typeof input.allAcceptedStoreFault !== 'boolean'
  )
    throw new Error('Snapshot hoàn tiền không hợp lệ.');
  const manual = input.manualShippingVnd ?? 0n;
  if (
    !nonNegative(manual) ||
    manual > input.shippingPaidVnd - input.shippingAllocatedVnd ||
    (manual > 0n && (typeof input.manualShippingReason !== 'string' || !input.manualShippingReason.trim()))
  ) {
    throw new Error('Điều chỉnh phí giao hàng không hợp lệ.');
  }
  const seen = new Set<string>();
  let previousLineTotal = 0n;
  let lineTotal = 0n;
  let allReturned = true;
  const lines: Array<{ orderItemId: string; quantity: bigint; amountVnd: bigint }> = [];
  for (const line of input.lines) {
    const id = line.orderItemId?.toLowerCase();
    if (
      !id ||
      !/^[a-f\d]{24}$/.test(id) ||
      seen.has(id) ||
      !nonNegative(line.deliveredQty) ||
      line.deliveredQty === 0n ||
      !nonNegative(line.unitPaidVnd) ||
      !nonNegative(line.previouslyAcceptedQty) ||
      !nonNegative(line.acceptedNowQty) ||
      line.previouslyAcceptedQty + line.acceptedNowQty > line.deliveredQty
    )
      throw new Error('Số lượng hoặc snapshot dòng hoàn không hợp lệ.');
    seen.add(id);
    if (line.previouslyAcceptedQty + line.acceptedNowQty !== line.deliveredQty) allReturned = false;
    previousLineTotal += line.previouslyAcceptedQty * line.unitPaidVnd;
    if (line.acceptedNowQty > 0n) {
      const amountVnd = line.acceptedNowQty * line.unitPaidVnd;
      lineTotal += amountVnd;
      lines.push({ orderItemId: id, quantity: line.acceptedNowQty, amountVnd });
    }
  }
  if (lines.length === 0 || previousLineTotal + input.shippingAllocatedVnd > input.previouslyAllocatedVnd) {
    throw new Error('Lịch sử phân bổ không hợp lệ.');
  }
  const shippingAmountVnd =
    allReturned && input.allAcceptedStoreFault ? input.shippingPaidVnd - input.shippingAllocatedVnd : manual;
  const targetAmountVnd = lineTotal + shippingAmountVnd;
  if (
    lineTotal > MAX_INT64 ||
    targetAmountVnd > MAX_INT64 ||
    input.previouslyAllocatedVnd + targetAmountVnd > input.collectedVnd
  ) {
    throw new Error('Tổng phân bổ hoàn vượt khoản đã thu.');
  }
  return { lines, shippingAmountVnd, targetAmountVnd };
}
