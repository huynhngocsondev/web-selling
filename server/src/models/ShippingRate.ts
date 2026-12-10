import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const shippingRateSchema = new Schema(
  {
    localityId: { type: Schema.Types.ObjectId, ref: 'AdministrativeLocality', required: true },
    baseFeeVnd: {
      type: Schema.Types.BigInt,
      required: true,
      validate: {
        validator: (value: unknown) => typeof value === 'bigint' && value >= 0n && value <= MAX_INT64,
        message: 'Phí nền phải là VND int64 không âm.',
      },
    },
    isServed: { type: Boolean, required: true },
    demoOnly: { type: Boolean, required: true, default: false, immutable: true },
    revision: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

shippingRateSchema.index({ localityId: 1 }, { unique: true, name: 'uniq_shipping_rate_locality' });
const ShippingRate = model('ShippingRate', shippingRateSchema);
export default ShippingRate;
