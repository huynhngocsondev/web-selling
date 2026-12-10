import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePaymentCapability } from '../../src/payments/payment-capabilities.js';
import { normalizeProviderSubmissionResult } from '../../src/payments/payment-provider.js';

test('TEST_ONLY fake provider responses normalize handoff acceptance without claiming payment', () => {
  assert.deepEqual(
    normalizeProviderSubmissionResult({
      status: 'PENDING',
      providerRequestReference: 'TEST_ONLY_HANDOFF_REFERENCE',
    }),
    { status: 'PENDING', providerRequestReference: 'TEST_ONLY_HANDOFF_REFERENCE' },
  );
  assert.deepEqual(
    normalizeProviderSubmissionResult({
      status: 'FAILED_CONFIRMED',
      failureCode: 'TEST_ONLY_DECLINED',
    }),
    { status: 'FAILED_CONFIRMED', failureCode: 'TEST_ONLY_DECLINED' },
  );
  assert.equal(normalizeProviderSubmissionResult({ status: 'PAID' }).status, 'UNKNOWN');
  assert.equal(normalizeProviderSubmissionResult({ status: 'PENDING' }).status, 'UNKNOWN');
  assert.equal(normalizeProviderSubmissionResult(null).status, 'UNKNOWN');
});

test('a fake response cannot satisfy official contract, provider selection or sandbox evidence gates', () => {
  const configured = resolvePaymentCapability({
    method: 'BANK_TRANSFER',
    providerId: 'TEST_ONLY_BANK_FEED',
    providerSelected: false,
    officialContractVerified: false,
    configurationVerified: true,
    environment: 'TEST_MODE',
    testEvidencePassed: false,
  });
  assert.equal(configured.status, 'UNAVAILABLE');
  if (configured.status === 'UNAVAILABLE') {
    assert.ok(configured.missing.includes('PROVIDER_UNSELECTED'));
    assert.ok(configured.missing.includes('OFFICIAL_CONTRACT_UNVERIFIED'));
    assert.ok(configured.missing.includes('TEST_MODE_EVIDENCE_MISSING'));
  }
});

test('provider request failures and malformed replies remain ambiguous rather than FAILED or PAID', () => {
  for (const response of [
    { status: 'SUCCESS' },
    { status: 'PAID', amount: '1' },
    { status: 'FAILED_CONFIRMED' },
    { status: 'PENDING', providerRequestReference: '' },
    undefined,
  ]) {
    assert.deepEqual(normalizeProviderSubmissionResult(response), { status: 'UNKNOWN' });
  }
});
