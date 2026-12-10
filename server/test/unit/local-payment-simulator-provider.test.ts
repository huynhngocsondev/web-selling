import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalSimulatorPaymentProvider } from '../../src/payments/providers/local-simulator.js';

test('local simulator handoff has its own provider ID and only returns a pending transport reference', async () => {
  const provider = new LocalSimulatorPaymentProvider();
  const result = (await provider.submit({
    orderId: 'TEST_ONLY_ORDER',
    paymentId: 'TEST_ONLY_PAYMENT',
    attemptId: 'TEST_ONLY_ATTEMPT',
    method: 'LOCAL_SIMULATOR',
    amountVnd: '1000',
    paymentDueAt: new Date('2026-11-03T12:15:00.000Z'),
  })) as Record<string, unknown>;
  assert.equal(provider.method, 'LOCAL_SIMULATOR');
  assert.equal(provider.providerId, 'LOCAL_SIMULATOR');
  assert.deepEqual(result, {
    status: 'PENDING',
    providerRequestReference: 'LOCAL_SIMULATOR:TEST_ONLY_ATTEMPT',
  });
});
