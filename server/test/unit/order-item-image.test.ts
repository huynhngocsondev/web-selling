import assert from 'node:assert/strict';
import test from 'node:test';
import { currentOrderItemImageUrl } from '../../src/orders/order-item-image.js';

test('order detail prefers the current SKU image, then the product image', () => {
  const product = 'https://example.com/product.webp';
  const sku = '/api/catalog/images/0123456789abcdef01234567';
  assert.equal(currentOrderItemImageUrl(sku, product), sku);
  assert.equal(currentOrderItemImageUrl(null, product), product);
});

test('missing or unsafe images fall back without changing historical order data', () => {
  const product = 'https://example.com/product.webp';
  assert.equal(currentOrderItemImageUrl('javascript:alert(1)', product), product);
  assert.equal(currentOrderItemImageUrl('not-a-url', null), null);
  assert.equal(currentOrderItemImageUrl(null, null), null);
});
