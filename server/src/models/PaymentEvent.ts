import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const EVENT_KINDS = [
  'PROVIDER_STATUS',
  'ATTEMPT_STATUS_TRANSITION',
  'PAYMENT_STATUS_TRANSITION',
  'VERIFIED_RECEIPT',
  'ADMIN_RECONCILIATION',
  'REFUND_TRANSFER_CONFIRMED',
  'RETURN_REFUND_TRANSFER_CONFIRMED',
  'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
  'PROVIDER_REFUND_CONFIRMED',
  'REJECTED_DELIVERY',
] as const;
const PROCESSING_STATUSES = ['PENDING', 'PROCESSING', 'PROCESSED', 'RETRY', 'REJECTED'] as const;
const CLAIM_STATES = ['UNCLAIMED', 'CLAIMED', 'RECONCILIATION'] as const;

function nonNegativeInt64(value: unknown): boolean {
  return typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;
}

function positiveInt64(value: unknown): boolean {
  return typeof value === 'bigint' && value > 0n && value <= MAX_INT64;
}

const paymentEventSchema = new Schema(
  {
    eventKind: { type: String, enum: EVENT_KINDS, required: true },
    provider: { type: String, required: true },
    providerAccountScope: { type: String, default: null },
    providerEventId: { type: String, default: null },
    providerTransactionId: { type: String, default: null },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    paymentAttemptId: { type: Schema.Types.ObjectId, ref: 'PaymentAttempt', default: null },
    source: { type: String, required: true },
    payloadFingerprint: { type: String, default: null },
    signatureVersion: { type: String, default: null },
    rawProviderPaidAt: { type: String, default: null, maxlength: 14 },
    paidTimeProvenance: {
      type: String,
      enum: ['UNVERIFIED', 'TRUSTED', 'SERVER_IPN_RECEIVED'],
      default: null,
    },
    receivingAccountScope: { type: String, default: null },
    orderMemo: { type: String, default: null },
    bankReference: { type: String, default: null },
    refundSuccessEvidence: { type: String, default: null, maxlength: 2000, immutable: true },
    refundMethod: { type: String, enum: ['BANK_TRANSFER', 'CASH'], default: null, immutable: true },
    cashVoucherCode: { type: String, default: null, maxlength: 48, immutable: true },
    refundEvidenceIds: {
      type: [Schema.Types.ObjectId],
      ref: 'RefundEvidence',
      default: [],
      immutable: true,
      validate: (ids: unknown[]) => ids.length <= 5,
    },
    refundNote: { type: String, default: null, maxlength: 1000, immutable: true },
    amountVnd: {
      type: Schema.Types.BigInt,
      default: null,
      validate: (value: unknown) => value == null || nonNegativeInt64(value),
    },
    currency: { type: String, default: 'VND' },
    receivedAt: { type: Date, default: null },
    notificationReceivedAt: { type: Date, default: null },
    observedAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
    processedAt: { type: Date, default: null },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    processingStatus: { type: String, enum: PROCESSING_STATUSES, required: true, default: 'PENDING' },
    processingLeaseOwner: { type: String, default: null },
    processingLeaseUntil: { type: Date, default: null },
    attemptCount: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    nextAttemptAt: { type: Date, default: null },
    lastErrorCode: { type: String, default: null },
    claimState: { type: String, enum: CLAIM_STATES, required: true, default: 'UNCLAIMED' },
    claimedOrderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    reconciliationId: { type: Schema.Types.ObjectId, ref: 'PaymentReconciliation', default: null },
    refundCaseId: { type: Schema.Types.ObjectId, ref: 'RefundCase', default: null },
    returnRefundObligationId: { type: Schema.Types.ObjectId, ref: 'ReturnRefundObligation', default: null },
    vnpayDeliveryResolutionId: { type: Schema.Types.ObjectId, ref: 'VnpayDeliveryResolution', default: null },
    demoOnly: { type: Boolean, required: true, default: false, immutable: true },
    statusBefore: { type: String, default: null },
    statusAfter: { type: String, default: null },
    reasonCode: { type: String, default: null },
    idempotencyKey: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

paymentEventSchema.pre('validate', function validateEventAmount() {
  if (
    this.eventKind === 'VERIFIED_RECEIPT' &&
    (typeof this.amountVnd !== 'bigint' || !positiveInt64(this.amountVnd) || this.currency !== 'VND')
  ) {
    this.invalidate('amountVnd', 'Receipt đã xác minh phải có số tiền VND dương trong giới hạn int64.');
  }
});

paymentEventSchema.index(
  { provider: 1, providerAccountScope: 1, providerEventId: 1 },
  {
    unique: true,
    name: 'uniq_payment_provider_delivery',
    partialFilterExpression: { providerEventId: { $type: 'string' } },
  },
);
paymentEventSchema.index(
  { provider: 1, providerAccountScope: 1, providerTransactionId: 1 },
  {
    unique: true,
    name: 'uniq_payment_provider_receipt',
    partialFilterExpression: { eventKind: 'VERIFIED_RECEIPT', providerTransactionId: { $type: 'string' } },
  },
);
paymentEventSchema.index(
  { refundCaseId: 1, idempotencyKey: 1 },
  {
    unique: true,
    name: 'uniq_refund_transfer_idempotency',
    partialFilterExpression: { eventKind: 'REFUND_TRANSFER_CONFIRMED', idempotencyKey: { $type: 'string' } },
  },
);
paymentEventSchema.index(
  { refundCaseId: 1, bankReference: 1 },
  {
    unique: true,
    name: 'uniq_refund_transfer_reference',
    partialFilterExpression: { eventKind: 'REFUND_TRANSFER_CONFIRMED', bankReference: { $type: 'string' } },
  },
);
paymentEventSchema.index(
  { cashVoucherCode: 1 },
  {
    unique: true,
    name: 'uniq_manual_cash_refund_voucher',
    partialFilterExpression: { cashVoucherCode: { $type: 'string' } },
  },
);
paymentEventSchema.index(
  { bankReference: 1 },
  {
    unique: true,
    name: 'uniq_manual_refund_bank_reference_global',
    partialFilterExpression: { refundMethod: { $type: 'string' }, bankReference: { $type: 'string' } },
  },
);
paymentEventSchema.index({ paymentId: 1, verifiedAt: -1 }, { name: 'payment_event_verified_history' });
paymentEventSchema.index(
  { paymentId: 1, idempotencyKey: 1 },
  {
    unique: true,
    name: 'uniq_return_refund_payment_idempotency',
    partialFilterExpression: {
      eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED',
      idempotencyKey: { $type: 'string' },
    },
  },
);
paymentEventSchema.index(
  { bankReference: 1 },
  {
    unique: true,
    name: 'uniq_return_refund_transfer_reference',
    partialFilterExpression: {
      eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED',
      bankReference: { $type: 'string' },
    },
  },
);
paymentEventSchema.index(
  { vnpayDeliveryResolutionId: 1, bankReference: 1 },
  {
    unique: true,
    name: 'uniq_vnpay_delivery_refund_transfer_reference',
    partialFilterExpression: {
      eventKind: 'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
      bankReference: { $type: 'string' },
    },
  },
);
paymentEventSchema.index(
  { vnpayDeliveryResolutionId: 1, idempotencyKey: 1 },
  {
    unique: true,
    name: 'uniq_vnpay_delivery_refund_transfer_idempotency',
    partialFilterExpression: {
      eventKind: 'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
      idempotencyKey: { $type: 'string' },
    },
  },
);
paymentEventSchema.index({ processingStatus: 1, nextAttemptAt: 1 }, { name: 'payment_event_recovery' });

const PaymentEvent = model('PaymentEvent', paymentEventSchema);
export default PaymentEvent;
