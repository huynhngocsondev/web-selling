import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeCartLines,
  parseCartId,
  parseCartOwner,
  parseCartQuantity,
  parseCartVersion,
} from '../../src/cart/cart-validation.js';

const variantA = '64b000000000000000000001';
const variantB = '64b000000000000000000002';
const maxInt64 = '9223372036854775807';

test('cart quantity parser accepts positive int64 decimal strings and rejects invalid values', () => {
  assert.equal(parseCartQuantity('1'), 1n);
  assert.equal(parseCartQuantity(maxInt64), 9_223_372_036_854_775_807n);
  for (const value of ['0', '-1', '1.5', '', '01', '9223372036854775808', 1, null, undefined]) {
    assert.throws(() => parseCartQuantity(value), `must reject ${String(value)}`);
  }
});

test('cart version and owner parsers enforce exact protocol values', () => {
  assert.equal(parseCartVersion(0), 0);
  assert.equal(parseCartVersion(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, '1', null, undefined]) {
    assert.throws(() => parseCartVersion(value), `must reject version ${String(value)}`);
  }
  assert.equal(parseCartOwner('GUEST'), 'GUEST');
  assert.equal(parseCartOwner('CUSTOMER'), 'CUSTOMER');
  for (const value of ['STAFF', 'ADMIN', '', null, undefined]) {
    assert.throws(() => parseCartOwner(value), `must reject owner ${String(value)}`);
  }
});

test('cart id parser accepts only ObjectId hex strings and canonicalizes case', () => {
  assert.equal(parseCartId('64B000000000000000000001'), variantA);
  for (const value of ['not-an-id', '64b00000000000000000000', '64b000000000000000000001x', 1, null]) {
    assert.throws(() => parseCartId(value), `must reject cart id ${String(value)}`);
  }
});

test('cart line normalization combines duplicate variants, preserves order, and caps distinct lines', () => {
  assert.deepEqual(
    normalizeCartLines([
      { variantId: variantA, quantity: '2' },
      { variantId: variantB, quantity: '1' },
      { variantId: variantA, quantity: '3' },
    ]),
    [
      { variantId: variantA, quantity: 5n },
      { variantId: variantB, quantity: 1n },
    ],
  );

  const hundredLines = Array.from({ length: 100 }, (_, index) => ({
    variantId: (index + 1).toString(16).padStart(24, '0'),
    quantity: '1',
  }));
  assert.equal(normalizeCartLines(hundredLines).length, 100);
  assert.throws(() =>
    normalizeCartLines([...hundredLines, { variantId: '000000000000000000000101', quantity: '1' }]),
  );
});

test('duplicate cart line quantity addition rejects signed int64 overflow', () => {
  assert.throws(() =>
    normalizeCartLines([
      { variantId: variantA, quantity: maxInt64 },
      { variantId: variantA, quantity: '1' },
    ]),
  );
});
