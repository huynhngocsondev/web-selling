import { Schema, model, type InferSchemaType } from 'mongoose';

const imageSchema = new Schema({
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
}, { _id: false });

const productSchema = new Schema({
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
}, { timestamps: true });

productSchema.index({ categoryId: 1, businessStatus: 1 });
productSchema.index({ isArchived: 1, name: 1, _id: 1 });

export type ProductDocument = InferSchemaType<typeof productSchema>;
const Product = model('Product', productSchema);
export default Product;
