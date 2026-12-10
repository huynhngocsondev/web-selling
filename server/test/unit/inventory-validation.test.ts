import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertBalanceInvariant,
  assertOrdinaryMovementInitialized,
  parseInventoryQuantity,
} from '../../src/inventory/inventory-validation.js';

test('inventory quantity parser preserves int64 values and allows zero only for opening counts', () => {
  assert.equal(parseInventoryQuantity('0', { allowZero: true }), 0n);
  assert.equal(
    parseInventoryQuantity('9223372036854775807', { allowZero: true }),
    9_223_372_036_854_775_807n,
  );
  assert.equal(
    parseInventoryQuantity('9223372036854775807', { allowZero: false }),
    9_223_372_036_854_775_807n,
  );
  assert.throws(() => parseInventoryQuantity('0', { allowZero: false }));
});

test('inventory quantity parser rejects malformed, negative, decimal, numeric and overflowing inputs', () => {
  for (const value of ['-1', '1.5', '', '01', '9223372036854775808', 1, null, undefined]) {
    assert.throws(() => parseInventoryQuantity(value, { allowZero: true }), `must reject ${String(value)}`);
  }
});

test('balance invariant derives available and rejects negative or over-reserved states', () => {
  assert.equal(assertBalanceInvariant(12n, 5n), 7n);
  assert.equal(assertBalanceInvariant(0n, 0n), 0n);
  assert.throws(() => assertBalanceInvariant(-1n, 0n));
  assert.throws(() => assertBalanceInvariant(1n, -1n));
  assert.throws(() => assertBalanceInvariant(4n, 5n));
});

test('ordinary inventory movements require the recorded opening baseline', () => {
  assert.doesNotThrow(() => assertOrdinaryMovementInitialized('OPENING_RECORDED'));
  assert.throws(() => assertOrdinaryMovementInitialized('OPENING_PENDING'));
  assert.throws(() => assertOrdinaryMovementInitialized('UNKNOWN'));
});
