import assert from 'node:assert/strict';
import test from 'node:test';
import { createPaymentExpiration, isPaymentExpired } from '../../src/orders/order-validation.js';

test('payment expires at createdAt plus exactly five minutes; retry cannot extend it', () => {
  const createdAt = new Date('2026-10-29T12:00:00.000Z');
  const firstDeadline = createPaymentExpiration(createdAt);
  const retryDeadline = createPaymentExpiration(createdAt);
  assert.equal(firstDeadline.toISOString(), '2026-10-29T12:05:00.000Z');
  assert.equal(retryDeadline.getTime(), firstDeadline.getTime());
  assert.equal(isPaymentExpired(firstDeadline, new Date(firstDeadline.getTime() - 1)), false);
  assert.equal(isPaymentExpired(firstDeadline, firstDeadline), true);
  assert.equal(isPaymentExpired(firstDeadline, new Date(firstDeadline.getTime() + 1)), true);
});

test('deadline helpers use explicit server time and reject invalid timestamps', () => {
  const deadline = new Date('2026-10-29T12:05:00.000Z');
  assert.equal(isPaymentExpired(deadline, new Date('2026-10-29T12:04:00.000Z')), false);
  assert.throws(() => createPaymentExpiration(new Date(Number.NaN)));
  assert.throws(() => isPaymentExpired(new Date(Number.NaN), new Date()));
});
