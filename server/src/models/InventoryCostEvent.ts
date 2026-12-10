import { Schema, model } from 'mongoose';
import {
  COST_SOURCES,
  guardCostModelInitialization,
  nonnegativeInt64,
  signedInt64,
} from './cost-model-validation.js';

const schema = new Schema(
  {
    sourceKey: { type: String, required: true, trim: true, immutable: true },
    sourceType: { type: String, required: true, trim: true, immutable: true },
    sourceId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    sourceLineId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    /** Set only by a reversal voucher so the reversed cost source stays auditable. */
    reversesSourceType: { type: String, default: null, immutable: true },
    reversesSourceId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    reversesSourceLineId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    eventKind: { type: String, required: true, trim: true, immutable: true },
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true, immutable: true },
    deltaQuantity: { type: Schema.Types.BigInt, required: true, validate: signedInt64, immutable: true },
    deltaCostVnd: { type: Schema.Types.BigInt, default: null, immutable: true },
    onHandAfter: { type: Schema.Types.BigInt, required: true, validate: nonnegativeInt64, immutable: true },
    costState: { type: String, enum: ['KNOWN', 'INCOMPLETE'], required: true, immutable: true },
    costSource: { type: String, enum: COST_SOURCES, default: 'GROUNDED', immutable: true },
    costAfter: { type: Schema.Types.BigInt, default: null, immutable: true },
    effectiveAt: { type: Date, required: true, default: Date.now, immutable: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
    reason: { type: String, trim: true, default: '', immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

guardCostModelInitialization(schema);
schema.index({ sourceKey: 1 }, { unique: true, name: 'uniq_cost_event_source' });
schema.index({ variantId: 1, effectiveAt: -1 }, { name: 'cost_event_variant_date' });
schema.pre('validate', function validateCostEvent() {
  if (this.deltaCostVnd !== null && !signedInt64(this.deltaCostVnd as bigint))
    this.invalidate('deltaCostVnd', 'Chênh lệch giá trị vượt int64.');
  if (this.costState === 'KNOWN') {
    if (!nonnegativeInt64(this.costAfter as bigint))
      this.invalidate('costAfter', 'Giá trị còn lại phải là VND int64.');
    if (this.onHandAfter === 0n && this.costAfter !== 0n)
      this.invalidate('costAfter', 'Kho rỗng có giá trị 0.');
  } else if (this.costAfter !== null || this.onHandAfter === 0n) {
    this.invalidate('costAfter', 'Giá trị thiếu phải là null với tồn dương.');
  }
});

export default model('InventoryCostEvent', schema);
