import { model, Schema } from 'mongoose';
import { guardCostModelInitialization, positiveInt64 } from './cost-model-validation.js';

const lineSchema = new Schema(
  {
    orderItemId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    quantity: { type: Schema.Types.BigInt, required: true, validate: positiveInt64, immutable: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000, immutable: true },
    evidenceReference: { type: String, required: true, trim: true, maxlength: 1000, immutable: true },
  },
  { _id: false },
);

const schema = new Schema(
  {
    orderId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    idempotencyKey: { type: String, required: true, immutable: true },
    requestFingerprint: { type: String, required: true, immutable: true, match: /^[a-f\d]{64}$/ },
    actorId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    confirmedAt: { type: Date, required: true, immutable: true },
    lines: { type: [lineSchema], required: true, immutable: true },
  },
  { versionKey: false },
);
guardCostModelInitialization(schema);
schema.index({ orderId: 1, idempotencyKey: 1 }, { unique: true, name: 'uniq_delivery_loss_request' });
schema.index({ orderId: 1, confirmedAt: 1 }, { name: 'delivery_loss_order_date' });

export default model('DeliveryLossBatch', schema);
