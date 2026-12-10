import { model, Schema } from 'mongoose';

const schema = new Schema(
  {
    paymentId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    orderId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    targetKind: { type: String, enum: ['CASE', 'RETURN'], required: true, immutable: true },
    targetId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    amountVnd: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: (v: unknown) => typeof v === 'bigint' && v > 0n && v <= 9_223_372_036_854_775_807n,
    },
    requestId: { type: String, required: true, immutable: true },
    idempotencyKey: { type: String, required: true, immutable: true },
    actorId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    tmnCode: { type: String, required: true, immutable: true },
    txnRef: { type: String, required: true, immutable: true },
    transactionNo: { type: String, required: true, immutable: true },
    transactionDate: { type: String, required: true, immutable: true },
    transactionType: { type: String, enum: ['02', '03'], required: true, immutable: true },
    orderInfo: { type: String, required: true, immutable: true },
    status: {
      type: String,
      enum: ['SUBMITTING', 'PENDING', 'UNKNOWN', 'FAILED_CONFIRMED', 'SUCCEEDED_VERIFIED'],
      required: true,
    },
    reason: { type: String, default: 'REFUND_QUERY_CONTRACT_UNVERIFIED' },
    responseFingerprint: { type: String, default: null },
    providerRefundId: { type: String, default: undefined },
    version: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ requestId: 1 }, { unique: true, name: 'uniq_refund_attempt_request' });
schema.index(
  { targetKind: 1, targetId: 1, idempotencyKey: 1 },
  { unique: true, name: 'uniq_refund_attempt_key' },
);
schema.index({ paymentId: 1, status: 1 }, { name: 'refund_attempt_payment_status' });
schema.index(
  { tmnCode: 1, providerRefundId: 1 },
  {
    unique: true,
    name: 'uniq_provider_refund_result',
    partialFilterExpression: { providerRefundId: { $type: 'string' } },
  },
);
export default model('RefundAttempt', schema);
