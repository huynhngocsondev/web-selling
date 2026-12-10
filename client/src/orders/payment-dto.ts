export type CustomerPaymentStatus = 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
export type CustomerPaymentMethod =
  'BANK_TRANSFER' | 'LOCAL_SIMULATOR' | 'ADMIN_DEMO_FIXTURE' | 'COD' | 'VNPAY';
export type CustomerAttemptStatus =
  | 'READY_TO_SUBMIT'
  | 'SUBMITTING'
  | 'PENDING'
  | 'UNKNOWN'
  | 'FAILED_CONFIRMED'
  | 'SUCCEEDED_VERIFIED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface CustomerAttemptDto {
  id: string;
  attemptId: string;
  method: CustomerPaymentMethod;
  demoOnly?: boolean;
  providerId?: string | null;
  status: CustomerAttemptStatus;
  createdAt: string;
  submittedAt: string | null;
  lastCheckedAt: string | null;
  resolvedAt: string | null;
  failureCode: string | null;
}

export interface CustomerReceiptDto {
  id: string;
  amountVnd: string | null;
  currency: string;
  receivedAt: string | null;
  notificationReceivedAt: string | null;
  verifiedAt: string | null;
  claimState: 'UNCLAIMED' | 'CLAIMED' | 'RECONCILIATION';
  reasonCode: string | null;
  demoOnly?: boolean;
}

export interface CustomerPaymentSummaryDto {
  id: string;
  method: CustomerPaymentMethod;
  demoOnly?: boolean;
  providerId?: string | null;
  status: CustomerPaymentStatus;
  amountDueVnd: string;
  verifiedReceivedAmountVnd: string;
  deadlinePolicyVersion: '008_V1' | 'COD_V1';
  paymentDueAt: string | null;
  verificationEndsAt: string | null;
  settlementTiming: 'ON_TIME' | 'LATE' | null;
  attempts: CustomerAttemptDto[];
  receipts: CustomerReceiptDto[];
  reconciliations: Array<{
    id: string;
    status: string;
    verifiedReceiptTotalVnd: string;
    surplusVnd: string;
    resolvedAt: string | null;
  }>;
}

export interface CustomerRefundCaseDto {
  id: string;
  status: 'PENDING_REVIEW' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
  reason:
    | 'PAYMENT_AFTER_EXPIRY'
    | 'PAYMENT_AFTER_CANCELLATION'
    | 'PD05_SURPLUS'
    | 'VNPAY_CANCELLED_UNVERIFIED_TIME';
  demoOnly?: boolean;
  targetAmountVnd: string;
  amountRefundedVnd: string;
  remainingAmountVnd: string;
  refundedAt: string | null;
}

export interface CustomerRefundTransferDto {
  id: string;
  refundCaseId: string | null;
  demoOnly?: boolean;
  amountVnd: string | null;
  reference: string | null;
  refundMethod?: 'BANK_TRANSFER' | 'CASH' | null;
  cashVoucherCode?: string | null;
  evidenceIds?: string[];
  note?: string | null;
  confirmedAt: string | null;
  actorId: string | null;
}

export interface CustomerRefundSummaryDto {
  cases: CustomerRefundCaseDto[];
  transfers: CustomerRefundTransferDto[];
}

const DECIMAL = /^(0|[1-9]\d*)$/;
const PAYMENT_STATUSES = new Set<CustomerPaymentStatus>([
  'UNPAID',
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
]);
const METHODS = new Set<CustomerPaymentMethod>([
  'BANK_TRANSFER',
  'LOCAL_SIMULATOR',
  'ADMIN_DEMO_FIXTURE',
  'COD',
  'VNPAY',
]);
const ATTEMPT_STATUSES = new Set<CustomerAttemptStatus>([
  'READY_TO_SUBMIT',
  'SUBMITTING',
  'PENDING',
  'UNKNOWN',
  'FAILED_CONFIRMED',
  'SUCCEEDED_VERIFIED',
  'CANCELLED',
  'EXPIRED',
]);
const CLAIM_STATES = new Set(['UNCLAIMED', 'CLAIMED', 'RECONCILIATION']);
const RECONCILIATION_STATUSES = new Set([
  'OPEN',
  'CONFIRMED_PAID',
  'LATE_REFUND_REQUIRED',
  'SURPLUS_REFUND_REQUIRED',
  'CLOSED_NO_MATCH',
]);
const REFUND_REASONS = new Set([
  'PAYMENT_AFTER_EXPIRY',
  'PAYMENT_AFTER_CANCELLATION',
  'PD05_SURPLUS',
  'VNPAY_CANCELLED_UNVERIFIED_TIME',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
  );
}

