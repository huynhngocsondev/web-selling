import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAdminReviewItem,
  isAdminReviewPage,
  isCatalogProductDetail,
  isCatalogProductReview,
  isCatalogProductReviewPage,
  isCustomerReview,
  isProductReviewSummary,
  isReviewEligibility,
} from '../src/api.ts';

const summary = {
  count: 2,
  average: 4.5,
  distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 },
  helpfulCount: 1,
  reviewsWithImages: 0,
};

const product = {
  id: 'p1',
  name: 'Ghế gỗ',
  productCode: 'CODE-1',
  slug: 'ghe-go',
  categoryId: 'cat-1',
  businessStatus: 'ACTIVE',
  images: [{ url: '/api/catalog/images/ghe', altText: 'Ghế gỗ' }],
  startingPriceVnd: '100000',
  hasPriceRange: false,
  description: 'Mô tả dài',
  variants: [
    {
      id: 'v1',
      sku: 'SKU-1',
      attributes: {},
      priceVnd: '100000',
      isActive: true,
      availability: 'AVAILABLE',
    },
  ],
};

function detail() {
  return {
    ...product,
    shortDescription: 'Mô tả ngắn',
    highlights: ['Gỗ tự nhiên'],
    specifications: [{ label: 'Chất liệu', value: 'Gỗ sồi' }],
    relatedProducts: [],
    bestSellers: [
      {
        productId: 'p2',
        name: 'Bàn ăn',
        slug: 'ban-an',
        startingPriceVnd: '200000',
        soldQuantity: 7,
        imageUrl: null,
      },
    ],
    reviewSummary: summary,
  };
}

const review = {
  id: 'r1',
  rating: 5,
  title: 'Rất hài lòng',
  content: 'Giao hàng đúng hẹn, chất lượng tốt.',
  createdAt: '2026-11-20T08:00:00.000Z',
  reviewerLabel: 'Khách hàng đã mua',
  reviewerName: 'Nguyễn Minh Anh',
  variantAttributes: { color: 'Nâu' },
  helpfulCount: 0,
  images: [],
};

test('product review summary requires a real average only when reviews exist', () => {
  assert.equal(isProductReviewSummary(summary), true);
  assert.equal(
    isProductReviewSummary({
      count: 0,
      average: null,
      distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      helpfulCount: 0,
      reviewsWithImages: 0,
    }),
    true,
  );
  assert.equal(isProductReviewSummary({ ...summary, count: 3 }), false);
  assert.equal(isProductReviewSummary({ ...summary, average: null }), false);
  assert.equal(
    isProductReviewSummary({
      count: 1,
      average: 5,
      distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    }),
    false,
  );
  assert.equal(
    isProductReviewSummary({ ...summary, distribution: { ...summary.distribution, 6: 0 } }),
    false,
  );
});

test('public review cards accept a real reviewer name with the fixed purchase label', () => {
  assert.equal(isCatalogProductReview(review), true);
  assert.equal(
    isCatalogProductReview({ ...review, reviewerLabel: 'Ý kiến về thiết kế', imageSource: 'CATALOG' }),
    true,
  );
  assert.equal(isCatalogProductReview({ ...review, imageSource: 'UNKNOWN' }), false);
  assert.equal(isCatalogProductReview({ ...review, reviewerLabel: 'Khách ẩn danh' }), false);
  assert.equal(isCatalogProductReview({ ...review, reviewerName: 'Trần Hoàng Nam' }), true);
  assert.equal(isCatalogProductReview({ ...review, reviewerName: '' }), false);
  assert.equal(isCatalogProductReview({ ...review, rating: 0 }), false);
  assert.equal(isCatalogProductReview({ ...review, createdAt: 'not-a-date' }), false);
  assert.equal(isCatalogProductReview({ ...review, variantAttributes: { color: 3 } }), false);
});

test('review page validates both its items and its summary', () => {
  const page = {
    items: [review],
    page: 1,
    pageSize: 5,
    totalItems: 1,
    totalPages: 1,
    summary: {
      count: 1,
      average: 5,
      distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
      helpfulCount: 0,
      reviewsWithImages: 0,
    },
  };
  assert.equal(isCatalogProductReviewPage(page), true);
  assert.equal(isCatalogProductReviewPage({ ...page, summary: { ...summary, count: -1 } }), false);
  assert.equal(isCatalogProductReviewPage({ ...page, items: [{ ...review, rating: 6 }] }), false);
  assert.equal(isCatalogProductReviewPage({ ...page, page: -1 }), false);
});

