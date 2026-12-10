import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProductSeoPlan, sanitizeSeoText } from '../src/catalog/product-seo.ts';

const base = {
  name: 'Ghế gỗ Sồi',
  slug: 'ghe-go-soi',
  description: 'Mô tả dài cho sản phẩm.',
  shortDescription: 'Ghế gỗ tự nhiên, phù hợp phòng khách.',
  imageUrl: '/api/catalog/images/ghe',
  startingPriceVnd: '1500000',
  hasPriceRange: true,
};

function jsonLd(plan: ReturnType<typeof buildProductSeoPlan>, type: string): Record<string, unknown> | null {
  for (const raw of plan.structuredData) {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed['@type'] === type) return parsed;
  }
  return null;
}

test('SEO plan publishes sanitized title, description, canonical and Open Graph tags', () => {
  const plan = buildProductSeoPlan(
    {
      ...base,
      name: '<script>Ghế</script>  gỗ   Sồi',
      shortDescription: '  Ghế <b>gỗ</b>  tự nhiên  ',
    },
    'https://example.test',
  );

  assert.equal(plan.title, 'Ghế gỗ Sồi | Nội thất');
  assert.equal(plan.description, 'Ghế gỗ tự nhiên');
  assert.equal(plan.canonical, 'https://example.test/products/ghe-go-soi');
  assert.equal(plan.openGraph.url, plan.canonical);
  assert.equal(plan.openGraph.image, 'https://example.test/api/catalog/images/ghe');
  assert.equal(jsonLd(plan, 'BreadcrumbList') !== null, true);
  assert.equal(
    plan.structuredData.some((raw) => raw.includes('<')),
    false,
  );
  assert.equal(sanitizeSeoText('  a   b  ', 10), 'a b');
});

test('offers prefer the selected variant and fall back to the real starting price', () => {
  const withVariant = buildProductSeoPlan(
    {
      ...base,
      selectedVariant: { sku: 'SKU-9', priceVnd: '2200000' },
    },
    'https://example.test',
  );
  const product = jsonLd(withVariant, 'Product');
  const offer = product?.offers as Record<string, unknown>;
  assert.equal(offer.price, '2200000');
  assert.equal(offer.sku, 'SKU-9');
  assert.equal('lowPrice' in offer, false);

  const range = jsonLd(buildProductSeoPlan(base, 'https://example.test'), 'Product');
  assert.equal((range?.offers as Record<string, unknown>).lowPrice, '1500000');
  const single = jsonLd(
    buildProductSeoPlan({ ...base, hasPriceRange: false }, 'https://example.test'),
    'Product',
  );
  assert.equal((single?.offers as Record<string, unknown>).price, '1500000');

  const noPrice = jsonLd(
    buildProductSeoPlan({ ...base, startingPriceVnd: null }, 'https://example.test'),
    'Product',
  );
  assert.equal(noPrice?.offers, undefined);
});

test('aggregateRating is emitted only for a real count and a real average', () => {
  const rated = buildProductSeoPlan(
    {
      ...base,
      reviewSummary: { count: 3, average: 4.5 },
    },
    'https://example.test',
  );
  const aggregate = jsonLd(rated, 'Product')?.aggregateRating as Record<string, unknown>;
  assert.equal(aggregate.ratingValue, 4.5);
  assert.equal(aggregate.reviewCount, 3);

  for (const summary of [
    { count: 0, average: null },
    { count: 0, average: 5 },
    { count: 3, average: null },
  ]) {
    const plan = buildProductSeoPlan({ ...base, reviewSummary: summary }, 'https://example.test');
    assert.equal(jsonLd(plan, 'Product')?.aggregateRating, undefined);
  }
});