function isNullableTimestamp(value: unknown): value is string | null {
  return value === null || isIsoTimestamp(value);
}

function isDecimal(value: unknown): value is string {
  return typeof value === 'string' && DECIMAL.test(value);
}

export function isCustomerPaymentSummaryDto(value: unknown): value is CustomerPaymentSummaryDto {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.method !== 'string' ||
    !METHODS.has(value.method as CustomerPaymentMethod) ||
    typeof value.status !== 'string' ||
    !(value.providerId === undefined || value.providerId === null || typeof value.providerId === 'string') ||
    !(value.demoOnly === undefined || typeof value.demoOnly === 'boolean') ||
    (value.method === 'LOCAL_SIMULATOR' && value.providerId !== 'LOCAL_SIMULATOR') ||
    (value.method === 'ADMIN_DEMO_FIXTURE' &&
      (value.providerId !== 'ADMIN_DEMO_FIXTURE' || value.demoOnly !== true)) ||
    !PAYMENT_STATUSES.has(value.status as CustomerPaymentStatus) ||
    !isDecimal(value.amountDueVnd) ||
    !isDecimal(value.verifiedReceivedAmountVnd) ||
    !(value.deadlinePolicyVersion === 'COD_V1'
      ? value.method === 'COD' &&
        (value.providerId === undefined || value.providerId === null) &&
        value.paymentDueAt === null &&
        value.verificationEndsAt === null &&
        Array.isArray(value.attempts) &&
        value.attempts.length === 0
      : value.deadlinePolicyVersion === '008_V1' &&
        value.method !== 'COD' &&
        isIsoTimestamp(value.paymentDueAt) &&
        isIsoTimestamp(value.verificationEndsAt) &&
        new Date(value.verificationEndsAt).getTime() - new Date(value.paymentDueAt).getTime() ===
          5 * 60_000) ||
    !(
      value.settlementTiming === null ||
      value.settlementTiming === 'ON_TIME' ||
      value.settlementTiming === 'LATE'
    ) ||
    !Array.isArray(value.attempts) ||
    !Array.isArray(value.receipts) ||
    !Array.isArray(value.reconciliations)
  )
    return false;

  if (
    !value.attempts.every(
      (attempt) =>
        isRecord(attempt) &&
        typeof attempt.id === 'string' &&
        typeof attempt.attemptId === 'string' &&
        attempt.method === value.method &&
        typeof attempt.status === 'string' &&
        ATTEMPT_STATUSES.has(attempt.status as CustomerAttemptStatus) &&
        isIsoTimestamp(attempt.createdAt) &&
        (attempt.providerId === undefined ||
          attempt.providerId === null ||
          typeof attempt.providerId === 'string') &&
        (attempt.demoOnly === undefined || typeof attempt.demoOnly === 'boolean') &&
        (attempt.method !== 'LOCAL_SIMULATOR' || attempt.providerId === 'LOCAL_SIMULATOR') &&
        (attempt.method !== 'ADMIN_DEMO_FIXTURE' ||
          (attempt.providerId === 'ADMIN_DEMO_FIXTURE' && attempt.demoOnly === true)) &&
        isNullableTimestamp(attempt.submittedAt) &&
        isNullableTimestamp(attempt.lastCheckedAt) &&
        isNullableTimestamp(attempt.resolvedAt) &&
        (attempt.failureCode === null || typeof attempt.failureCode === 'string'),
    )
  )
    return false;

  if (
    !value.receipts.every(
      (receipt) =>
        isRecord(receipt) &&
        typeof receipt.id === 'string' &&
        (receipt.amountVnd === null || isDecimal(receipt.amountVnd)) &&
        receipt.currency === 'VND' &&
        isNullableTimestamp(receipt.receivedAt) &&
        isNullableTimestamp(receipt.notificationReceivedAt) &&
        isNullableTimestamp(receipt.verifiedAt) &&
        typeof receipt.claimState === 'string' &&
        CLAIM_STATES.has(receipt.claimState) &&
        (receipt.reasonCode === null || typeof receipt.reasonCode === 'string') &&
        (receipt.demoOnly === undefined || typeof receipt.demoOnly === 'boolean'),
    )
  )
    return false;

  return value.reconciliations.every(
    (reconciliation) =>
      isRecord(reconciliation) &&
      typeof reconciliation.id === 'string' &&
      typeof reconciliation.status === 'string' &&
      RECONCILIATION_STATUSES.has(reconciliation.status) &&
      isDecimal(reconciliation.verifiedReceiptTotalVnd) &&
      isDecimal(reconciliation.surplusVnd) &&
      isNullableTimestamp(reconciliation.resolvedAt),
  );
}

