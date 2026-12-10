import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatProductCode,
  normalizeProductSlug,
  productSlugCandidate,
  slugifyProductName,
} from '../../src/catalog/product-identifiers.js';

test('product slug suggestion transliterates Vietnamese and normalizes separators', () => {
  assert.equal(slugifyProductName('Tủ gỗ Đà Lạt'), 'tu-go-da-lat');
  assert.equal(slugifyProductName('  Bàn---Ăn & Ghế  '), 'ban-an-ghe');
});

test('manual product slugs validate and suffix candidates stay within the index limit', () => {
  assert.equal(normalizeProductSlug('tu-go-soi'), 'tu-go-soi');
  assert.throws(() => normalizeProductSlug('Tủ gỗ'), /Slug chỉ được gồm/);
  assert.equal(productSlugCandidate('tu-go', 1), 'tu-go');
  assert.equal(productSlugCandidate('tu-go', 2), 'tu-go-2');
  assert.equal(productSlugCandidate('x'.repeat(160), 12), `${'x'.repeat(157)}-12`);
});

test('product code uses SP prefix with six-digit minimum and rejects invalid counter values', () => {
  assert.equal(formatProductCode(1), 'SP000001');
  assert.equal(formatProductCode(123), 'SP000123');
  assert.equal(formatProductCode(1_000_000), 'SP1000000');
  assert.throws(() => formatProductCode(0), /Không thể cấp thêm mã sản phẩm/);
});
