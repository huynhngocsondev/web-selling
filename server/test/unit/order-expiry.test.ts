import assert from 'node:assert/strict';
import test from 'node:test';
import * as orderValidation from '../../src/orders/order-validation.js';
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

test('008_V1 keeps its persisted payment and verification deadlines unchanged on repeated reads', () => {
  const validationWith008 = orderValidation as typeof orderValidation & {
    createOrderDeadlinesV1?: (createdAt: Date) => { paymentDueAt: Date; verificationEndsAt: Date };
  };
  const createdAt = new Date('2026-11-02T12:00:00.000Z');
  const deadlines =
    typeof validationWith008.createOrderDeadlinesV1 === 'function'
      ? validationWith008.createOrderDeadlinesV1(createdAt)
      : undefined;
  assert.deepEqual(deadlines, {
    paymentDueAt: new Date('2026-11-02T12:15:00.000Z'),
    verificationEndsAt: new Date('2026-11-02T12:20:00.000Z'),
  });
  if (deadlines) {
    const reread = validationWith008.createOrderDeadlinesV1!(createdAt);
    assert.equal(reread.paymentDueAt.getTime(), deadlines.paymentDueAt.getTime());
    assert.equal(reread.verificationEndsAt.getTime(), deadlines.verificationEndsAt.getTime());
  }
});

test('deadline helpers use explicit server time and reject invalid timestamps', () => {
  const deadline = new Date('2026-10-29T12:05:00.000Z');
  assert.equal(isPaymentExpired(deadline, new Date('2026-10-29T12:04:00.000Z')), false);
  assert.throws(() => createPaymentExpiration(new Date(Number.NaN)));
  assert.throws(() => isPaymentExpired(new Date(Number.NaN), new Date()));
});
