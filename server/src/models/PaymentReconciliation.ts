import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const RECONCILIATION_STATUSES = [
  'OPEN',
  'CONFIRMED_PAID',
  'LATE_REFUND_REQUIRED',
  'SURPLUS_REFUND_REQUIRED',
  'CLOSED_NO_MATCH',
] as const;

function nonNegativeInt64(value: unknown): boolean {
  return typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;
}

const paymentReconciliationSchema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
    receiptEventIds: { type: [Schema.Types.ObjectId], ref: 'PaymentEvent', required: true, default: [] },
    amountDueVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    verifiedReceiptTotalVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    surplusVnd: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonNegativeInt64 },
    status: { type: String, enum: RECONCILIATION_STATUSES, required: true, default: 'OPEN' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    expectedOrderVersion: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    eventIds: { type: [Schema.Types.ObjectId], ref: 'PaymentEvent', required: true, default: [] },
    reason: { type: String, default: null },
    resolution: { type: String, default: null },
    notes: { type: String, default: '' },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

paymentReconciliationSchema.index({ status: 1, createdAt: 1 }, { name: 'payment_reconciliation_queue' });
paymentReconciliationSchema.index({ orderId: 1, createdAt: -1 }, { name: 'payment_reconciliation_order' });

const PaymentReconciliation = model('PaymentReconciliation', paymentReconciliationSchema);
export default PaymentReconciliation;
