import { model, Schema } from 'mongoose';

const ATTEMPT_STATUSES = [
  'READY_TO_SUBMIT',
  'SUBMITTING',
  'PENDING',
  'UNKNOWN',
  'FAILED_CONFIRMED',
  'SUCCEEDED_VERIFIED',
  'CANCELLED',
  'EXPIRED',
] as const;

const paymentAttemptSchema = new Schema(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    attemptId: { type: String, required: true, trim: true },
    method: {
      type: String,
      enum: ['BANK_TRANSFER', 'LOCAL_SIMULATOR', 'ADMIN_DEMO_FIXTURE', 'VNPAY'],
      required: true,
      immutable: true,
    },
    providerId: { type: String, trim: true, default: null, immutable: true },
    demoOnly: { type: Boolean, required: true, default: false, immutable: true },
    idempotencyKey: { type: String, required: true, trim: true },
    requestFingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/i },
    status: { type: String, enum: ATTEMPT_STATUSES, required: true, default: 'READY_TO_SUBMIT' },
    providerRequestReference: { type: String, default: null },
    providerRedirectUrl: { type: String, default: null },
    vnpTxnRef: { type: String, default: undefined, immutable: true, match: /^[A-Za-z0-9]{1,100}$/ },
    vnpClientIp: { type: String, default: null, immutable: true },
    vnpPayUrl: { type: String, default: null },
    providerTransactionId: { type: String, default: null },
    createdAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    lastCheckedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true, immutable: true },
    failureCode: { type: String, default: null },
    resultSource: { type: String, default: null },
    nextStatusCheckAt: { type: Date, default: null },
    queryLeaseOwner: { type: String, default: null },
    queryLeaseUntil: { type: Date, default: null },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

paymentAttemptSchema.index(
  { paymentId: 1, idempotencyKey: 1 },
  { unique: true, name: 'uniq_payment_attempt_idempotency' },
);
paymentAttemptSchema.index({ attemptId: 1 }, { unique: true, name: 'uniq_payment_attempt_id' });
paymentAttemptSchema.index(
  { vnpTxnRef: 1 },
  { unique: true, name: 'uniq_vnpay_txn_ref', partialFilterExpression: { vnpTxnRef: { $type: 'string' } } },
);
paymentAttemptSchema.index({ status: 1, nextStatusCheckAt: 1 }, { name: 'payment_attempt_recovery' });

const PaymentAttempt = model('PaymentAttempt', paymentAttemptSchema);
export default PaymentAttempt;
