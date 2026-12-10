import { Schema, model, type InferSchemaType } from 'mongoose';

const variantImageSchema = new Schema(
  {
    url: { type: String, required: true, trim: true },
    altText: { type: String, required: true, trim: true, minlength: 1 },
  },
  { _id: false },
);

const variantSchema = new Schema(
  {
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
    attributeLabels: {
      type: Map,
      of: { type: String, trim: true, minlength: 1 },
      default: {},
    },
    image: {
      type: variantImageSchema,
      default: null,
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
    isArchived: { type: Boolean, default: false, required: true },
    lastArchivedAt: { type: Date, default: null },
    lastArchivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lastRestoredAt: { type: Date, default: null },
    lastRestoredBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lifecycleVersion: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger, required: true },
  },
  { timestamps: true },
);

variantSchema.index({ productId: 1, isActive: 1 });
variantSchema.index({ isArchived: 1, sku: 1, _id: 1 });

export type VariantDocument = InferSchemaType<typeof variantSchema>;
const Variant = model('Variant', variantSchema);
export default Variant;
