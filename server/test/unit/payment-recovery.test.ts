import assert from 'node:assert/strict';
import test from 'node:test';
import * as paymentRecoveryWorker from '../../src/payments/payment-recovery-worker.js';
import {
  canClaimPaymentLease,
  canFinalizePaymentLease,
  canRetryPaymentRecovery,
  isUnknownAttemptDueForRecovery,
} from '../../src/payments/payment-recovery-worker.js';

test('an unclaimed recovery lease is available to a worker', () => {
  assert.equal(
    canClaimPaymentLease({ owner: null, expiresAt: null }, new Date('2026-11-02T12:00:00.000Z')),
    true,
  );
});

test('an expired recovery lease is reclaimable but an active foreign lease is not', () => {
  const now = new Date('2026-11-02T12:00:00.000Z');
  assert.equal(
    canClaimPaymentLease({ owner: 'worker-a', expiresAt: new Date(now.getTime() - 1) }, now),
    true,
  );
  assert.equal(
    canClaimPaymentLease({ owner: 'worker-a', expiresAt: new Date(now.getTime() + 1) }, now),
    false,
  );
});

test('recovery retry is bounded by the supplied attempt limit', () => {
  assert.equal(canRetryPaymentRecovery(0, 3), true);
  assert.equal(canRetryPaymentRecovery(2, 3), true);
  assert.equal(canRetryPaymentRecovery(3, 3), false);
});

test('only the current unexpired lease owner can finalize a claimed event', () => {
  const now = new Date('2026-11-02T12:00:00.000Z');
  assert.equal(
    canFinalizePaymentLease({ owner: 'worker-a', expiresAt: new Date(now.getTime() + 1) }, 'worker-a', now),
    true,
  );
  assert.equal(
    canFinalizePaymentLease({ owner: 'worker-a', expiresAt: new Date(now.getTime() + 1) }, 'worker-b', now),
    false,
  );
  assert.equal(
    canFinalizePaymentLease({ owner: 'worker-a', expiresAt: new Date(now.getTime() - 1) }, 'worker-a', now),
    false,
  );
});

test('only due UNKNOWN attempts are scheduled for recovery after restart', () => {
  const now = new Date('2026-11-02T12:00:00.000Z');
  assert.equal(isUnknownAttemptDueForRecovery('UNKNOWN', new Date(now.getTime() - 1), now), true);
  assert.equal(isUnknownAttemptDueForRecovery('UNKNOWN', new Date(now.getTime() + 1), now), false);
  assert.equal(isUnknownAttemptDueForRecovery('FAILED_CONFIRMED', new Date(now.getTime() - 1), now), false);
});

test('payment recovery worker has an idempotent start, interval retry and drain-on-stop lifecycle', async () => {
  assert.equal(
    typeof paymentRecoveryWorker.startPaymentRecoveryWorker,
    'function',
    'startup/shutdown lifecycle must exist in addition to the batch function',
  );
  if (typeof paymentRecoveryWorker.startPaymentRecoveryWorker !== 'function') return;

  let calls = 0;
  let releaseFirstBatch: (() => void) | undefined;
  const firstBatch = new Promise<void>((resolve) => {
    releaseFirstBatch = resolve;
  });
  const errors: string[] = [];
  const stop = paymentRecoveryWorker.startPaymentRecoveryWorker({
    workerId: 'TEST_ONLY_LIFECYCLE_WORKER',
    intervalMs: 1_000,
    processor: async () => ({ status: 'RETRY', retryAt: new Date(Date.now() + 1_000) }),
    runBatch: async () => {
      calls += 1;
      if (calls === 1) await firstBatch;
      else throw new Error('TEST_ONLY_TRANSIENT_DB_FAILURE');
      return { claimed: 0, processed: 0, retrying: 0, rejected: 0, lostLease: 0 };
    },
    onError: (error) => errors.push(error.message),
  });
  const duplicateStop = paymentRecoveryWorker.startPaymentRecoveryWorker({
    workerId: 'TEST_ONLY_DUPLICATE_WORKER',
    intervalMs: 1_000,
    processor: async () => ({ status: 'RETRY', retryAt: new Date() }),
    runBatch: async () => {
      calls += 100;
      return { claimed: 0, processed: 0, retrying: 0, rejected: 0, lostLease: 0 };
    },
  });
  assert.equal(paymentRecoveryWorker.isPaymentRecoveryWorkerRunning(), true);
  assert.equal(calls, 1, 'the initial batch starts immediately and duplicate startup is idempotent');
  let stopped = false;
  const stopping = stop().then(() => {
    stopped = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(stopped, false, 'shutdown waits for the in-flight recovery batch');
  releaseFirstBatch?.();
  await stopping;
  await duplicateStop();
  assert.equal(paymentRecoveryWorker.isPaymentRecoveryWorkerRunning(), false);
  assert.equal(calls, 1, 'no second batch starts during or after shutdown');
  assert.deepEqual(errors, []);
});

test('payment recovery worker retries after a transient batch failure', async () => {
  assert.equal(
    typeof paymentRecoveryWorker.startPaymentRecoveryWorker,
    'function',
    'startup/shutdown lifecycle must exist in addition to the batch function',
  );
  if (typeof paymentRecoveryWorker.startPaymentRecoveryWorker !== 'function') return;
  let calls = 0;
  const errors: string[] = [];
  const stop = paymentRecoveryWorker.startPaymentRecoveryWorker({
    workerId: 'TEST_ONLY_RETRY_WORKER',
    intervalMs: 1_000,
    processor: async () => ({ status: 'RETRY', retryAt: new Date(Date.now() + 1_000) }),
    runBatch: async () => {
      calls += 1;
      if (calls === 1) throw new Error('TEST_ONLY_TRANSIENT_DB_FAILURE');
      return { claimed: 0, processed: 0, retrying: 0, rejected: 0, lostLease: 0 };
    },
    onError: (error) => errors.push(error.message),
  });
  try {
    const deadline = Date.now() + 3_000;
    while (calls < 2 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(calls, 2, 'the periodic worker must retry after a transient batch error');
    assert.deepEqual(errors, ['TEST_ONLY_TRANSIENT_DB_FAILURE']);
  } finally {
    await stop();
  }
});
