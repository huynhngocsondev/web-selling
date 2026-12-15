import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import ProductReview from '../../src/models/ProductReview.js';
import { mayShowLocalPresentationReviews, publicReviewDto } from '../../src/reviews/review-service.js';

const id = () => new Types.ObjectId();
const base = () => ({
  productId: id(),
  variantId: id(),
  orderId: id(),
  orderItemId: id(),
  customerId: id(),
  reviewSlot: 1,
  rating: 4,
  content: 'Các đường nét của sản phẩm trông gọn gàng và dễ phối.',
  idempotencyKey: 'test-review-identity-01',
  requestFingerprint: 'a'.repeat(64),
});

test('presentation feedback cannot acquire the verified purchase label', async () => {
  const presentation = new ProductReview({
    ...base(),
    origin: 'LOCAL_PRESENTATION',
    reviewerLabel: 'Ý kiến về thiết kế',
  });
  await assert.doesNotReject(presentation.validate());
  await assert.rejects(
    new ProductReview({
      ...base(),
      origin: 'LOCAL_PRESENTATION',
      reviewerLabel: 'Khách hàng đã mua',
    }).validate(),
    /Nhãn người đánh giá/,
  );
  await assert.rejects(
    new ProductReview({ ...base(), origin: 'PURCHASE', reviewerLabel: 'Ý kiến về thiết kế' }).validate(),
    /Nhãn người đánh giá/,
  );
  assert.equal(new ProductReview(base()).reviewerLabel, 'Khách hàng đã mua');
});

test('public DTO identifies reused catalog images', () => {
  const picture = id();
  const review = new ProductReview({
    ...base(),
    origin: 'LOCAL_PRESENTATION',
    reviewerLabel: 'Ý kiến về thiết kế',
    imageAssetIds: [picture],
    createdAt: new Date(),
  });
  const dto = publicReviewDto(review.toObject(), 'Người xem nội thất');
  assert.equal(dto.reviewerLabel, 'Ý kiến về thiết kế');
  assert.equal(dto.imageSource, 'CATALOG');
  assert.deepEqual(dto.images, [`/api/catalog/images/${picture}`]);
});

test('presentation feedback visibility stays inside the exact development loopback DB', () => {
  const target = {
    nodeEnv: 'development',
    databaseName: 'furniture_dev',
    host: '127.0.0.1',
    port: 27017,
  };
  assert.equal(mayShowLocalPresentationReviews(target), true);
  assert.equal(mayShowLocalPresentationReviews({ ...target, nodeEnv: 'production' }), false);
  assert.equal(mayShowLocalPresentationReviews({ ...target, databaseName: 'furniture_test' }), false);
  assert.equal(mayShowLocalPresentationReviews({ ...target, host: 'db.example.com' }), false);
  assert.equal(mayShowLocalPresentationReviews({ ...target, port: 27018 }), false);
});
