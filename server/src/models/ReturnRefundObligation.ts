import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const nonNegative = (value: unknown) => typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;

const allocationSchema = new Schema(
  {
    orderItemId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    quantity: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: (value: unknown) => nonNegative(value) && (value as bigint) > 0n,
    },
    amountVnd: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonNegative },
  },
  { _id: false },
);

/** A separate customer-return obligation; legacy RefundCase remains unchanged. */
const returnRefundObligationSchema = new Schema(
  {
    requestId: { type: Schema.Types.ObjectId, ref: 'CustomerReturnRequest', required: true, immutable: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, immutable: true },
    targetAmountVnd: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: (value: unknown) => nonNegative(value) && (value as bigint) > 0n,
    },
    shippingAmountVnd: {
      type: Schema.Types.BigInt,
      required: true,
      default: 0n,
      immutable: true,
      validate: nonNegative,
    },
    shippingAdjustmentReason: { type: String, default: null, trim: true, maxlength: 2000, immutable: true },
    shippingAdjustmentBy: { type: Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
    shippingAdjustmentAt: { type: Date, default: null, immutable: true },
    amountRefundedVnd: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonNegative },
    refundEventIds: { type: [Schema.Types.ObjectId], ref: 'PaymentEvent', required: true, default: [] },
    refundConfirmedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    refundedAt: { type: Date, default: null },
    lines: { type: [allocationSchema], required: true, default: [] },
    status: {
      type: String,
      enum: ['PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'],
      required: true,
      default: 'PENDING',
    },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

returnRefundObligationSchema.pre('validate', function validateAmounts() {
  if (
    Boolean(this.shippingAdjustmentReason) !== Boolean(this.shippingAdjustmentBy) ||
    Boolean(this.shippingAdjustmentBy) !== Boolean(this.shippingAdjustmentAt)
  ) {
    this.invalidate(
      'shippingAdjustmentReason',
      'Điều chỉnh phí giao cần lý do, người thực hiện và thời điểm.',
    );
  }
  if (typeof this.amountRefundedVnd === 'bigint' && typeof this.targetAmountVnd === 'bigint') {
    if (this.amountRefundedVnd > this.targetAmountVnd)
      this.invalidate('amountRefundedVnd', 'Số tiền đã hoàn vượt nghĩa vụ.');
    if (this.amountRefundedVnd > 0n && this.refundEventIds.length === 0)
      this.invalidate('refundEventIds', 'Khoản hoàn đã ghi nhận phải có sự kiện xác nhận.');
    if (this.status === 'PENDING' && this.amountRefundedVnd !== 0n)
      this.invalidate('status', 'Nghĩa vụ đang chờ chưa có khoản hoàn được xác nhận.');
    if (
      this.status === 'REFUNDED' &&
      (this.amountRefundedVnd !== this.targetAmountVnd || !this.refundConfirmedBy || !this.refundedAt)
    )
      this.invalidate('status', 'Chỉ hoàn tất khi đã hoàn đủ và có xác nhận.');
    if (
      this.status === 'PARTIALLY_REFUNDED' &&
      (this.amountRefundedVnd <= 0n || this.amountRefundedVnd >= this.targetAmountVnd)
    ) {
      this.invalidate('status', 'Hoàn một phần phải lớn hơn 0 và chưa đủ mục tiêu.');
    }
  }
  const lineIds = this.lines.map((line) => String(line.orderItemId));
  if (new Set(lineIds).size !== lineIds.length)
    this.invalidate('lines', 'Không được phân bổ trùng dòng đơn hàng.');
  if (
    typeof this.shippingAmountVnd === 'bigint' &&
    this.lines.every((line) => typeof line.amountVnd === 'bigint')
  ) {
    const total = this.lines.reduce((sum, line) => sum + line.amountVnd, this.shippingAmountVnd);
    if (total > MAX_INT64 || total !== this.targetAmountVnd)
      this.invalidate('targetAmountVnd', 'Tổng hoàn không khớp các dòng và phí giao.');
  }
});

returnRefundObligationSchema.index({ requestId: 1 }, { unique: true, name: 'uniq_return_refund_request' });
returnRefundObligationSchema.index({ orderId: 1, createdAt: -1 }, { name: 'return_refund_order_history' });
returnRefundObligationSchema.index({ paymentId: 1 }, { name: 'return_refund_payment' });

const ReturnRefundObligation = model('ReturnRefundObligation', returnRefundObligationSchema);
export default ReturnRefundObligation;
