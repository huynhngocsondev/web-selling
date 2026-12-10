export interface PaymentMatchOrder {
  orderId: string;
  orderCode: string;
  method: 'VNPAY' | 'BANK_TRANSFER';
  status: string;
  amountDueVnd: bigint;
  paymentDueAt: Date;
  verificationEndsAt: Date;
}

export interface VerifiedReceiptCandidate {
  eventId: string;
  eventKind: string;
  providerAccountScope: string | null;
  receivingAccountScope: string | null;
  providerTransactionId: string | null;
  orderMemo: string | null;
  amountVnd: bigint | null;
  currency: string | null;
  receivedAt: Date | null;
  verifiedAt: Date | null;
  claimState: string;
  claimedOrderId?: string | null;
}

export type PaymentMatchResult =
  { status: 'ELIGIBLE_SINGLE_MATCH'; receiptEventId: string } | { status: 'RECONCILIATION'; reason: string };

export function evaluateBankReceiptMatch(
  order: PaymentMatchOrder,
  receipts: VerifiedReceiptCandidate[],
  configuredAccountScope: string,
): PaymentMatchResult {
  if (order.method !== 'BANK_TRANSFER' || order.status !== 'PENDING_PAYMENT') {
    return reconciliation('ORDER_INELIGIBLE');
  }
  if (
    !validDate(order.paymentDueAt) ||
    !validDate(order.verificationEndsAt) ||
    order.paymentDueAt.getTime() >= order.verificationEndsAt.getTime() ||
    order.amountDueVnd <= 0n
  ) {
    return reconciliation('ORDER_PAYMENT_DATA_INVALID');
  }
  if (!configuredAccountScope.trim()) return reconciliation('RECEIVING_ACCOUNT_UNAVAILABLE');
  if (receipts.length === 0) return reconciliation('NO_VERIFIED_RECEIPT');
  if (receipts.length !== 1) return reconciliation('MULTIPLE_RECEIPTS');

  const receipt = receipts[0]!;
  if (receipt.eventKind !== 'VERIFIED_RECEIPT') return reconciliation('NOT_A_VERIFIED_RECEIPT');
  if (!receipt.providerTransactionId?.trim() || !receipt.providerAccountScope?.trim()) {
    return reconciliation('SOURCE_IDENTITY_UNAVAILABLE');
  }
  if (receipt.receivingAccountScope !== configuredAccountScope)
    return reconciliation('RECEIVING_ACCOUNT_MISMATCH');
  if (receipt.orderMemo === null || receipt.orderMemo.length === 0)
    return reconciliation('ORDER_MEMO_MISSING');
  if (receipt.orderMemo !== order.orderCode) return reconciliation('ORDER_MEMO_MISMATCH');
  if (receipt.currency !== 'VND') return reconciliation('CURRENCY_MISMATCH');
  if (typeof receipt.amountVnd !== 'bigint' || receipt.amountVnd <= 0n)
    return reconciliation('RECEIPT_AMOUNT_INVALID');
  if (receipt.amountVnd < order.amountDueVnd) return reconciliation('AMOUNT_SHORT');
  if (receipt.amountVnd > order.amountDueVnd) return reconciliation('AMOUNT_EXCESS');
  if (receipt.claimState !== 'UNCLAIMED' || receipt.claimedOrderId)
    return reconciliation('RECEIPT_ALREADY_CLAIMED');
  if (!validDate(receipt.receivedAt)) return reconciliation('RECEIPT_TIME_UNTRUSTED');
  if (receipt.receivedAt.getTime() >= order.paymentDueAt.getTime()) return reconciliation('RECEIPT_LATE');
  if (!validDate(receipt.verifiedAt)) return reconciliation('VERIFICATION_TIME_UNAVAILABLE');
  if (receipt.verifiedAt.getTime() >= order.verificationEndsAt.getTime())
    return reconciliation('VERIFICATION_LATE');

  // Eligibility is only a candidate result; settlement must still CAS Order/Payment/reservations.
  return { status: 'ELIGIBLE_SINGLE_MATCH', receiptEventId: receipt.eventId };
}

function reconciliation(reason: string): PaymentMatchResult {
  return { status: 'RECONCILIATION', reason };
}

function validDate(value: Date | null | undefined): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}
