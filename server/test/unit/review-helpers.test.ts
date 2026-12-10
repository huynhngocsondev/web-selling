import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import { parseProductEnrichmentInput } from '../../src/catalog/catalog-service.js';
import { CatalogError } from '../../src/catalog/errors.js';
import { evaluateReviewEligibility } from '../../src/reviews/review-eligibility.js';
import {
  parseAdminReviewQuery,
  parseCreateReviewInput,
  parseEligibilityProductId,
  parseModerateReviewInput,
  parsePublicReviewQuery,
  parseUpdateReviewInput,
} from '../../src/reviews/review-validation.js';
import { summarizeReviewRatings } from '../../src/reviews/review-summary.js';

const customerId = new Types.ObjectId();
const orderId = new Types.ObjectId();
const orderItemId = new Types.ObjectId();
const variantId = new Types.ObjectId();
const productId = new Types.ObjectId();

function eligibleInput() {
  return {
    order: {
      status: 'COMPLETED',
      deliveredAt: new Date(),
      customerId,
      items: [{ _id: orderItemId, variantId, quantity: 1 }],
    },
    customerId,
    orderItemId,
    variantId,
    orderedQuantity: 1,
    existingReviewCount: 0,
    hasBlockingReturn: false,
    hasDeduction: false,
  };
}

test('review summary counts approved ratings and rounds the average to one decimal', () => {
  assert.deepEqual(summarizeReviewRatings([]), {
    count: 0,
    average: null,
    distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
  });
  const summary = summarizeReviewRatings([5, 4, 4, 1, 99]);
  assert.equal(summary.count, 4);
  assert.equal(summary.average, 3.5);
  assert.deepEqual(summary.distribution, { '1': 1, '2': 0, '3': 0, '4': 2, '5': 1 });
});

test('review eligibility requires a completed delivered owned line and ignores payment status', () => {
  assert.deepEqual(evaluateReviewEligibility(eligibleInput()), { eligible: true });
  assert.equal(
    evaluateReviewEligibility({ ...eligibleInput(), order: { ...eligibleInput().order, status: 'SHIPPING' } })
      .eligible,
    false,
  );
  assert.equal(
    evaluateReviewEligibility({ ...eligibleInput(), order: { ...eligibleInput().order, deliveredAt: null } })
      .eligible,
    false,
  );
  assert.equal(
    evaluateReviewEligibility({ ...eligibleInput(), customerId: new Types.ObjectId() }).eligible,
    false,
  );
  assert.equal(
    evaluateReviewEligibility({ ...eligibleInput(), order: { ...eligibleInput().order, items: [] } })
      .eligible,
    false,
  );
  assert.equal(
    evaluateReviewEligibility({ ...eligibleInput(), existingReviewCount: 1, orderedQuantity: 1 }).eligible,
    false,
  );
  assert.equal(evaluateReviewEligibility({ ...eligibleInput(), hasBlockingReturn: true }).eligible, false);
  assert.equal(evaluateReviewEligibility({ ...eligibleInput(), hasDeduction: true }).eligible, false);
  assert.equal(
    evaluateReviewEligibility({ ...eligibleInput(), order: { ...eligibleInput().order, demoOnly: true } })
      .eligible,
    false,
  );
  assert.equal(
    evaluateReviewEligibility({
      ...eligibleInput(),
      order: { ...eligibleInput().order, simulationProviderId: 'LOCAL_SIMULATOR' },
    }).eligible,
    false,
  );
});

test('review payload parsing rejects untrusted fields, keys, ratings and content', () => {
  const base = {
    orderItemId: orderItemId.toHexString(),
    idempotencyKey: 'review-key-001',
    rating: 5,
    title: '  Đ好书  '.replace('好书', 'Tốt'),
    content: 'Sản phẩm giao đúng mô tả, chất lượng tốt.',
  };
  const parsed = parseCreateReviewInput(base);
  assert.equal(parsed.title, 'ĐTốt');
  assert.equal(parsed.orderId, undefined);
  assert.equal(
    parseCreateReviewInput({ ...base, orderId: orderId.toHexString() }).requestFingerprint,
    parsed.requestFingerprint,
  );
  assert.throws(
    () => parseCreateReviewInput({ ...base, customerId: customerId.toHexString() }),
    CatalogError,
  );
  assert.throws(() => parseCreateReviewInput({ ...base, idempotencyKey: 'short' }), CatalogError);
  assert.throws(() => parseCreateReviewInput({ ...base, rating: 6 }), CatalogError);
  assert.throws(() => parseCreateReviewInput({ ...base, content: 'quá ngắn' }), CatalogError);
  assert.throws(
    () => parseUpdateReviewInput({ rating: 5, title: '', content: base.content, expectedVersion: -1 }),
    CatalogError,
  );
});

