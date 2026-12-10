import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import Product from '../../src/models/Product.js';
import ProductReview from '../../src/models/ProductReview.js';

function reviewInput() {
  return {
    productId: new Types.ObjectId(),
    variantId: new Types.ObjectId(),
    orderId: new Types.ObjectId(),
    orderItemId: new Types.ObjectId(),
    reviewSlot: 1,
    customerId: new Types.ObjectId(),
    rating: 4,
    title: 'Giao hàng đúng hẹn',
    content: 'Sản phẩm đúng như mô tả, giao hàng đúng hẹn và đóng gói chắc chắn.',
    status: 'PENDING',
    idempotencyKey: 'review-key-001',
    requestFingerprint: 'a'.repeat(64),
  };
}

function productInput() {
  return {
    productCode: 'REVIEW-TEST-001',
    slug: 'review-test-product',
    categoryId: new Types.ObjectId(),
    name: 'Sản phẩm kiểm tra đánh giá',
  };
}

test('ProductReview validates rating, content, status and server-generated reviewer label', async () => {
  await new ProductReview(reviewInput()).validate();
  await assert.rejects(new ProductReview({ ...reviewInput(), rating: 6 }).validate());
  await assert.rejects(new ProductReview({ ...reviewInput(), rating: 2.5 }).validate());
  await assert.rejects(new ProductReview({ ...reviewInput(), content: 'Ngắn quá' }).validate());
  await assert.rejects(new ProductReview({ ...reviewInput(), status: 'UNKNOWN' }).validate());
  await assert.rejects(new ProductReview({ ...reviewInput(), reviewerLabel: 'Khách khác' }).validate());
  assert.equal(new ProductReview(reviewInput()).reviewerLabel, 'Khách hàng đã mua');
});

test('ProductReview declares unique line/replay indexes and moderation audit fields', () => {
  const indexes = ProductReview.schema.indexes();
  // Multiple reviews per purchased line are allowed up to the ordered quantity, so orderItemId is not unique.
  assert.ok(
    indexes.some(
      ([keys, options]) => keys.orderItemId === 1 && keys.reviewSlot === 1 && options.unique === true,
    ),
  );
  assert.ok(
    indexes.some(
      ([keys, options]) => keys.customerId === 1 && keys.idempotencyKey === 1 && options.unique === true,
    ),
  );
  assert.ok(indexes.some(([keys]) => keys.productId === 1 && keys.status === 1 && keys.createdAt === -1));
  const review = new ProductReview(reviewInput());
  assert.equal(review.version, 0);
  assert.equal(review.reviewedAt, null);
  assert.equal(review.reviewedBy, null);
});

test('Product enrichment fields validate length, uniqueness and reference count', async () => {
  await new Product({
    ...productInput(),
    shortDescription: 'Mô tả ngắn',
    highlights: ['Bền', 'Đẹp'],
    specifications: [{ label: 'Chất liệu', value: 'Gỗ' }],
  }).validate();
  await assert.rejects(new Product({ ...productInput(), shortDescription: 'x'.repeat(501) }).validate());
  await assert.rejects(new Product({ ...productInput(), highlights: Array(7).fill('Điểm') }).validate());
  await assert.rejects(new Product({ ...productInput(), highlights: ['Trùng', 'Trùng'] }).validate());
  await assert.rejects(
    new Product({ ...productInput(), specifications: [{ label: '', value: 'x' }] }).validate(),
  );
  const legacy = new Product(productInput());
  assert.equal(legacy.shortDescription, '');
  assert.deepEqual(legacy.highlights, []);
  assert.deepEqual(legacy.specifications, []);
});
