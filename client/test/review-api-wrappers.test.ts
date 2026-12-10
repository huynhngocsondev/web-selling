import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AuthApiError,
  createProductReview,
  getAdminReviews,
  getCatalogProduct,
  getCatalogProductReviews,
  getReviewEligibility,
  moderateAdminReview,
  updateProductReview,
} from '../src/api.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const adminItem = {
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

const adminPage = { items: [adminItem], page: 1, pageSize: 20, totalItems: 1, totalPages: 1 };
const reviewSummary = {
  count: 1,
  average: 5,
  distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
  helpfulCount: 0,
  reviewsWithImages: 0,
};
const publicReview = {
  id: 'r1',
  rating: 5,
  title: 'Rất hài lòng',
  content: 'Chất lượng tốt.',
  createdAt: '2026-11-20T08:00:00.000Z',
  reviewerLabel: 'Khách hàng đã mua',
  reviewerName: 'Nguyễn Minh Anh',
  variantAttributes: {},
  helpfulCount: 0,
  images: [],
};

test('admin review wrappers build the query, send CSRF, and fail closed on bad bodies', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  let listBody: unknown = adminPage;
  let moderateBody: unknown = adminItem;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/api/auth/csrf')) return json({ csrfToken: 'c'.repeat(40) });
    if (url.includes('/api/admin/reviews/')) return json(moderateBody);
    if (url.includes('/api/admin/reviews')) return json(listBody);
    throw new Error(`unexpected URL ${url}`);
  }) as typeof fetch;

  try {
    const page = await getAdminReviews({ status: 'PENDING', q: 'ghe', page: 2, limit: 10 });
    assert.equal(page.items[0].id, 'r1');
    assert.match(calls[0].url, /\/api\/admin\/reviews\?status=PENDING&q=ghe&page=2&limit=10$/);

    const updated = await moderateAdminReview('r1', {
      expectedVersion: 2,
      decision: 'APPROVE',
      idempotencyKey: 'key-1',
    });
    assert.equal(updated.status, 'PENDING');
    const csrfCall = calls.find((call) => call.url.endsWith('/api/auth/csrf'));
    assert.ok(csrfCall);
    const moderateCall = calls.find((call) => call.url.includes('/api/admin/reviews/r1/review'));
    assert.ok(moderateCall);
    assert.equal(new Headers(moderateCall.init?.headers).get('X-CSRF-Token'), 'c'.repeat(40));
    assert.equal(JSON.parse(String(moderateCall.init?.body)).decision, 'APPROVE');

    listBody = { ...adminPage, items: [{ ...adminItem, status: 'DEMO' }] };
    await assert.rejects(
      getAdminReviews(),
      (error: unknown) => error instanceof AuthApiError && error.code === 'INVALID_RESPONSE',
    );
    moderateBody = { ...adminItem, id: 'other' };
    await assert.rejects(
      moderateAdminReview('r1', {
        expectedVersion: 2,
        decision: 'REJECT',
        reason: 'không phù hợp',
        idempotencyKey: 'key-2',
      }),
      (error: unknown) => error instanceof AuthApiError && error.code === 'INVALID_RESPONSE',
    );
    await assert.rejects(
      moderateAdminReview('', {
        expectedVersion: 2,
        decision: 'APPROVE',
        idempotencyKey: 'key-4',
      }),
      (error: unknown) => error instanceof AuthApiError && error.code === 'INVALID_INPUT',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('product detail wrapper accepts enrichment beside the product and fails closed without it', async () => {
  const originalFetch = globalThis.fetch;
  const product = {
    id: 'p1',
    name: 'Ghế gỗ',
    productCode: 'CODE-1',
    slug: 'ghe-go',
    categoryId: 'cat-1',
    businessStatus: 'ACTIVE',
    images: [],
    startingPriceVnd: '100000',
    hasPriceRange: false,
    description: 'Mô tả',
    variants: [{ id: 'v1', sku: 'SKU-1', attributes: {}, priceVnd: '100000', isActive: true }],
    shortDescription: 'Ghế gỗ tự nhiên',
    highlights: ['Bền'],
    specifications: [],
  };
  const rootEnrichment = {
    relatedProducts: [],
    bestSellers: [
      {
        productId: 'p2',
        name: 'Bàn',
        slug: 'ban',
        startingPriceVnd: null,
        soldQuantity: '7',
        imageUrl: null,
      },
    ],
    reviewSummary,
  };
  let body: unknown = { product, ...rootEnrichment };

  globalThis.fetch = (async () => json(body)) as typeof fetch;
  try {
    const detail = await getCatalogProduct('ghe-go');
    assert.equal(detail.shortDescription, 'Ghế gỗ tự nhiên');
    assert.equal(detail.bestSellers[0].soldQuantity, '7');
    assert.equal(detail.reviewSummary.average, 5);
    body = { product };
    await assert.rejects(
      getCatalogProduct('ghe-go'),
      (error: unknown) => error instanceof AuthApiError && error.code === 'INVALID_RESPONSE',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer and public review wrappers validate responses before returning', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  let publicBody: unknown = {
    items: [publicReview],
    page: 1,
    pageSize: 5,
    totalItems: 1,
    totalPages: 1,
    summary: reviewSummary,
  };
  let createBody: unknown = {
    id: 'r-new',
    productId: 'p1',
    orderItemId: 'item-1',
    rating: 5,
    title: 'Tốt',
    content: 'Rất hài lòng với sản phẩm.',
    status: 'PENDING',
    reviewerName: 'Nguyễn Minh Anh',
    submittedAt: '2026-11-20T08:00:00.000Z',
    reviewedAt: null,
    rejectionReason: null,
    version: 0,
    productName: 'Ghế gỗ',
    variantAttributes: {},
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/api/auth/csrf')) return json({ csrfToken: 'c'.repeat(40) });
    if (url.includes('/api/customer/reviews')) return json(createBody);
    if (url.includes('/reviews')) return json(publicBody);
    throw new Error(`unexpected URL ${url}`);
  }) as typeof fetch;

  try {
    const page = await getCatalogProductReviews('ghe-go', { rating: 5, page: 1, limit: 5 });
    assert.equal(page.items[0].reviewerLabel, 'Khách hàng đã mua');
    assert.match(calls[0].url, /\/api\/catalog\/products\/ghe-go\/reviews\?rating=5&page=1&limit=5$/);

    const created = await createProductReview({
      orderItemId: 'item-1',
      rating: 5,
      title: 'Tốt',
      content: 'Rất hài lòng với sản phẩm.',
      idempotencyKey: 'create-1',
    });
    assert.equal(created.id, 'r-new');
    const createCall = calls.find((call) => call.url.includes('/api/customer/reviews'));
    assert.ok(createCall);
    assert.equal(new Headers(createCall.init?.headers).get('X-CSRF-Token'), 'c'.repeat(40));

    publicBody = {
      items: [{ ...publicReview, reviewerLabel: 'Khách khác' }],
      page: 1,
      pageSize: 5,
      totalItems: 1,
      totalPages: 1,
      summary: reviewSummary,
    };
    await assert.rejects(
      getCatalogProductReviews('ghe-go'),
      (error: unknown) => error instanceof AuthApiError && error.code === 'INVALID_RESPONSE',
    );
    createBody = { ...createBody, status: 'UNKNOWN' };
    await assert.rejects(
      createProductReview({
        orderItemId: 'item-1',
        rating: 5,
        title: 'Tốt',
        content: 'Rất hài lòng với sản phẩm.',
        idempotencyKey: 'create-2',
      }),
      (error: unknown) => error instanceof AuthApiError && error.code === 'INVALID_RESPONSE',
    );
    await assert.rejects(
      createProductReview({
        orderItemId: 'item-1',
        rating: 0,
        title: 'Tốt',
        content: 'Rất hài lòng với sản phẩm.',
        idempotencyKey: 'create-3',
      }),
      (error: unknown) => error instanceof AuthApiError && error.code === 'INVALID_INPUT',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('review wrappers send the confirmed request bodies and read the confirmed eligibility shape', async () => {
  const originalFetch = globalThis.fetch;
  const productId = '507f1f77bcf86cd799439011';
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const ownReview = {
    id: 'r-new',
    productId,
    orderItemId: 'item-1',
    rating: 4,
    title: '',
    content: 'Chất lượng tốt, giao hàng đúng hẹn.',
    status: 'PENDING',
    reviewerName: 'Nguyễn Minh Anh',
    submittedAt: '2026-11-20T08:00:00.000Z',
    reviewedAt: null,
    rejectionReason: '',
    version: 0,
    productName: 'Ghế gỗ',
    variantAttributes: {},
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/api/auth/csrf')) return json({ csrfToken: 'c'.repeat(40) });
    if (url.includes('/eligibility'))
      return json({
        productId,
        items: [
          {
            orderId: 'order-1',
            orderItemId: 'item-1',
            productId,
            productName: 'Ghế gỗ',
            sku: '',
            orderedQuantity: 1,
            reviewedQuantity: 0,
            remainingReviews: 1,
            variantAttributes: { color: 'Nâu' },
          },
        ],
      });
    if (url.includes('/api/customer/reviews/r-new')) return json(ownReview);
    if (url.includes('/api/customer/reviews')) return json(ownReview);
    if (url.includes('/api/admin/reviews/r1/review')) return json(adminItem);
    throw new Error(`unexpected URL ${url}`);
  }) as typeof fetch;

  try {
    const eligibility = await getReviewEligibility(productId);
    assert.deepEqual(Object.keys(eligibility).sort(), ['items', 'productId']);
    assert.equal(eligibility.items[0].orderId, 'order-1');
    assert.equal(eligibility.items[0].sku, '');

    await createProductReview({
      orderItemId: 'item-1',
      rating: 4,
      content: ownReview.content,
      idempotencyKey: 'create-contract',
    });
    const createCall = calls.find(
      (call) => call.url === '/api/customer/reviews' && call.init?.method === 'POST',
    );
    assert.ok(createCall);
    assert.deepEqual(Object.keys(JSON.parse(String(createCall.init?.body))).sort(), [
      'content',
      'idempotencyKey',
      'orderItemId',
      'rating',
    ]);

    await updateProductReview('r-new', {
      expectedVersion: 0,
      rating: 5,
      content: 'Rất hài lòng với sản phẩm này.',
    });
    const updateCall = calls.find(
      (call) => call.url === '/api/customer/reviews/r-new' && call.init?.method === 'PATCH',
    );
    assert.ok(updateCall);
    assert.deepEqual(Object.keys(JSON.parse(String(updateCall.init?.body))).sort(), [
      'content',
      'expectedVersion',
      'rating',
    ]);

    await moderateAdminReview('r1', {
      expectedVersion: 2,
      decision: 'REJECT',
      reason: 'Không phù hợp',
      idempotencyKey: 'moderate-contract',
    });
    const moderateCall = calls.find((call) => call.url === '/api/admin/reviews/r1/review');
    assert.ok(moderateCall);
    assert.equal(moderateCall.init?.method, 'PATCH');
    assert.deepEqual(Object.keys(JSON.parse(String(moderateCall.init?.body))).sort(), [
      'decision',
      'expectedVersion',
      'idempotencyKey',
      'reason',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