test('moderation parses the client decision contract with strict allowed keys and a matching fingerprint', () => {
  const reviewId = orderId.toHexString();
  const actorId = customerId.toHexString();
  const approve = parseModerateReviewInput(
    {
      decision: 'APPROVE',
      expectedVersion: 0,
      idempotencyKey: 'moderate-key-001',
    },
    reviewId,
    actorId,
  );
  assert.equal(approve.status, 'APPROVED');
  assert.equal(approve.rejectionReason, '');
  const reject = parseModerateReviewInput(
    {
      decision: 'REJECT',
      reason: '  Lý do hợp lệ  ',
      expectedVersion: 0,
      idempotencyKey: 'moderate-key-001',
    },
    reviewId,
    actorId,
  );
  assert.equal(reject.status, 'REJECTED');
  assert.equal(reject.rejectionReason, 'Lý do hợp lệ');
  assert.notEqual(approve.requestFingerprint, reject.requestFingerprint);
  assert.throws(
    () =>
      parseModerateReviewInput(
        { status: 'APPROVED', expectedVersion: 0, idempotencyKey: 'moderate-key-001' },
        reviewId,
        actorId,
      ),
    CatalogError,
  );
  assert.throws(
    () =>
      parseModerateReviewInput(
        { decision: 'APPROVED', expectedVersion: 0, idempotencyKey: 'moderate-key-001' },
        reviewId,
        actorId,
      ),
    CatalogError,
  );
  assert.throws(
    () =>
      parseModerateReviewInput(
        { decision: 'REJECT', expectedVersion: 0, idempotencyKey: 'moderate-key-001' },
        reviewId,
        actorId,
      ),
    CatalogError,
  );
  assert.throws(
    () =>
      parseModerateReviewInput(
        {
          decision: 'REJECT',
          rejectionReason: 'Lý do',
          expectedVersion: 0,
          idempotencyKey: 'moderate-key-001',
        },
        reviewId,
        actorId,
      ),
    CatalogError,
  );
  assert.equal(
    parseEligibilityProductId({ productId: productId.toHexString().toUpperCase() }),
    productId.toHexString(),
  );
  assert.throws(() => parseEligibilityProductId({ productId: 'not-an-id' }), CatalogError);
  assert.throws(
    () => parseEligibilityProductId({ productId: productId.toHexString(), extra: 'x' }),
    CatalogError,
  );
});

test('review list queries allow only supported page sizes and filters', () => {
  assert.deepEqual(parsePublicReviewQuery({}), { page: 1, pageSize: 10 });
  assert.equal(parsePublicReviewQuery({ limit: '20', rating: '4' }).rating, 4);
  assert.throws(() => parsePublicReviewQuery({ limit: '50' }), CatalogError);
  assert.throws(() => parsePublicReviewQuery({ rating: '6' }), CatalogError);
  assert.equal(parseAdminReviewQuery({ status: 'APPROVED', q: 'giao nhanh' }).status, 'APPROVED');
  assert.throws(() => parseAdminReviewQuery({ status: 'UNKNOWN' }), CatalogError);
});

test('product enrichment parser enforces limits and unique references', () => {
  const id = productId.toHexString();
  const parsed = parseProductEnrichmentInput({
    shortDescription: '  Mô tả ngắn  ',
    highlights: ['Bền', 'Đẹp'],
    specifications: [{ label: 'Chất liệu', value: 'Gỗ' }],
  });
  assert.equal(parsed.shortDescription, 'Mô tả ngắn');
  assert.deepEqual(parsed.highlights, ['Bền', 'Đẹp']);
  assert.deepEqual(parsed.specifications, [{ label: 'Chất liệu', value: 'Gỗ' }]);
  assert.throws(() => parseProductEnrichmentInput({ highlights: ['a'.repeat(161)] }), CatalogError);
  assert.throws(() => parseProductEnrichmentInput({ highlights: ['Trùng', 'Trùng'] }), CatalogError);
  assert.throws(
    () => parseProductEnrichmentInput({ specifications: [{ label: '', value: 'x' }] }),
    CatalogError,
  );
  assert.throws(() => parseProductEnrichmentInput({ shortDescription: 'x'.repeat(501) }), CatalogError);
});
