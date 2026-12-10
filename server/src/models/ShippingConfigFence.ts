import { model, Schema } from 'mongoose';

const shippingConfigFenceSchema = new Schema(
  {
    _id: { type: String, required: true },
    revision: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    lastCheckoutOrderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    updatedAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);

const ShippingConfigFence = model('ShippingConfigFence', shippingConfigFenceSchema);
export default ShippingConfigFence;
