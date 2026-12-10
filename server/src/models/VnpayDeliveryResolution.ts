import { model, Schema } from 'mongoose';
import { guardCostModelInitialization, nonnegativeInt64, positiveInt64 } from './cost-model-validation.js';

const STATUSES = ['PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED', 'RECONCILIATION_REQUIRED'] as const;

const lineSchema = new Schema(
  {
    orderItemId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    orderedQty: { type: Schema.Types.BigInt, required: true, immutable: true, validate: positiveInt64 },
    deliveredQty: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonnegativeInt64 },
    failedQty: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonnegativeInt64 },
    unitPaidVnd: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonnegativeInt64 },
    deliveredSalesVnd: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: nonnegativeInt64,
    },
    goodsRefundVnd: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: nonnegativeInt64,
    },
    storeFault: { type: Boolean, required: true, immutable: true },
    evidenceReference: { type: String, required: true, trim: true, maxlength: 1000, immutable: true },
  },
  { _id: false },
);

/**
 * ADMIN minute and refund obligation for a VNPAY PAID/SHIPPING order whose
 * goods were recovered. Created before the terminal order status; it never
 * implies that money has already been transferred.
 */
const schema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, immutable: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    adminId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
      immutable: true,
    },
    fingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/, immutable: true },
    mode: { type: String, enum: ['PARTIAL', 'ALL_FAILED'], required: true, immutable: true },
    orderTerminalStatus: { type: String, enum: ['COMPLETED', 'CANCELLED'], required: true, immutable: true },
    lines: { type: [lineSchema], required: true, default: [] },
    goodsRefundVnd: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: nonnegativeInt64,
    },
    shippingRefundVnd: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: nonnegativeInt64,
    },
    shippingAdjustmentReason: { type: String, default: null, maxlength: 1000, immutable: true },
    originalTargetVnd: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: positiveInt64,
    },
    amountTransferredVnd: {
      type: Schema.Types.BigInt,
      required: true,
      default: 0n,
      validate: nonnegativeInt64,
    },
    overTargetVnd: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonnegativeInt64 },
    transferEventIds: { type: [Schema.Types.ObjectId], ref: 'PaymentEvent', required: true, default: [] },
    status: { type: String, enum: STATUSES, required: true, default: 'PENDING' },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

schema.pre('validate', function validateVnpayResolution() {
  const ids = this.lines.map((line) => String(line.orderItemId));
  if (ids.length === 0 || new Set(ids).size !== ids.length)
    this.invalidate('lines', 'Biên bản cần các dòng không trùng.');
  if (this.originalTargetVnd !== this.goodsRefundVnd + this.shippingRefundVnd) {
    this.invalidate('originalTargetVnd', 'Tổng nghĩa vụ không khớp tiền hàng và phí giao.');
  }
  if (this.amountTransferredVnd > this.originalTargetVnd || this.overTargetVnd !== 0n) {
    this.invalidate('amountTransferredVnd', 'Khoản đã hoàn không vượt quá mục tiêu biên bản.');
  }
  const expected: (typeof STATUSES)[number] =
    this.amountTransferredVnd === 0n
      ? 'PENDING'
      : this.amountTransferredVnd >= this.originalTargetVnd
        ? 'REFUNDED'
        : 'PARTIALLY_REFUNDED';
  if (this.status !== expected) this.invalidate('status', 'Trạng thái nghĩa vụ không khớp chứng từ.');
});

schema.index({ orderId: 1 }, { unique: true, name: 'uniq_vnpay_delivery_resolution_order' });
schema.index({ orderId: 1, idempotencyKey: 1 }, { unique: true, name: 'uniq_vnpay_delivery_resolution_key' });
schema.index({ paymentId: 1 }, { name: 'vnpay_delivery_resolution_payment' });
schema.index({ customerId: 1, createdAt: -1 }, { name: 'vnpay_delivery_resolution_customer' });

guardCostModelInitialization(schema);
const VnpayDeliveryResolution = model('VnpayDeliveryResolution', schema);
export default VnpayDeliveryResolution;
