import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCatalogListSearch,
  clearCatalogListSearch,
  readCatalogArchiveType,
  readCatalogArchiveView,
} from '../src/catalog/admin/catalog-lifecycle-query.js';
import { suggestProductSlug } from '../src/catalog/admin/product-slug.js';

test('catalog list filter remains draft until submit applies it and resets page', () => {
  const applied = new URLSearchParams('view=archived&archiveType=sku&q=old&page=4&limit=10');
  const draft = '  new sku  ';
  assert.equal(applied.get('q'), 'old');
  assert.equal(applied.get('page'), '4');

  const submitted = applyCatalogListSearch(applied, draft);
  assert.equal(readCatalogArchiveView(submitted), 'archived');
  assert.equal(readCatalogArchiveType(submitted), 'sku');
  assert.equal(submitted.get('q'), 'new sku');
  assert.equal(submitted.has('page'), false);
  assert.equal(applied.get('q'), 'old');
  assert.equal(applied.get('page'), '4');
});

test('clearing a submitted query preserves archived tab and page-size context', () => {
  const cleared = clearCatalogListSearch(
    new URLSearchParams('view=archived&archiveType=product&q=chair&page=9&limit=20'),
  );
  assert.equal(readCatalogArchiveView(cleared), 'archived');
  assert.equal(readCatalogArchiveType(cleared), 'product');
  assert.equal(cleared.has('q'), false);
  assert.equal(cleared.has('page'), false);
  assert.equal(cleared.get('limit'), '20');
});

test('product slug suggestion transliterates Vietnamese and normalizes separators', () => {
  assert.equal(suggestProductSlug('Tủ gỗ Đà Lạt'), 'tu-go-da-lat');
  assert.equal(suggestProductSlug('  Bàn---Ăn & Ghế  '), 'ban-an-ghe');
});

test('product slug suggestion stays within the server length limit', () => {
  const slug = suggestProductSlug('A'.repeat(180));
  assert.equal(slug.length, 160);
  assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});
