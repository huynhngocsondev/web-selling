import { Schema, model, type InferSchemaType } from 'mongoose';

const imageSchema = new Schema(
  {
    url: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (value: string) => {
          if (/^\/api\/catalog\/images\/[a-f\d]{24}$/i.test(value)) return true;
          try {
            const url = new URL(value);
            return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
          } catch {
            return false;
          }
        },
        message: 'URL ảnh phải là địa chỉ HTTP(S) hợp lệ.',
      },
    },
    altText: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },
  },
  { _id: false },
);

const specificationSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    value: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
  },
  { _id: false },
);

const productSchema = new Schema(
  {
    colorSamples: {
      type: [
        new Schema(
          {
            value: { type: String, required: true, trim: true, maxlength: 100 },
            hex: { type: String, required: true, match: /^#[0-9A-F]{6}$/ },
          },
          { _id: false },
        ),
      ],
      default: undefined,
    },
    productCode: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      unique: true,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      minlength: 1,
      unique: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
    },
    description: {
      type: String,
      default: '',
    },
    descriptionContent: { type: Schema.Types.Mixed, default: null },
    shortDescription: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    highlights: {
      type: [String],
      default: [],
      validate: {
        validator: (values: string[]) =>
          Array.isArray(values) &&
          values.length <= 6 &&
          values.every(
            (value) => typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= 160,
          ) &&
          new Set(values.map((value) => value.trim())).size === values.length,
        message: 'Điểm nổi bật không hợp lệ.',
      },
    },
    specifications: {
      type: [specificationSchema],
      default: [],
      validate: {
        validator: (values: unknown[]) => Array.isArray(values) && values.length <= 20,
        message: 'Thông số kỹ thuật không hợp lệ.',
      },
    },
    images: {
      type: [imageSchema],
      default: [],
    },
    businessStatus: {
      type: String,
      enum: ['ACTIVE', 'DISCONTINUED'],
      default: 'ACTIVE',
      required: true,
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

productSchema.index({ categoryId: 1, businessStatus: 1 });
productSchema.index({ isArchived: 1, name: 1, _id: 1 });

export type ProductDocument = InferSchemaType<typeof productSchema>;
const Product = model('Product', productSchema);
export default Product;
