import { model, Schema } from 'mongoose';

const productImageAssetSchema = new Schema(
  {
    storageKey: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
    imageBytes: { type: Buffer, select: false, immutable: true },
    storageState: {
      type: String,
      enum: ['WRITING', 'READY', 'ATTACHED', 'DELETING'],
      required: true,
      default: 'WRITING',
    },
    contentType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
      required: true,
      immutable: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
      max: 5 * 1024 * 1024,
      validate: Number.isSafeInteger,
      immutable: true,
    },
  },
  { timestamps: true, versionKey: false },
);

productImageAssetSchema.index({ storageKey: 1 }, { unique: true, name: 'uniq_product_image_storage_key' });
productImageAssetSchema.index({ storageState: 1, createdAt: 1 }, { name: 'product_image_orphan_cleanup' });

const ProductImageAsset = model('ProductImageAsset', productImageAssetSchema);
export default ProductImageAsset;
