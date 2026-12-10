import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const nonNegative = (value: unknown) => typeof value === 'bigint' && value >= 0n && value <= MAX_INT64;

const lineSchema = new Schema(
  {
    orderItemId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    variantId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    skuSnapshot: { type: String, required: true, trim: true, immutable: true },
    receivedQty: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonNegative },
    sellableQty: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonNegative },
    unsellableQty: { type: Schema.Types.BigInt, required: true, immutable: true, validate: nonNegative },
    note: { type: String, default: '', trim: true, maxlength: 1000, immutable: true },
  },
  { _id: false },
);

const schema = new Schema(
  {
    requestId: { type: Schema.Types.ObjectId, ref: 'CustomerReturnRequest', required: true, immutable: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    receiptId: { type: Schema.Types.ObjectId, ref: 'InventoryReceipt', default: null, immutable: true },
    fingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/, immutable: true },
    lines: { type: [lineSchema], required: true, immutable: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    handledAt: { type: Date, required: true, immutable: true },
  },
  { timestamps: true, versionKey: false },
);

schema.pre('validate', function validateHandling() {
  const ids = new Set<string>();
  let total = 0n;
  for (const [index, line] of this.lines.entries()) {
    const id = String(line.orderItemId);
    if (ids.has(id)) this.invalidate(`lines.${index}.orderItemId`, 'Dòng hàng bị trùng.');
    ids.add(id);
    if (line.receivedQty !== line.sellableQty + line.unsellableQty)
      this.invalidate(`lines.${index}`, 'Số lượng bán được và không bán được phải bằng lượng thực nhận.');
    total += line.receivedQty;
  }
  if (this.lines.length === 0 || total === 0n)
    this.invalidate('lines', 'Cần ghi nhận ít nhất một sản phẩm thực nhận.');
});

schema.index({ requestId: 1 }, { unique: true, name: 'uniq_return_inventory_handling_request' });
schema.index({ orderId: 1, handledAt: -1 }, { name: 'return_inventory_handling_order_date' });

const ReturnInventoryHandling = model('ReturnInventoryHandling', schema);
export default ReturnInventoryHandling;
