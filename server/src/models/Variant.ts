import { Schema, model, type InferSchemaType } from 'mongoose';

const variantSchema = new Schema({
  productId: {
    type: Schema.Types.ObjectId,
    ref: 'Product',
    required: true,
    index: true,
  },
  sku: {
    type: String,
    required: true,
    trim: true,
    minlength: 1,
    unique: true,
  },
  attributes: {
    type: Map,
    of: { type: String, trim: true, minlength: 1 },
    default: {},
  },
  shippingGroupId: {
    type: Schema.Types.ObjectId,
    ref: 'ShippingGroup',
    default: null,
  },
  priceVnd: {
    type: Schema.Types.BigInt,
    required: true,
    validate: {
      validator: (value: bigint) => value >= 0n,
      message: 'Giá không được âm.',
    },
  },
  isActive: {
    type: Boolean,
    default: true,
  },
}, { timestamps: true });

variantSchema.index({ productId: 1, isActive: 1 });

export type VariantDocument = InferSchemaType<typeof variantSchema>;
const Variant = model('Variant', variantSchema);
export default Variant;
