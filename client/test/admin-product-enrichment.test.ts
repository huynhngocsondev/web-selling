import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AuthApiError,
  getAdminCatalogProduct,
  getAdminCatalogProducts,
  isAdminCatalogProduct,
  saveAdminProduct,
} from '../src/api.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const legacyProduct = {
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
    },
  ],
};

const enrichment = {
  shortDescription: 'Ghế gỗ tự nhiên',
  highlights: ['Gỗ sồi', 'Bền đẹp'],
  specifications: [{ label: 'Chất liệu', value: 'Gỗ sồi' }],
};

test('admin product guard accepts old records but rejects malformed enrichment', () => {
  assert.equal(isAdminCatalogProduct(legacyProduct), true);
  assert.equal(isAdminCatalogProduct({ ...legacyProduct, ...enrichment }), true);
  assert.equal(isAdminCatalogProduct({ ...legacyProduct, ...enrichment, shortDescription: 5 }), false);
  assert.equal(isAdminCatalogProduct({ ...legacyProduct, highlights: ['Gỗ', 1] }), false);
  assert.equal(isAdminCatalogProduct({ ...legacyProduct, specifications: [{ label: 'Chất liệu' }] }), false);
  assert.equal(isAdminCatalogProduct({ ...legacyProduct, businessStatus: 'UNKNOWN' }), false);
});

test('admin product wrappers normalize missing enrichment and preserve real values', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const enriched = { ...legacyProduct, ...enrichment };
  const legacyPage = {
    items: [legacyProduct, enriched],
    page: 1,
    pageSize: 20,
    totalItems: 2,
    totalPages: 1,
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/api/auth/csrf')) return json({ csrfToken: 'c'.repeat(40) });
    if (url.includes('/api/admin/catalog/products/p1')) return json({ product: enriched });
    if (url === '/api/admin/catalog/products' && init?.method === 'POST')
      return json({ product: legacyProduct });
    if (url === '/api/admin/catalog/products') return json(legacyPage);
    throw new Error(`unexpected URL ${url}`);
  }) as typeof fetch;

  try {
    const detail = await getAdminCatalogProduct('p1');
    assert.equal(detail.shortDescription, enrichment.shortDescription);
    assert.deepEqual(detail.highlights, enrichment.highlights);
    assert.deepEqual(detail.specifications, enrichment.specifications);

    const page = await getAdminCatalogProducts();
    assert.equal(page.items.length, 2);
    assert.equal(page.items[0].shortDescription, '');
    assert.deepEqual(page.items[0].highlights, []);
    assert.deepEqual(page.items[0].specifications, []);
    assert.equal(page.items[1].shortDescription, enrichment.shortDescription);

    const saved = await saveAdminProduct({ name: 'Ghế gỗ' });
    assert.equal(saved.shortDescription, '');
    const saveCall = calls.find(
      (call) => call.url === '/api/admin/catalog/products' && call.init?.method === 'POST',
    );
    assert.ok(saveCall);
    assert.equal(new Headers(saveCall.init?.headers).get('X-CSRF-Token'), 'c'.repeat(40));

    globalThis.fetch = (async () =>
      json({ product: { ...enriched, highlights: 'not-an-array' } })) as typeof fetch;
    await assert.rejects(
      getAdminCatalogProduct('p1'),
      (error: unknown) => error instanceof AuthApiError && error.code === 'INVALID_RESPONSE',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
