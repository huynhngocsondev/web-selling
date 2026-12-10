import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const lineSchema = new Schema(
  {
    orderItemId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true, immutable: true },
    sku: { type: String, required: true, immutable: true },
    receivedQty: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: (value: unknown) => typeof value === 'bigint' && value > 0n && value <= MAX_INT64,
    },
    sellableQty: {
      type: Schema.Types.BigInt,
      required: true,
      immutable: true,
      validate: (value: unknown) => typeof value === 'bigint' && value >= 0n && value <= MAX_INT64,
    },
    conditionNote: { type: String, default: '', maxlength: 2000, immutable: true },
    foundLossEventId: { type: Schema.Types.ObjectId, ref: 'BusinessEvent', default: null, immutable: true },
  },
  { _id: false },
);
const schema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    idempotencyKey: { type: String, required: true, immutable: true },
    requestFingerprint: { type: String, required: true, immutable: true, match: /^[a-f\d]{64}$/ },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    receivedAt: { type: Date, required: true, immutable: true },
    inventoryReceiptId: {
      type: Schema.Types.ObjectId,
      ref: 'InventoryReceipt',
      default: null,
      immutable: true,
    },
    lines: {
      type: [lineSchema],
      required: true,
      validate: (lines: unknown[]) => Array.isArray(lines) && lines.length > 0,
    },
  },
  { timestamps: true, versionKey: false },
);
schema.pre('validate', function validateLines() {
  const ids = this.lines.map((line) => String(line.orderItemId));
  if (new Set(ids).size !== ids.length) this.invalidate('lines', 'Dòng nhận hàng bị trùng.');
  for (const line of this.lines)
    if (
      line.sellableQty > line.receivedQty ||
      (line.sellableQty < line.receivedQty && !line.conditionNote.trim())
    )
      this.invalidate('lines', 'Lượng bán được và ghi chú kiểm tra không hợp lệ.');
});
schema.index({ orderId: 1, idempotencyKey: 1 }, { unique: true, name: 'uniq_failed_delivery_return_key' });
schema.index({ orderId: 1, createdAt: -1 }, { name: 'failed_delivery_return_order_history' });
export default model('FailedDeliveryReturn', schema);
