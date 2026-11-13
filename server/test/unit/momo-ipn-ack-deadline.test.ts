import assert from 'node:assert/strict';
import test from 'node:test';
import { awaitMomoIpnWork, MOMO_IPN_RESPONSE_BUDGET_MS } from '../../src/payments/providers/momo-ipn-ack-deadline.js';

test('MoMo IPN acknowledgement work budget is below the 15 second provider window', () => {
  assert.equal(MOMO_IPN_RESPONSE_BUDGET_MS, 14_000);
});

test('completed IPN work is returned and rejected work is surfaced as failed', async () => {
  assert.deepEqual(await awaitMomoIpnWork(Promise.resolve('committed'), 20), { status: 'COMPLETED', value: 'committed' });
  assert.deepEqual(await awaitMomoIpnWork(Promise.reject(new Error('TEST_ONLY')), 20), { status: 'FAILED' });
});

test('slow IPN processing is bounded so the HTTP handler can answer before the provider deadline', async () => {
  let workFinished = false;
  const slowWork = new Promise<void>((resolve) => setTimeout(() => { workFinished = true; resolve(); }, 40));
  assert.deepEqual(await awaitMomoIpnWork(slowWork, 5), { status: 'TIMEOUT' });
  await slowWork;
  assert.equal(workFinished, true, 'timed-out work may finish later; duplicate IPNs must remain idempotent');
});

test('IPN work budget rejects values beyond the 15 second callback window', async () => {
  await assert.rejects(awaitMomoIpnWork(Promise.resolve(), 15_001), RangeError);
});
