import { Schema, model } from 'mongoose';

const adjustmentLineSchema = new Schema({
  variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true },
  skuSnapshot: { type: String, required: true, trim: true },
  quantity: {
    type: Schema.Types.BigInt,
    required: true,
    validate: { validator: (value: bigint) => value > 0n, message: 'Độ lớn điều chỉnh phải lớn hơn 0.' },
  },
  direction: { type: String, enum: ['INCREASE', 'DECREASE'], required: true },
  physicalGoodsConfirmed: { type: Boolean, default: false },
});

const inventoryAdjustmentSchema = new Schema(
  {
    adjustmentCode: { type: String, required: true, trim: true },
    kind: { type: String, enum: ['COUNT_ADJUSTMENT', 'REVERSAL'], required: true },
    status: { type: String, enum: ['DRAFT', 'POSTED', 'CANCELLED'], required: true, default: 'DRAFT' },
    reason: { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 },
    sourceVoucherId: { type: Schema.Types.ObjectId, default: null },
    sourceLineId: { type: Schema.Types.ObjectId, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    postedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    postedAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, default: null },
    lines: { type: [adjustmentLineSchema], required: true, default: [] },
  },
  { timestamps: true },
);

inventoryAdjustmentSchema.index(
  { adjustmentCode: 1 },
  { unique: true, name: 'uniq_inventory_adjustment_code' },
);
inventoryAdjustmentSchema.index({ status: 1, updatedAt: -1 }, { name: 'inventory_adjustment_status_date' });
inventoryAdjustmentSchema.index(
  { sourceVoucherId: 1, sourceLineId: 1 },
  {
    unique: true,
    name: 'uniq_inventory_reversal_source_line',
    partialFilterExpression: { kind: 'REVERSAL', status: 'POSTED' },
  },
);

inventoryAdjustmentSchema.pre('validate', function validateAdjustment() {
  if (!this.lines.length) this.invalidate('lines', 'Phiếu phải có ít nhất một dòng SKU.');
  if (this.kind === 'REVERSAL' && (!this.sourceVoucherId || !this.sourceLineId)) {
    this.invalidate('sourceVoucherId', 'Phiếu đảo phải tham chiếu đúng phiếu và dòng nguồn.');
  }
  if (this.kind === 'COUNT_ADJUSTMENT' && (this.sourceVoucherId || this.sourceLineId)) {
    this.invalidate('sourceVoucherId', 'Phiếu kiểm kê không được giả làm phiếu đảo.');
  }
  if (this.status === 'POSTED' && (!this.postedBy || !this.postedAt)) {
    this.invalidate('postedBy', 'Phiếu đã ghi sổ phải có người và thời điểm ghi sổ.');
  }
  if (this.status === 'CANCELLED' && (!this.cancelledBy || !this.cancelledAt)) {
    this.invalidate('cancelledBy', 'Phiếu đã hủy phải có người và thời điểm hủy.');
  }
});

const InventoryAdjustment = model('InventoryAdjustment', inventoryAdjustmentSchema);
export default InventoryAdjustment;
