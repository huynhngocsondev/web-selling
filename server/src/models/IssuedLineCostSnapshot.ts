import { Schema, model } from 'mongoose';
import {
  COST_SOURCES,
  guardCostModelInitialization,
  nonnegativeInt64,
  positiveInt64,
} from './cost-model-validation.js';

const schema = new Schema(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'InventoryIssue', required: true, immutable: true },
    issueLineId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null, immutable: true },
    orderItemId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true, immutable: true },
    quantity: { type: Schema.Types.BigInt, required: true, validate: positiveInt64, immutable: true },
    allocatedCostVnd: { type: Schema.Types.BigInt, default: null, immutable: true },
    costState: { type: String, enum: ['KNOWN', 'INCOMPLETE'], required: true, immutable: true },
    costSource: { type: String, enum: COST_SOURCES, default: 'GROUNDED', immutable: true },
    allocationVersion: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: Number.isSafeInteger,
      immutable: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

guardCostModelInitialization(schema);
schema.index({ issueLineId: 1 }, { unique: true, name: 'uniq_issued_line_cost' });
schema.index({ orderId: 1, orderItemId: 1 }, { name: 'issued_line_order_item_cost' });
schema.pre('validate', function validateIssueCost() {
  if (this.costState === 'KNOWN' && !nonnegativeInt64(this.allocatedCostVnd as bigint)) {
    this.invalidate('allocatedCostVnd', 'Giá vốn đã biết phải là VND int64.');
  }
  if (this.costState === 'INCOMPLETE' && this.allocatedCostVnd !== null) {
    this.invalidate('allocatedCostVnd', 'Giá vốn chưa biết phải là null.');
  }
});

export default model('IssuedLineCostSnapshot', schema);