export function isCustomerRefundSummaryDto(value: unknown): value is CustomerRefundSummaryDto {
  if (!isRecord(value) || !Array.isArray(value.cases) || !Array.isArray(value.transfers)) return false;
  const validCases = value.cases.every((refund) => {
    if (
      !isRecord(refund) ||
      typeof refund.id !== 'string' ||
      typeof refund.status !== 'string' ||
      !['PENDING_REVIEW', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(refund.status) ||
      typeof refund.reason !== 'string' ||
      !REFUND_REASONS.has(refund.reason) ||
      !(refund.demoOnly === undefined || typeof refund.demoOnly === 'boolean') ||
      !isDecimal(refund.targetAmountVnd) ||
      !isDecimal(refund.amountRefundedVnd) ||
      !isDecimal(refund.remainingAmountVnd) ||
      !isNullableTimestamp(refund.refundedAt)
    )
      return false;
    const target = BigInt(refund.targetAmountVnd);
    const refunded = BigInt(refund.amountRefundedVnd);
    if (refunded > target || BigInt(refund.remainingAmountVnd) !== target - refunded) return false;
    if (refund.status === 'REFUNDED')
      return refunded === target && (refund.demoOnly === true || refund.refundedAt !== null);
    if (refund.status === 'PARTIALLY_REFUNDED') return refunded > 0n && refunded < target;
    return refunded < target;
  });
  return (
    validCases &&
    value.transfers.every(
      (transfer) =>
        isRecord(transfer) &&
        typeof transfer.id === 'string' &&
        (transfer.demoOnly === undefined || typeof transfer.demoOnly === 'boolean') &&
        (transfer.refundCaseId === null || typeof transfer.refundCaseId === 'string') &&
        (transfer.amountVnd === null || isDecimal(transfer.amountVnd)) &&
        (transfer.reference === null || typeof transfer.reference === 'string') &&
        (transfer.refundMethod === undefined ||
          transfer.refundMethod === null ||
          transfer.refundMethod === 'BANK_TRANSFER' ||
          transfer.refundMethod === 'CASH') &&
        (transfer.cashVoucherCode === undefined ||
          transfer.cashVoucherCode === null ||
          typeof transfer.cashVoucherCode === 'string') &&
        (transfer.evidenceIds === undefined ||
          (Array.isArray(transfer.evidenceIds) &&
            transfer.evidenceIds.every((id) => typeof id === 'string'))) &&
        (transfer.note === undefined || transfer.note === null || typeof transfer.note === 'string') &&
        isNullableTimestamp(transfer.confirmedAt) &&
        (transfer.actorId === null || typeof transfer.actorId === 'string'),
    )
  );
}
