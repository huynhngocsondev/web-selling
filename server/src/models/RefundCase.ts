import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const REFUND_STATUSES = ['PENDING_REVIEW', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;
const REFUND_REASONS = [
  'PAYMENT_AFTER_EXPIRY',
  'PAYMENT_AFTER_CANCELLATION',
  'PD05_SURPLUS',
  'VNPAY_CANCELLED_UNVERIFIED_TIME',
] as const;

function nonNegativeInt64(value: unknown): boolean {
  return typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;
}

function positiveInt64(value: unknown): boolean {
  return typeof value === 'bigint' && value > 0n && value <= MAX_INT64;
}

const refundCaseSchema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
    receiptEventIds: { type: [Schema.Types.ObjectId], ref: 'PaymentEvent', required: true, default: [] },
    reconciliationId: { type: Schema.Types.ObjectId, ref: 'PaymentReconciliation', default: null },
    demoOnly: { type: Boolean, required: true, default: false, immutable: true },
    targetAmountVnd: { type: Schema.Types.BigInt, required: true, validate: positiveInt64 },
    amountRefundedVnd: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonNegativeInt64 },
    reason: { type: String, enum: REFUND_REASONS, required: true },
    status: { type: String, enum: REFUND_STATUSES, required: true, default: 'PENDING_REVIEW' },
    reference: { type: String, default: null },
    sourceIdempotencyKey: { type: String, default: undefined },
    sourceFingerprint: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    refundConfirmedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    refundedAt: { type: Date, default: null },
    eventIds: { type: [Schema.Types.ObjectId], ref: 'PaymentEvent', required: true, default: [] },
    notes: { type: String, default: '' },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

refundCaseSchema.pre('validate', function validateRefundBounds() {
  if (
    typeof this.targetAmountVnd === 'bigint' &&
    typeof this.amountRefundedVnd === 'bigint' &&
    this.amountRefundedVnd > this.targetAmountVnd
  ) {
    this.invalidate('amountRefundedVnd', 'Tổng hoàn tiền không được vượt mục tiêu hoàn.');
  }
  if (
    this.status === 'REFUNDED' &&
    (this.amountRefundedVnd !== this.targetAmountVnd ||
      (!this.demoOnly && (!this.refundConfirmedBy || !this.refundedAt)))
  ) {
    this.invalidate('status', 'Chỉ ghi REFUNDED sau khi hoàn đủ và ADMIN xác nhận chuyển tiền thực tế.');
  }
  if (
    this.status === 'PARTIALLY_REFUNDED' &&
    (typeof this.amountRefundedVnd !== 'bigint' ||
      this.amountRefundedVnd <= 0n ||
      this.amountRefundedVnd >= this.targetAmountVnd)
  ) {
    this.invalidate('amountRefundedVnd', 'Hoàn một phần phải dương và thấp hơn mục tiêu hoàn.');
  }
});

refundCaseSchema.index({ status: 1, createdAt: 1 }, { name: 'refund_case_queue' });
refundCaseSchema.index({ orderId: 1, createdAt: -1 }, { name: 'refund_case_order' });
refundCaseSchema.index(
  { paymentId: 1, sourceIdempotencyKey: 1 },
  {
    unique: true,
    name: 'uniq_refund_source_idempotency',
    partialFilterExpression: { sourceIdempotencyKey: { $type: 'string' } },
  },
);

const RefundCase = model('RefundCase', refundCaseSchema);
export default RefundCase;
