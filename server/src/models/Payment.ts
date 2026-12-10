import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const PAYMENT_METHODS = ['BANK_TRANSFER', 'LOCAL_SIMULATOR', 'ADMIN_DEMO_FIXTURE', 'COD', 'VNPAY'] as const;
const PAYMENT_STATUSES = ['UNPAID', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED'] as const;

function nonNegativeInt64(value: unknown): boolean {
  return typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;
}

const paymentSchema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    deadlinePolicyVersion: { type: String, enum: ['008_V1', 'COD_V1'], required: true, immutable: true },
    method: { type: String, enum: PAYMENT_METHODS, required: true, immutable: true },
    providerId: { type: String, trim: true, default: null, immutable: true },
    demoOnly: { type: Boolean, required: true, default: false, immutable: true },
    status: { type: String, enum: PAYMENT_STATUSES, required: true, default: 'UNPAID' },
    amountDueVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64, immutable: true },
    verifiedReceivedAmountVnd: {
      type: Schema.Types.BigInt,
      required: true,
      default: 0n,
      validate: nonNegativeInt64,
    },
    paymentDueAt: {
      type: Date,
      required: function requireOnlineDeadline(this: { deadlinePolicyVersion?: string }) {
        return this.deadlinePolicyVersion !== 'COD_V1';
      },
      immutable: true,
    },
    verificationEndsAt: {
      type: Date,
      required: function requireOnlineDeadline(this: { deadlinePolicyVersion?: string }) {
        return this.deadlinePolicyVersion !== 'COD_V1';
      },
      immutable: true,
    },
    settlementTiming: { type: String, enum: ['ON_TIME', 'LATE'], default: null },
    codCollectedAt: { type: Date, default: null },
    codCollectedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

paymentSchema.pre('validate', function validateCodPayment() {
  if ((this.deadlinePolicyVersion === 'COD_V1') !== (this.method === 'COD')) {
    this.invalidate('deadlinePolicyVersion', 'Phương thức COD và chính sách hạn phải khớp.');
  }
  if (
    this.deadlinePolicyVersion === 'COD_V1' &&
    (this.paymentDueAt != null || this.verificationEndsAt != null)
  ) {
    this.invalidate('deadlinePolicyVersion', 'Thanh toán COD không có hạn online.');
  }
  if (this.method === 'COD' && this.providerId != null)
    this.invalidate('providerId', 'Thanh toán COD không có provider online.');
});

paymentSchema.index({ orderId: 1 }, { unique: true, name: 'uniq_payment_order' });
paymentSchema.index({ status: 1, updatedAt: -1 }, { name: 'payment_status_updated' });

const Payment = model('Payment', paymentSchema);
export default Payment;
