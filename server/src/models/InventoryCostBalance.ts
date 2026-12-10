import { Schema, model } from 'mongoose';
import { COST_SOURCES, guardCostModelInitialization, nonnegativeInt64 } from './cost-model-validation.js';

const schema = new Schema(
  {
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true, immutable: true },
    onHandQuantitySnapshot: { type: Schema.Types.BigInt, required: true, validate: nonnegativeInt64 },
    costState: { type: String, enum: ['KNOWN', 'INCOMPLETE'], required: true },
    onHandCostVnd: { type: Schema.Types.BigInt, default: null },
    costSource: { type: String, enum: COST_SOURCES, default: 'GROUNDED', immutable: true },
    version: { type: Number, required: true, min: 0, default: 0, validate: Number.isSafeInteger },
    lastEventId: { type: Schema.Types.ObjectId, ref: 'InventoryCostEvent', default: null },
  },
  { timestamps: true, versionKey: false },
);

guardCostModelInitialization(schema);
schema.index({ variantId: 1 }, { unique: true, name: 'uniq_cost_balance_variant' });
schema.pre('validate', function validateCostBalance() {
  if (this.costState === 'KNOWN') {
    if (!nonnegativeInt64(this.onHandCostVnd as bigint))
      this.invalidate('onHandCostVnd', 'Giá trị tồn phải là VND int64 không âm.');
    if (this.onHandQuantitySnapshot === 0n && this.onHandCostVnd !== 0n)
      this.invalidate('onHandCostVnd', 'Kho rỗng có giá trị 0.');
  } else if (this.onHandCostVnd !== null || this.onHandQuantitySnapshot === 0n) {
    this.invalidate('onHandCostVnd', 'Tồn chưa biết giá phải có lượng dương và giá trị null.');
  }
  if (this.costState === 'INCOMPLETE' && this.costSource === 'ESTIMATED') {
    this.invalidate('costSource', 'Tồn thiếu giá không thể gắn nguồn giá ước tính.');
  }
});

export default model('InventoryCostBalance', schema);
