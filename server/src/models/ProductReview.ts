import { model, Schema, type InferSchemaType } from 'mongoose';
import { REVIEWER_LABEL, REVIEW_STATUSES } from '../reviews/review-validation.js';

const productReviewSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, immutable: true },
    variantId: { type: Schema.Types.ObjectId, ref: 'Variant', required: true, immutable: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true },
    orderItemId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    reviewSlot: { type: Number, required: true, min: 1, immutable: true, validate: Number.isSafeInteger },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    // Local presentation content is not evidence of a delivered sale or a real customer endorsement.
    origin: {
      type: String,
      enum: ['PURCHASE', 'LOCAL_PRESENTATION'],
      required: true,
      default: 'PURCHASE',
      immutable: true,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      validate: Number.isSafeInteger,
    },
    title: { type: String, default: '', trim: true, maxlength: 120 },
    content: { type: String, required: true, trim: true, minlength: 20, maxlength: 2000 },
    status: { type: String, enum: REVIEW_STATUSES, required: true, default: 'PENDING' },
    reviewerLabel: {
      type: String,
      default: function (this: { origin: string }) {
        return this.origin === 'LOCAL_PRESENTATION' ? 'Ý kiến về thiết kế' : REVIEWER_LABEL;
      },
      immutable: true,
      validate: {
        validator: function (this: { origin: string }, value: string) {
          return this.origin === 'LOCAL_PRESENTATION'
            ? value === 'Ý kiến về thiết kế'
            : value === REVIEWER_LABEL;
        },
        message: 'Nhãn người đánh giá do hệ thống tạo.',
      },
    },
    version: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    rejectionReason: { type: String, default: '', trim: true, maxlength: 1000 },
    submittedAt: { type: Date, required: true, default: Date.now, immutable: true },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
      immutable: true,
    },
    requestFingerprint: { type: String, required: true, match: /^[a-f0-9]{64}$/, immutable: true },
    moderationIdempotencyKey: { type: String, default: null },
    moderationFingerprint: { type: String, default: null },
    variantAttributes: { type: Schema.Types.Mixed, default: {}, immutable: true },
    imageAssetIds: { type: [Schema.Types.ObjectId], default: [] },
    helpfulBy: { type: [Schema.Types.ObjectId], ref: 'User', default: [] },
    helpfulCount: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  },
  { timestamps: true, versionKey: false },
);

// No unique-per-line index: a purchased line with quantity > 1 may receive multiple reviews.
// A line may only use slots 1..quantity; the compound unique index makes the
// per-line cap race-safe (two writers cannot claim the same slot).
productReviewSchema.index(
  { orderItemId: 1, reviewSlot: 1 },
  { unique: true, name: 'uniq_product_review_line_slot' },
);
productReviewSchema.index(
  { customerId: 1, idempotencyKey: 1 },
  { unique: true, name: 'uniq_product_review_customer_idempotency' },
);
productReviewSchema.index(
  { productId: 1, status: 1, createdAt: -1 },
  { name: 'product_review_product_status_created' },
);
productReviewSchema.index({ status: 1, createdAt: -1 }, { name: 'product_review_status_created' });
productReviewSchema.index(
  { productId: 1, status: 1, helpfulCount: -1, createdAt: -1 },
  { name: 'product_review_product_status_helpful' },
);

export type ProductReviewDocument = InferSchemaType<typeof productReviewSchema>;
const ProductReview = model('ProductReview', productReviewSchema);
export default ProductReview;
