import { Schema, model } from 'mongoose';
import {
  COST_SOURCES,
  evidence,
  guardCostModelInitialization,
  nonnegativeInt64,
} from './cost-model-validation.js';

const schema = new Schema(
  {
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true, immutable: true },
    onHandSnapshot: {
      type: Schema.Types.BigInt,
      required: true,
      validate: nonnegativeInt64,
      immutable: true,
    },
    reservedSnapshot: {
      type: Schema.Types.BigInt,
      required: true,
      validate: nonnegativeInt64,
      immutable: true,
    },
    declaredTotalCostVnd: {
      type: Schema.Types.BigInt,
      required: true,
      validate: nonnegativeInt64,
      immutable: true,
    },
    costSource: { type: String, enum: COST_SOURCES, default: 'GROUNDED', required: true, immutable: true },
    includesPricedReceipts: { type: Boolean, required: true, immutable: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000, immutable: true },
    sourceNote: { type: String, required: true, trim: true, maxlength: 1000, immutable: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    postedAt: { type: Date, required: true, default: Date.now, immutable: true },
    operationKey: { type: String, required: true, trim: true, immutable: true },
    payloadFingerprint: { type: String, required: true, immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

guardCostModelInitialization(schema);
schema.index({ operationKey: 1 }, { unique: true, name: 'uniq_cost_valuation_operation' });
schema.index({ variantId: 1, postedAt: -1 }, { name: 'cost_valuation_variant_date' });
schema.pre('validate', function validateValuation() {
  if (this.includesPricedReceipts !== (this.costSource === 'GROUNDED')) {
    this.invalidate(
      'includesPricedReceipts',
      this.costSource === 'GROUNDED'
        ? 'Giá có căn cứ phải gồm phiếu nhập có giá.'
        : 'Giá ước tính không được gắn với phiếu nhập có giá.',
    );
  }
  if (this.reservedSnapshot > this.onHandSnapshot)
    this.invalidate('reservedSnapshot', 'Giữ hàng không thể vượt tồn.');
  if (!evidence(this.reason)) this.invalidate('reason', 'Cần lý do khai báo giá.');
  if (!evidence(this.sourceNote)) this.invalidate('sourceNote', 'Cần chứng từ nguồn.');
});

export default model('CostValuationDeclaration', schema);
