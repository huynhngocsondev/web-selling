import assert from 'node:assert/strict';
import test from 'node:test';
import { compareDisplayedPrices, minimumDisplayedPrice } from '../../src/catalog/catalog-display.js';

test('minimum displayed VND price includes disabled variants and preserves zero', () => {
  assert.equal(
    minimumDisplayedPrice([
      { priceVnd: 11_000_000n, isActive: true },
      { priceVnd: 0n, isActive: false },
    ]),
    0n,
  );
  assert.equal(minimumDisplayedPrice([]), null);
});

test('price sorting uses exact BigInt comparisons and keeps missing prices last', () => {
  assert.equal(compareDisplayedPrices(8_000_000n, 11_000_000n, 'asc'), -1);
  assert.equal(compareDisplayedPrices(8_000_000n, 11_000_000n, 'desc'), 1);
  assert.equal(compareDisplayedPrices(null, 8_000_000n, 'desc'), 1);
  assert.equal(compareDisplayedPrices(null, null, 'asc'), 0);
});
