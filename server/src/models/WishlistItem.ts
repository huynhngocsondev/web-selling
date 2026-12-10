import mongoose, { Schema } from 'mongoose';

export interface WishlistItemRecord {
  customerId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const wishlistItemSchema = new Schema<WishlistItemRecord>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, immutable: true },
  },
  { timestamps: true, versionKey: false },
);

wishlistItemSchema.index(
  { customerId: 1, productId: 1 },
  { unique: true, name: 'uniq_customer_wishlist_product' },
);
wishlistItemSchema.index({ customerId: 1, createdAt: -1, _id: -1 }, { name: 'customer_wishlist_page' });

const WishlistItem =
  mongoose.models.WishlistItem || mongoose.model<WishlistItemRecord>('WishlistItem', wishlistItemSchema);
export default WishlistItem;
