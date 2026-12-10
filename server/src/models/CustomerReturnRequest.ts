import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
export const ACTIVE_RETURN_REQUEST_STATUSES = [
  'SUBMITTED',
  'REVIEWING',
  'WAITING_RETURN',
  'INSPECTING',
  'REFUND_PENDING',
] as const;
const RETURN_REQUEST_STATUSES = [...ACTIVE_RETURN_REQUEST_STATUSES, 'COMPLETED', 'REJECTED'] as const;
const RETURN_REASONS = [
  'WRONG_PRODUCT',
  'MISSING_ACCESSORIES',
  'DAMAGED_ON_DELIVERY',
  'DEFECTIVE_PRODUCT',
  'NOT_AS_DESCRIBED',
] as const;
const nonNegative = (value: unknown) => typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;
const positive = (value: unknown) => nonNegative(value) && (value as bigint) > 0n;

const returnLineSchema = new Schema(
  {
    orderItemId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    sku: { type: String, required: true, trim: true, immutable: true },
    orderedQty: { type: Schema.Types.BigInt, required: true, immutable: true, validate: positive },
    requestedQty: { type: Schema.Types.BigInt, required: true, immutable: true, validate: positive },
    approvedQty: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonNegative },
    receivedQty: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonNegative },
    acceptedQty: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonNegative },
    unitPaidVnd: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonNegative },
    linePaidVnd: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonNegative },
    reason: { type: String, enum: RETURN_REASONS, required: true, immutable: true },
    description: { type: String, required: true, trim: true, maxlength: 2000, immutable: true },
    explanation: { type: String, default: '', trim: true, maxlength: 2000, immutable: true },
    visibleDefect: { type: Boolean, default: false, immutable: true },
    evidenceIds: {
      type: [Schema.Types.ObjectId],
      default: [],
      immutable: true,
      validate: (ids: unknown[]) => ids.length <= 5,
    },
    decisionReason: { type: String, default: null, maxlength: 2000 },
    inspectionReason: { type: String, default: null, maxlength: 2000 },
    storeFault: { type: Boolean, default: null },
  },
  { _id: false },
);

const historySchema = new Schema(
  {
    status: { type: String, enum: RETURN_REQUEST_STATUSES, required: true },
    at: { type: Date, required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, default: null, maxlength: 2000 },
  },
  { _id: false },
);

const actionReceiptSchema = new Schema(
  {
    key: { type: String, required: true },
    fingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    status: { type: String, enum: RETURN_REQUEST_STATUSES, required: true },
    version: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const customerReturnRequestSchema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, immutable: true },
    type: {
      type: String,
      enum: ['CANCEL_PAID_BEFORE_SHIPPING', 'RETURN_DELIVERED'],
      required: true,
      immutable: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
      immutable: true,
    },
    requestFingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/, immutable: true },
    reason: { type: String, default: null, trim: true, maxlength: 2000, immutable: true },
    status: { type: String, enum: RETURN_REQUEST_STATUSES, required: true, default: 'SUBMITTED' },
    lines: { type: [returnLineSchema], required: true, default: [] },
    history: { type: [historySchema], required: true, default: [] },
    reviewReceipt: { type: actionReceiptSchema, default: null },
    inspectionReceipt: { type: actionReceiptSchema, default: null },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

customerReturnRequestSchema.pre('validate', function validateRequestLines() {
  if (this.type === 'RETURN_DELIVERED' && this.lines.length === 0)
    this.invalidate('lines', 'Yêu cầu trả hàng cần ít nhất một dòng.');
  if (this.type === 'CANCEL_PAID_BEFORE_SHIPPING' && !this.reason?.trim())
    this.invalidate('reason', 'Yêu cầu hủy cần có lý do.');
  const seen = new Set<string>();
  for (const [index, line] of this.lines.entries()) {
    const id = String(line.orderItemId);
    if (seen.has(id)) this.invalidate(`lines.${index}.orderItemId`, 'Dòng đơn hàng bị trùng.');
    seen.add(id);
    if (
      [line.acceptedQty, line.receivedQty, line.approvedQty, line.requestedQty].every(
        (value) => typeof value === 'bigint',
      ) &&
      (line.acceptedQty > line.receivedQty ||
        line.receivedQty > line.approvedQty ||
        line.approvedQty > line.requestedQty)
    ) {
      this.invalidate(
        `lines.${index}`,
        'Số lượng nhận và được chấp nhận phải nằm trong số lượng được duyệt.',
      );
    }
    if (
      typeof line.orderedQty === 'bigint' &&
      typeof line.requestedQty === 'bigint' &&
      line.requestedQty > line.orderedQty
    ) {
      this.invalidate(`lines.${index}.requestedQty`, 'Số lượng yêu cầu vượt số lượng dòng đơn.');
    }
  }
});

customerReturnRequestSchema.index(
  { orderId: 1 },
  {
    unique: true,
    name: 'uniq_active_customer_return_order',
    partialFilterExpression: { status: { $in: [...ACTIVE_RETURN_REQUEST_STATUSES] } },
  },
);
customerReturnRequestSchema.index(
  { orderId: 1, customerId: 1, idempotencyKey: 1 },
  { unique: true, name: 'uniq_customer_return_idempotency' },
);
customerReturnRequestSchema.index({ customerId: 1, createdAt: -1 }, { name: 'customer_return_history' });
customerReturnRequestSchema.index({ status: 1, createdAt: -1 }, { name: 'customer_return_admin_queue' });

const CustomerReturnRequest = model('CustomerReturnRequest', customerReturnRequestSchema);
export default CustomerReturnRequest;
