/** A cancelled order is not itself a payment exception. Refund progress is
 * separate from reconciling an unmatched or late receipt. */
export function needsPaymentReconciliation(input: {
  orderStatus: string;
  receipts: ReadonlyArray<{ claimState?: unknown }>;
  reconciliations: ReadonlyArray<{ status?: unknown }>;
}): boolean {
  return (
    input.receipts.some((receipt) => receipt.claimState === 'RECONCILIATION') ||
    input.reconciliations.some(
      (entry) =>
        entry.status === 'OPEN' ||
        entry.status === 'LATE_REFUND_REQUIRED' ||
        entry.status === 'SURPLUS_REFUND_REQUIRED',
    ) ||
    (input.orderStatus === 'CANCELLED' &&
      input.receipts.some((receipt) => receipt.claimState === 'UNCLAIMED'))
  );
}
