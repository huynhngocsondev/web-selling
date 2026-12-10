import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chunkForCarousel,
  clampCarouselPage,
  pageSizeForWidth,
} from '../src/catalog/product-carousel.ts';

test('page size follows desktop, tablet and mobile breakpoints', () => {
  assert.equal(pageSizeForWidth(1280), 4);
  assert.equal(pageSizeForWidth(1024), 4);
  assert.equal(pageSizeForWidth(768), 3);
  assert.equal(pageSizeForWidth(640), 3);
  assert.equal(pageSizeForWidth(360), 2);
  assert.equal(pageSizeForWidth(320), 1);
});

test('items are split into non-empty pages without gaps or duplicates', () => {
  const pages = chunkForCarousel(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'], 4);
  assert.deepEqual(pages, [['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h'], ['i']]);
  assert.equal(pages.flat().length, 9);
  assert.equal(new Set(pages.flat()).size, 9);
  assert.deepEqual(chunkForCarousel([], 4), []);
  assert.deepEqual(chunkForCarousel(['a', 'b', 'c', 'd'], 4), [['a', 'b', 'c', 'd']]);
});

test('page navigation never lands on an empty page', () => {
  assert.equal(clampCarouselPage(-1, 3), 0);
  assert.equal(clampCarouselPage(1, 3), 1);
  assert.equal(clampCarouselPage(9, 3), 2);
  assert.equal(clampCarouselPage(0, 0), 0);
  assert.equal(clampCarouselPage(Number.NaN, 2), 0);
});
