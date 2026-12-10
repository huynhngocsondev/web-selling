import { model, Schema } from 'mongoose';
import { guardCostModelInitialization, nonnegativeInt64 } from './cost-model-validation.js';

const operationSchema = new Schema(
  {
    key: { type: String, required: true },
    fingerprint: { type: String, required: true },
    version: { type: Number, required: true },
    eventId: { type: Schema.Types.ObjectId, default: null },
  },
  { _id: false },
);

/** Administrative sale classification, not a payment or stock movement. */
const schema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    orderItemId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    currentAmountVnd: { type: Schema.Types.BigInt, required: true, default: 0n, validate: nonnegativeInt64 },
    classification: { type: String, enum: ['SALES_DEDUCTION', 'NOT_DEDUCTION'], required: true },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    evidenceReference: { type: String, required: true, trim: true, maxlength: 1000 },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    decidedAt: { type: Date, required: true },
    lastEventId: { type: Schema.Types.ObjectId, ref: 'BusinessEvent', default: null },
    operations: { type: [operationSchema], required: true, default: [] },
  },
  { timestamps: true, versionKey: false },
);

guardCostModelInitialization(schema);
schema.index({ orderId: 1, orderItemId: 1 }, { unique: true, name: 'uniq_sale_deduction_line_decision' });
export default model('SalesDeductionDecision', schema);