test('detail validator requires every expanded field without loosening the base product', () => {
  assert.equal(isCatalogProductDetail(detail()), true);
  assert.equal(isCatalogProductDetail(product), false);
  assert.equal(isCatalogProductDetail({ ...detail(), highlights: [''] }), false);
  assert.equal(isCatalogProductDetail({ ...detail(), specifications: [{ label: '', value: 'x' }] }), false);
  assert.equal(
    isCatalogProductDetail({ ...detail(), bestSellers: [{ ...detail().bestSellers[0], soldQuantity: -1 }] }),
    false,
  );
  assert.equal(isCatalogProductDetail({ ...detail(), relatedProducts: [{ id: 'x' }] }), false);
  assert.equal(isCatalogProductDetail({ ...detail(), reviewSummary: summary }), true);
});

test('customer review and eligibility guards reject unsafe values', () => {
  const own = {
    id: 'r1',
    productId: 'p1',
    orderItemId: 'item-1',
    rating: 4,
    title: 'Ổn',
    content: 'Sản phẩm ổn, giao nhanh.',
    status: 'PENDING',
    reviewerName: 'Nguyễn Minh Anh',
    submittedAt: '2026-11-20T08:00:00.000Z',
    reviewedAt: null,
    rejectionReason: null,
    version: 0,
    productName: 'Ghế gỗ',
    variantAttributes: { color: 'Nâu' },
  };
  assert.equal(isCustomerReview(own), true);
  assert.equal(isCustomerReview({ ...own, status: 'UNKNOWN' }), false);
  assert.equal(isCustomerReview({ ...own, version: -1 }), false);

  const eligibility = {
    productId: 'p1',
    items: [
      {
        orderId: 'order-1',
        orderItemId: 'item-1',
        productId: 'p1',
        productName: 'Ghế gỗ',
        sku: 'SKU-1',
        orderedQuantity: 2,
        reviewedQuantity: 0,
        remainingReviews: 2,
        variantAttributes: {},
      },
    ],
  };
  assert.equal(isReviewEligibility(eligibility), true);
  assert.equal(isReviewEligibility({ ...eligibility, productId: undefined }), false);
  assert.equal(isReviewEligibility({ ...eligibility, items: [{ ...eligibility.items[0], sku: '' }] }), true);
  assert.equal(
    isReviewEligibility({ ...eligibility, items: [{ ...eligibility.items[0], orderId: undefined }] }),
    false,
  );
  assert.equal(isReviewEligibility({ ...eligibility, items: [{ ...eligibility.items[0], sku: 1 }] }), false);
  assert.equal(
    isReviewEligibility({ ...eligibility, items: [{ ...eligibility.items[0], remainingReviews: 0 }] }),
    false,
  );
});

test('admin moderation DTOs require the documented audit fields and paging', () => {
  const item = {
    id: 'r1',
    productId: 'p1',
    productName: 'Ghế gỗ',
    rating: 4,
    title: 'Tốt',
    content: 'Dùng ổn.',
    status: 'PENDING',
    reviewerLabel: 'Khách hàng đã mua',
    reviewerName: 'Nguyễn Minh Anh',
    version: 2,
    submittedAt: '2026-11-20T08:00:00.000Z',
    reviewedAt: null,
    rejectionReason: '',
    sku: 'SKU-1',
  };
  assert.equal(isAdminReviewItem(item), true);
  assert.equal(isAdminReviewItem({ ...item, sku: '' }), true);
  assert.equal(isAdminReviewItem({ ...item, reviewerName: '' }), false);
  assert.equal(isAdminReviewItem({ ...item, status: 'DEMO' }), false);
  assert.equal(isAdminReviewItem({ ...item, reviewedAt: 'yesterday' }), false);
  assert.equal(isAdminReviewItem({ ...item, rejectionReason: null }), true);
  assert.equal(isAdminReviewItem({ ...item, version: 1.5 }), false);

  const page = { items: [item], page: 1, pageSize: 20, totalItems: 1, totalPages: 1 };
  assert.equal(isAdminReviewPage(page), true);
  assert.equal(isAdminReviewPage({ ...page, items: [{ ...item, rating: 0 }] }), false);
  assert.equal(isAdminReviewPage({ ...page, totalPages: -1 }), false);
});
