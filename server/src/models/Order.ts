import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const LEGACY_PAYMENT_WINDOW_MS = 5 * 60 * 1000;
const PAYMENT_DUE_WINDOW_MS = 15 * 60 * 1000;
const VERIFICATION_GRACE_MS = 5 * 60 * 1000;
const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPING',
  'COMPLETED',
  'CANCELLED',
] as const;

function nonNegativeInt64(value: unknown): boolean {
  return typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;
}

function positiveInt64(value: unknown): boolean {
  return typeof value === 'bigint' && value > 0n && value <= MAX_INT64;
}

const shippingGroupSnapshotSchema = new Schema(
  {
    groupCode: { type: String, required: true },
    groupName: { type: String, required: true },
    perUnitSurchargeVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    quantityCharged: { type: Schema.Types.BigInt, required: true, validate: positiveInt64 },
    surchargeTotalVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
  },
  { _id: false },
);

const orderItemSchema = new Schema(
  {
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true },
    productName: { type: String, required: true, trim: true },
    sku: { type: String, required: true, trim: true },
    attributes: { type: Schema.Types.Mixed, required: true, default: {} },
    unitPriceVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    quantity: { type: Schema.Types.BigInt, required: true, validate: positiveInt64 },
    lineTotalVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    shippingGroupSnapshot: { type: shippingGroupSnapshotSchema, required: true },
  },
  { _id: true },
);

const shippingAddressSchema = new Schema(
  {
    recipientName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    streetAddress: { type: String, required: true, trim: true },
    wardCode: { type: String, required: false, match: /^\d{5}$/ },
    wardName: { type: String, required: false, trim: true, maxlength: 100 },
    localityId: { type: Schema.Types.ObjectId, required: true },
    localityCode: { type: String, required: true },
    localityName: { type: String, required: true },
    catalogVersionId: { type: Schema.Types.ObjectId, required: true },
  },
  { _id: false },
);

const shippingRateSnapshotSchema = new Schema(
  {
    localityId: { type: Schema.Types.ObjectId, required: true },
    localityCode: { type: String, required: true },
    localityName: { type: String, required: true },
    catalogVersionId: { type: Schema.Types.ObjectId, required: true },
    baseFeeVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    groupSurchargeVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    totalShippingFeeVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    rateRevision: { type: Number, required: true, min: 0 },
    groupRevisions: { type: [Schema.Types.Mixed], required: true, default: [] },
    assignmentRevisions: { type: [Schema.Types.Mixed], required: true, default: [] },
  },
  { _id: false },
);

const statusHistorySchema = new Schema(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    at: { type: Date, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reason: { type: String, default: null },
  },
  { _id: false },
);

