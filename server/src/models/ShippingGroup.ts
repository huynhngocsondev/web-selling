import { model, Schema } from 'mongoose';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const shippingGroupSchema = new Schema(
  {
    code: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: null },
    perUnitSurchargeVnd: {
      type: Schema.Types.BigInt,
      required: true,
      validate: {
        validator: (value: unknown) => typeof value === 'bigint' && value >= 0n && value <= MAX_INT64,
        message: 'Phụ phí phải là VND int64 không âm.',
      },
    },
    isActive: { type: Boolean, required: true },
    demoOnly: { type: Boolean, default: false, immutable: true },
    revision: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

shippingGroupSchema.index({ code: 1 }, { unique: true, name: 'uniq_shipping_group_code' });
const ShippingGroup = model('ShippingGroup', shippingGroupSchema);
export default ShippingGroup;
