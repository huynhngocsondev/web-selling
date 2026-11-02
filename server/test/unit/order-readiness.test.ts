import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertOrderTransactionReady,
  type OrderReadiness,
} from '../../src/orders/readiness.js';
import { OrderError } from '../../src/orders/order-errors.js';

function readiness(overrides: Partial<OrderReadiness> = {}): OrderReadiness {
  return {
    indexesReady: true,
    transactionsSupported: true,
    replicaSetName: 'rs0',
    isWritablePrimary: true,
    ...overrides,
  };
}

test('standalone and wrong replica-set readiness deny transaction writes before callback', () => {
  for (const invalidReadiness of [
    readiness({ transactionsSupported: false, replicaSetName: undefined }),
    readiness({ transactionsSupported: false, replicaSetName: 'other-rs' }),
  ]) {
    let writes = 0;
    assert.throws(
      () => {
        assertOrderTransactionReady(invalidReadiness);
        writes += 1;
      },
      (error: unknown) => error instanceof OrderError && error.code === 'TRANSACTION_UNAVAILABLE',
    );
    assert.equal(writes, 0);
  }
});

test('missing order indexes deny transaction writes before callback or cleanup', () => {
  const state = readiness({ indexesReady: false });
  let writes = 0;
  let cleanup = 0;

  assert.throws(
    () => {
      assertOrderTransactionReady(state);
      writes += 1;
    },
    (error: unknown) => error instanceof OrderError && error.code === 'ORDERING_UNAVAILABLE',
  );
  assert.throws(() => {
    assertOrderTransactionReady(state);
    cleanup += 1;
  }, OrderError);
  assert.equal(writes, 0);
  assert.equal(cleanup, 0);
});

test('non-primary readiness denies transaction writes', () => {
  const state = readiness({ isWritablePrimary: false });
  let writes = 0;
  assert.throws(() => {
    assertOrderTransactionReady(state);
    writes += 1;
  }, OrderError);
  assert.equal(writes, 0);
});