const deliveryFailureActionSchema = new Schema(
  {
    key: { type: String, required: true },
    fingerprint: { type: String, required: true },
    reason: { type: String, required: true, maxlength: 2000 },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    orderCode: { type: String, required: true, trim: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    idempotencyKey: { type: String, required: true, trim: true },
    requestFingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/i },
    items: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: (items: unknown[]) => Array.isArray(items) && items.length > 0,
        message: 'Order phải có ít nhất một dòng.',
      },
    },
    shippingAddress: { type: shippingAddressSchema, required: true },
    subtotalVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    shippingFeeVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    discountVnd: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonNegativeInt64 },
    voucherId: { type: Schema.Types.ObjectId, ref: 'Voucher', default: null },
    voucherCode: { type: String, default: null, trim: true },
    voucherType: { type: String, enum: ['PERCENTAGE', 'FIXED_AMOUNT'], default: null },
    voucherValue: { type: Schema.Types.Mixed, default: null },
    voucherApplicability: { type: String, enum: ['ALL', 'CATEGORY', 'PRODUCT', 'MIXED'], default: null },
    voucherAppliedLines: {
      type: [
        new Schema(
          {
            orderItemId: { type: Schema.Types.ObjectId, required: true },
            productId: { type: Schema.Types.ObjectId, default: null },
            quantity: { type: Schema.Types.BigInt, required: true, validate: positiveInt64 },
            eligibleSubtotalVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
            discountAllocationVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    totalVnd: { type: Schema.Types.BigInt, required: true, validate: nonNegativeInt64 },
    shippingRateSnapshot: { type: shippingRateSnapshotSchema, required: true },
    status: { type: String, enum: ORDER_STATUSES, required: true, default: 'PENDING_PAYMENT' },
    demoOnly: { type: Boolean, required: true, default: false, immutable: true },
    createdAt: { type: Date, required: true },
    deadlinePolicyVersion: { type: String, enum: ['008_V1', 'COD_V1'], required: false, immutable: true },
    simulationProviderId: { type: String, enum: ['LOCAL_SIMULATOR'], default: null, immutable: true },
    paymentExpiresAt: {
      type: Date,
      required: function requireLegacyExpiry(this: { deadlinePolicyVersion?: string }) {
        return this.deadlinePolicyVersion !== '008_V1' && this.deadlinePolicyVersion !== 'COD_V1';
      },
    },
    paymentDueAt: {
      type: Date,
      required: function requireV1PaymentDueAt(this: { deadlinePolicyVersion?: string }) {
        return this.deadlinePolicyVersion === '008_V1';
      },
      immutable: true,
    },
    verificationEndsAt: {
      type: Date,
      required: function requireV1VerificationEnd(this: { deadlinePolicyVersion?: string }) {
        return this.deadlinePolicyVersion === '008_V1';
      },
      immutable: true,
    },
    cancelReason: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
    deliveryFailureAction: { type: deliveryFailureActionSchema, default: null },
    deliveredAt: { type: Date, default: null },
    statusHistory: { type: [statusHistorySchema], required: true, default: [] },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

orderSchema.index({ orderCode: 1 }, { unique: true, name: 'uniq_order_code' });
orderSchema.index(
  { customerId: 1, idempotencyKey: 1 },
  { unique: true, name: 'uniq_order_customer_idempotency' },
);
orderSchema.index({ customerId: 1, createdAt: -1 }, { name: 'order_customer_created' });
orderSchema.index({ status: 1, paymentExpiresAt: 1 }, { name: 'order_expiry_scan' });
orderSchema.index(
  { status: 1, verificationEndsAt: 1 },
  { name: 'order_v1_verification_expiry_scan', partialFilterExpression: { deadlinePolicyVersion: '008_V1' } },
);

orderSchema.pre('validate', function validateOrderInvariants() {
  if (this.deadlinePolicyVersion === '008_V1') {
    const createdAtMs = this.createdAt instanceof Date ? this.createdAt.getTime() : Number.NaN;
    const expectedPaymentDueAt = createdAtMs + PAYMENT_DUE_WINDOW_MS;
    const expectedVerificationEndsAt = expectedPaymentDueAt + VERIFICATION_GRACE_MS;
    if (
      !Number.isFinite(createdAtMs) ||
      !(this.paymentDueAt instanceof Date) ||
      this.paymentDueAt.getTime() !== expectedPaymentDueAt
    ) {
      this.invalidate('paymentDueAt', 'Hạn thanh toán phải đúng 15 phút từ lúc tạo đơn.');
    }
    if (
      !(this.verificationEndsAt instanceof Date) ||
      this.verificationEndsAt.getTime() !== expectedVerificationEndsAt
    ) {
      this.invalidate('verificationEndsAt', 'Hạn xác minh phải đúng 5 phút sau hạn thanh toán.');
    }
    if (this.paymentExpiresAt != null) {
      this.invalidate('paymentExpiresAt', 'Order 008_V1 không dùng deadline legacy paymentExpiresAt.');
    }
  } else if (this.deadlinePolicyVersion === 'COD_V1') {
    if (this.paymentExpiresAt != null || this.paymentDueAt != null || this.verificationEndsAt != null) {
      this.invalidate('deadlinePolicyVersion', 'Đơn COD không có hạn thanh toán online.');
    }
    if (this.status === 'PENDING_PAYMENT') this.invalidate('status', 'Đơn COD được xác nhận khi đặt.');
    if (this.simulationProviderId != null)
      this.invalidate('simulationProviderId', 'Đơn COD không dùng nhà cung cấp mô phỏng.');
  } else if (
    !this.createdAt ||
    !this.paymentExpiresAt ||
    this.paymentExpiresAt.getTime() !== this.createdAt.getTime() + LEGACY_PAYMENT_WINDOW_MS
  ) {
    this.invalidate('paymentExpiresAt', 'Hạn legacy 007 phải giữ đúng giá trị năm phút đã lưu.');
  } else if (this.paymentDueAt != null || this.verificationEndsAt != null) {
    this.invalidate('deadlinePolicyVersion', 'Legacy order không được gán deadline 008_V1.');
  }
  const hasLineTotals = this.items.every((item) => typeof item.lineTotalVnd === 'bigint');
  let hasShippingLineTotals = true;
  let shippingLineSurcharge = 0n;
  for (const [index, item] of this.items.entries()) {
    if (
      typeof item.unitPriceVnd === 'bigint' &&
      typeof item.quantity === 'bigint' &&
      typeof item.lineTotalVnd === 'bigint'
    ) {
      const expectedLineTotal = item.unitPriceVnd * item.quantity;
      if (expectedLineTotal > MAX_INT64 || item.lineTotalVnd !== expectedLineTotal) {
        this.invalidate(
          `items.${index}.lineTotalVnd`,
          'Thành tiền phải bằng đơn giá nhân số lượng trong giới hạn int64.',
        );
      }
    }
    const shippingGroup = item.shippingGroupSnapshot;
    if (
      shippingGroup &&
      typeof shippingGroup.perUnitSurchargeVnd === 'bigint' &&
      typeof shippingGroup.quantityCharged === 'bigint' &&
      typeof shippingGroup.surchargeTotalVnd === 'bigint'
    ) {
      const expectedSurcharge = shippingGroup.perUnitSurchargeVnd * shippingGroup.quantityCharged;
      if (
        shippingGroup.quantityCharged !== item.quantity ||
        expectedSurcharge > MAX_INT64 ||
        shippingGroup.surchargeTotalVnd !== expectedSurcharge
      ) {
        this.invalidate(
          `items.${index}.shippingGroupSnapshot.surchargeTotalVnd`,
          'Phụ phí dòng không khớp nhóm hoặc số lượng.',
        );
      }
      shippingLineSurcharge += shippingGroup.surchargeTotalVnd;
    } else {
      hasShippingLineTotals = false;
    }
  }
  if (hasLineTotals) {
    const lineSubtotal = this.items.reduce((sum, item) => sum + item.lineTotalVnd, 0n);
    if (lineSubtotal > MAX_INT64) this.invalidate('subtotalVnd', 'Tổng tiền hàng vượt giới hạn int64.');
    if (lineSubtotal !== this.subtotalVnd)
      this.invalidate('subtotalVnd', 'Tổng tiền hàng phải khớp các dòng đơn.');
  }
  const rateSnapshot = this.shippingRateSnapshot;
  if (rateSnapshot) {
    if (this.shippingFeeVnd !== rateSnapshot.totalShippingFeeVnd) {
      this.invalidate('shippingFeeVnd', 'Phí giao hàng phải khớp snapshot cấu hình.');
    }
    if (
      typeof rateSnapshot.baseFeeVnd === 'bigint' &&
      typeof rateSnapshot.groupSurchargeVnd === 'bigint' &&
      typeof rateSnapshot.totalShippingFeeVnd === 'bigint'
    ) {
      const expectedFee = rateSnapshot.baseFeeVnd + rateSnapshot.groupSurchargeVnd;
      if (expectedFee > MAX_INT64 || rateSnapshot.totalShippingFeeVnd !== expectedFee) {
        this.invalidate(
          'shippingRateSnapshot.totalShippingFeeVnd',
          'Phí giao hàng phải bằng phí nền cộng phụ phí nhóm.',
        );
      }
    }
    if (hasShippingLineTotals && shippingLineSurcharge !== rateSnapshot.groupSurchargeVnd) {
      this.invalidate(
        'shippingRateSnapshot.groupSurchargeVnd',
        'Phụ phí nhóm phải bằng tổng phụ phí các dòng.',
      );
    }
  }
  if (
    typeof this.totalVnd === 'bigint' &&
    typeof this.subtotalVnd === 'bigint' &&
    typeof this.shippingFeeVnd === 'bigint' &&
    typeof this.discountVnd === 'bigint' &&
    (this.totalVnd !== this.subtotalVnd + this.shippingFeeVnd - this.discountVnd ||
      this.discountVnd > this.subtotalVnd + this.shippingFeeVnd ||
      this.totalVnd > MAX_INT64)
  ) {
    this.invalidate('totalVnd', 'Tổng thanh toán không hợp lệ hoặc vượt giới hạn int64.');
  }
});

const Order = model('Order', orderSchema);
export default Order;
