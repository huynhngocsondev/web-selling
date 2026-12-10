import assert from 'node:assert/strict';
import test from 'node:test';
import * as orderValidationModule from '../../src/orders/order-validation.js';
import {
  assertIdempotencyFingerprintMatches,
  assertOrderStatus,
  assertOrderTransition,
  createPaymentExpiration,
  isPaymentExpired,
  OrderValidationError,
  parseOrderAmount,
  parseOrderQuantity,
} from '../../src/orders/order-validation.js';

const maximumInt64 = 9_223_372_036_854_775_807n;

test('008_V1 deadline factory returns immutable 15-minute payment and exact 5-minute verification deadlines', () => {
  const validationWith008 = orderValidationModule as typeof orderValidationModule & {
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
  const retryDeadlines =
    typeof validationWith008.createOrderDeadlinesV1 === 'function'
      ? validationWith008.createOrderDeadlinesV1(createdAt)
      : undefined;
  assert.deepEqual(retryDeadlines, deadlines);
});

test('payment cutoff rejects a charge at the exact paymentDueAt boundary', () => {
  const paymentDueAt = new Date('2026-11-02T12:15:00.000Z');
  assert.equal(isPaymentExpired(paymentDueAt, new Date('2026-11-02T12:14:59.999Z')), false);
  assert.equal(isPaymentExpired(paymentDueAt, paymentDueAt), true);
  assert.equal(isPaymentExpired(paymentDueAt, new Date('2026-11-02T12:15:00.001Z')), true);
});

test('verification expiry uses exact now-before/at/after boundary at paymentDueAt plus five minutes', () => {
  const paymentDueAt = new Date('2026-11-02T12:15:00.000Z');
  const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60 * 1000);
  assert.equal(isPaymentExpired(verificationEndsAt, new Date('2026-11-02T12:19:59.999Z')), false);
  assert.equal(isPaymentExpired(verificationEndsAt, new Date('2026-11-02T12:20:00.000Z')), true);
  assert.equal(isPaymentExpired(verificationEndsAt, new Date('2026-11-02T12:20:00.001Z')), true);
});

test('order status validation accepts only persisted order states', () => {
  for (const status of ['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING', 'SHIPPING', 'COMPLETED', 'CANCELLED']) {
    assert.equal(assertOrderStatus(status), status);
  }
  for (const status of ['PAID', 'REFUNDED', 'UNKNOWN', '', null, undefined]) {
    assert.throws(() => assertOrderStatus(status), OrderValidationError);
  }
});

test('payment deadline is exactly five minutes from server-created order time', () => {
  const createdAt = new Date('2026-10-28T12:00:00.000Z');
  assert.equal(createPaymentExpiration(createdAt).toISOString(), '2026-10-28T12:05:00.000Z');
  assert.throws(() => createPaymentExpiration(new Date(Number.NaN)), OrderValidationError);
});

test('payment expires at the exact deadline, not only after it', () => {
  const deadline = new Date('2026-10-28T12:05:00.000Z');
  assert.equal(isPaymentExpired(deadline, new Date('2026-10-28T12:04:59.999Z')), false);
  assert.equal(isPaymentExpired(deadline, deadline), true);
  assert.equal(isPaymentExpired(deadline, new Date('2026-10-28T12:05:00.001Z')), true);
});

test('order quantity is a positive int64 decimal and rejects invalid or overflowing values', () => {
  assert.equal(parseOrderQuantity('1'), 1n);
  assert.equal(parseOrderQuantity(maximumInt64.toString()), maximumInt64);
  for (const value of ['0', '-1', '1.5', '', '01', (maximumInt64 + 1n).toString(), 1, null, undefined]) {
    assert.throws(() => parseOrderQuantity(value), OrderValidationError, `must reject ${String(value)}`);
  }
});

test('order VND amount is a non-negative int64 decimal and rejects overflow', () => {
  assert.equal(parseOrderAmount('0'), 0n);
  assert.equal(parseOrderAmount(maximumInt64.toString()), maximumInt64);
  for (const value of ['-1', '1.5', '', '01', (maximumInt64 + 1n).toString(), 1, null, undefined]) {
    assert.throws(() => parseOrderAmount(value), OrderValidationError, `must reject ${String(value)}`);
  }
});

test('idempotency fingerprint accepts an exact retry and rejects key reuse with changed request', () => {
  assert.doesNotThrow(() => assertIdempotencyFingerprintMatches('a'.repeat(64), 'a'.repeat(64)));
  assert.throws(
    () => assertIdempotencyFingerprintMatches('a'.repeat(64), 'b'.repeat(64)),
    (error: unknown) => error instanceof OrderValidationError && error.code === 'IDEMPOTENCY_KEY_REUSED',
  );
});

test('customer and admin transition matrix rejects unauthorized or expired transitions', () => {
  const beforeDeadline = new Date('2026-10-28T12:04:59.999Z');
  const deadline = new Date('2026-10-28T12:05:00.000Z');

  assert.doesNotThrow(() =>
    assertOrderTransition({
      actor: 'CUSTOMER',
      from: 'PENDING_PAYMENT',
      to: 'CANCELLED',
      now: beforeDeadline,
      paymentExpiresAt: deadline,
    }),
  );
  assert.throws(
    () =>
      assertOrderTransition({
        actor: 'CUSTOMER',
        from: 'PENDING_PAYMENT',
        to: 'CANCELLED',
        now: deadline,
        paymentExpiresAt: deadline,
      }),
    OrderValidationError,
  );
  assert.throws(
    () =>
      assertOrderTransition({
        actor: 'CUSTOMER',
        from: 'CONFIRMED',
        to: 'CANCELLED',
        now: beforeDeadline,
        paymentExpiresAt: deadline,
      }),
    OrderValidationError,
  );

  for (const [from, to] of [
    ['CONFIRMED', 'PROCESSING'],
    ['PROCESSING', 'SHIPPING'],
    ['SHIPPING', 'COMPLETED'],
  ] as const) {
    assert.doesNotThrow(() => assertOrderTransition({ actor: 'ADMIN', from, to, now: deadline }));
  }
  for (const [from, to] of [
    ['PENDING_PAYMENT', 'CONFIRMED'],
    ['PENDING_PAYMENT', 'CANCELLED'],
    ['COMPLETED', 'SHIPPING'],
  ] as const) {
    assert.throws(
      () => assertOrderTransition({ actor: 'ADMIN', from, to, now: beforeDeadline }),
      OrderValidationError,
    );
  }
});
