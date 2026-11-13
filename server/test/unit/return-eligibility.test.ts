import assert from 'node:assert/strict';
import test from 'node:test';
import { isWithinReturnWindow, validateReturnQuantities } from '../../src/orders/return-eligibility.js';

test('return requests include the exact 168-hour boundary and reject later or pre-delivery submission', () => {
  const delivered = new Date('2026-11-01T09:00:00.000Z');
  assert.equal(isWithinReturnWindow(delivered, delivered), true);
  assert.equal(isWithinReturnWindow(delivered, new Date(delivered.getTime() + 168 * 60 * 60 * 1_000)), true);
  assert.equal(isWithinReturnWindow(delivered, new Date(delivered.getTime() + 168 * 60 * 60 * 1_000 + 1)), false);
  assert.equal(isWithinReturnWindow(delivered, new Date(delivered.getTime() - 1)), false);
  assert.equal(isWithinReturnWindow(new Date('invalid'), delivered), false);
});

test('return quantities count accepted and active amounts against each ordered line', () => {
  const line = { orderItemId: 'abcdef0123456789abcdef01', deliveredQty: 5n, acceptedQty: 1n, activeQty: 1n, requestedQty: 3n };
  assert.doesNotThrow(() => validateReturnQuantities([line]));
  assert.throws(() => validateReturnQuantities([{ ...line, requestedQty: 4n }]));
  assert.throws(() => validateReturnQuantities([{ ...line, requestedQty: 0n }]));
  assert.throws(() => validateReturnQuantities([{ ...line, acceptedQty: -1n }]));
  assert.throws(() => validateReturnQuantities([line, { ...line, orderItemId: line.orderItemId.toUpperCase() }]));
  assert.throws(() => validateReturnQuantities([]));
  assert.throws(() => validateReturnQuantities([{ ...line, orderItemId: 'not-an-id' }]));
  assert.doesNotThrow(() => validateReturnQuantities([{ ...line, acceptedQty: 0n, activeQty: 0n, requestedQty: 5n }]));
});
