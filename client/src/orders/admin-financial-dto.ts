export type AdminFinancialRefundKind = 'CASE' | 'RETURN';
export type AdminFinancialRefundDataState = 'NONE' | 'AVAILABLE' | 'INCOMPLETE';
export type AdminFinancialCollectionDataState = 'AVAILABLE' | 'INCOMPLETE';

export interface AdminFinancialRefundRecordDto {
  kind: AdminFinancialRefundKind;
  id: string;
  requestId: string | null;
  paymentId: string | null;
  status: string | null;
  targetAmountVnd: string | null;
  refundedAmountVnd: string | null;
  remainingAmountVnd: string | null;
  demoOnly: boolean;
}

export interface AdminOrderFinancialSummaryDto {
  receivable: {
    subtotalVnd: string | null;
    shippingFeeVnd: string | null;
    totalVnd: string | null;
  };
  collection: {
    paymentId: string | null;
    method: string | null;
    status: string | null;
    receivedAmountVnd: string | null;
    allocatedAmountVnd: string | null;
    providerId: string | null;
    demoOnly: boolean;
    dataState: AdminFinancialCollectionDataState;
  };
  refund: {
    dataState: AdminFinancialRefundDataState;
    targetAmountVnd: string | null;
    refundedAmountVnd: string | null;
    remainingAmountVnd: string | null;
    records: AdminFinancialRefundRecordDto[];
  };
}

const DECIMAL = /^(0|[1-9]\d*)$/u;
const PAYMENT_METHODS = new Set(['BANK_TRANSFER', 'LOCAL_SIMULATOR', 'ADMIN_DEMO_FIXTURE', 'COD', 'VNPAY']);
const PAYMENT_STATUSES = new Set(['UNPAID', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNullableDecimal(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && DECIMAL.test(value));
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNullableKnown(value: unknown, values: Set<string>): value is string | null {
  return value === null || (typeof value === 'string' && values.has(value));
}

function isRefundRecord(value: unknown): value is AdminFinancialRefundRecordDto {
  if (
    !isRecord(value) ||
    (value.kind !== 'CASE' && value.kind !== 'RETURN') ||
    typeof value.id !== 'string' ||
    !value.id ||
    !isNullableString(value.requestId) ||
    !isNullableString(value.paymentId) ||
    !isNullableString(value.status) ||
    !isNullableDecimal(value.targetAmountVnd) ||
    !isNullableDecimal(value.refundedAmountVnd) ||
    !isNullableDecimal(value.remainingAmountVnd) ||
    typeof value.demoOnly !== 'boolean'
  )
    return false;

  if (value.kind === 'CASE' && value.requestId !== null) return false;

  if (
    value.targetAmountVnd !== null &&
    value.refundedAmountVnd !== null &&
    value.remainingAmountVnd !== null
  ) {
    const target = BigInt(value.targetAmountVnd);
    const refunded = BigInt(value.refundedAmountVnd);
    if (refunded > target || BigInt(value.remainingAmountVnd) !== target - refunded) return false;
  }
  return true;
}

export function isAdminOrderFinancialSummaryDto(value: unknown): value is AdminOrderFinancialSummaryDto {
  if (
    !isRecord(value) ||
    !isRecord(value.receivable) ||
    !isRecord(value.collection) ||
    !isRecord(value.refund)
  )
    return false;
  const { receivable, collection, refund } = value;
  if (
    !isNullableDecimal(receivable.subtotalVnd) ||
    !isNullableDecimal(receivable.shippingFeeVnd) ||
    !isNullableDecimal(receivable.totalVnd)
  )
    return false;
  if (
    !isNullableString(collection.paymentId) ||
    !isNullableKnown(collection.method, PAYMENT_METHODS) ||
    !isNullableKnown(collection.status, PAYMENT_STATUSES) ||
    !isNullableDecimal(collection.receivedAmountVnd) ||
    !isNullableDecimal(collection.allocatedAmountVnd) ||
    !isNullableString(collection.providerId) ||
    typeof collection.demoOnly !== 'boolean' ||
    (collection.dataState !== 'AVAILABLE' && collection.dataState !== 'INCOMPLETE')
  )
    return false;
  if (
    collection.paymentId === null &&
    (collection.method !== null || collection.status !== null || collection.allocatedAmountVnd !== null)
  )
    return false;
  if (
    collection.method === 'COD' &&
    collection.status === 'UNPAID' &&
    collection.dataState === 'AVAILABLE' &&
    collection.receivedAmountVnd !== '0'
  )
    return false;

  if (
    !['NONE', 'AVAILABLE', 'INCOMPLETE'].includes(String(refund.dataState)) ||
    !isNullableDecimal(refund.targetAmountVnd) ||
    !isNullableDecimal(refund.refundedAmountVnd) ||
    !isNullableDecimal(refund.remainingAmountVnd) ||
    !Array.isArray(refund.records) ||
    !refund.records.every(isRefundRecord)
  )
    return false;

  if (refund.dataState === 'NONE') {
    if (
      refund.records.length !== 0 ||
      refund.targetAmountVnd !== '0' ||
      refund.refundedAmountVnd !== '0' ||
      refund.remainingAmountVnd !== '0'
    )
      return false;
  } else if (refund.dataState === 'AVAILABLE') {
    if (
      refund.records.length === 0 ||
      refund.targetAmountVnd === null ||
      refund.refundedAmountVnd === null ||
      refund.remainingAmountVnd === null
    )
      return false;
  } else if (
    refund.records.length === 0 &&
    refund.targetAmountVnd !== null &&
    refund.refundedAmountVnd !== null &&
    refund.remainingAmountVnd !== null
  ) {
    return false;
  }
  if (
    refund.targetAmountVnd !== null &&
    refund.refundedAmountVnd !== null &&
    refund.remainingAmountVnd !== null
  ) {
    const target = BigInt(refund.targetAmountVnd);
    const refunded = BigInt(refund.refundedAmountVnd);
    if (refunded > target || BigInt(refund.remainingAmountVnd) !== target - refunded) return false;
  }
  return true;
}
