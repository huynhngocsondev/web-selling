import mongoose, { Schema } from 'mongoose';

export interface CustomerRecentlyViewedItem {
  productId: mongoose.Types.ObjectId;
  lastViewedAt: Date;
}

export interface CustomerRecentlyViewedRecord {
  customerId: mongoose.Types.ObjectId;
  items: CustomerRecentlyViewedItem[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const itemSchema = new Schema<CustomerRecentlyViewedItem>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    lastViewedAt: { type: Date, required: true },
  },
  { _id: false },
);

const customerRecentlyViewedSchema = new Schema<CustomerRecentlyViewedRecord>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    items: {
      type: [itemSchema],
      required: true,
      default: [],
      validate: {
        validator: (items: CustomerRecentlyViewedItem[]) =>
          items.length <= 20 && new Set(items.map((item) => String(item.productId))).size === items.length,
        message: 'Recently Viewed phải có tối đa 20 sản phẩm duy nhất.',
      },
    },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

customerRecentlyViewedSchema.index({ customerId: 1 }, { unique: true, name: 'uniq_customer_recent_history' });

const CustomerRecentlyViewed =
  mongoose.models.CustomerRecentlyViewed ||
  mongoose.model<CustomerRecentlyViewedRecord>('CustomerRecentlyViewed', customerRecentlyViewedSchema);
export default CustomerRecentlyViewed;
