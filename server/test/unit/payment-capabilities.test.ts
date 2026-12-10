import assert from 'node:assert/strict';
import test from 'node:test';
import * as paymentCapabilities from '../../src/payments/payment-capabilities.js';
import { getConfiguredPaymentProvider } from '../../src/payments/payment-provider.js';
import {
  resolvePaymentCapability,
  resolvePlacementReadiness,
  type PaymentCapabilityEvidence,
} from '../../src/payments/payment-capabilities.js';

function bankEvidence(overrides: Partial<PaymentCapabilityEvidence> = {}): PaymentCapabilityEvidence {
  return {
    method: 'BANK_TRANSFER',
    providerId: 'TEST_ONLY_BANK_FEED',
    providerSelected: true,
    officialContractVerified: true,
    configurationVerified: true,
    environment: 'TEST_MODE',
    testEvidencePassed: true,
    ...overrides,
  };
}

test('an unselected method is unavailable even when config and test evidence are present', () => {
  const result = resolvePaymentCapability(bankEvidence({ providerId: null, providerSelected: false }));
  assert.equal(result.status, 'UNAVAILABLE');
  if (result.status === 'UNAVAILABLE') assert.ok(result.missing.includes('PROVIDER_UNSELECTED'));
});

test('configuration presence alone cannot enable a method without verified contract and test evidence', () => {
  const noContract = resolvePaymentCapability(bankEvidence({ officialContractVerified: false }));
  const noEvidence = resolvePaymentCapability(bankEvidence({ testEvidencePassed: false }));
  assert.equal(noContract.status, 'UNAVAILABLE');
  assert.equal(noEvidence.status, 'UNAVAILABLE');
  if (noContract.status === 'UNAVAILABLE')
    assert.ok(noContract.missing.includes('OFFICIAL_CONTRACT_UNVERIFIED'));
  if (noEvidence.status === 'UNAVAILABLE')
    assert.ok(noEvidence.missing.includes('TEST_MODE_EVIDENCE_MISSING'));
});

test('a verified bank test-mode capability is explicitly test-only and never live', () => {
  const testMode = resolvePaymentCapability(bankEvidence());
  assert.deepEqual(testMode, {
    status: 'READY',
    method: 'BANK_TRANSFER',
    providerId: 'TEST_ONLY_BANK_FEED',
    environment: 'TEST_MODE',
    scope: 'TEST_ONLY',
    publicCheckoutReady: false,
  });
  assert.deepEqual(resolvePlacementReadiness(testMode, { ready: true }), {
    status: 'UNAVAILABLE',
    code: 'PAYMENT_CAPABILITY_UNAVAILABLE',
    missing: ['TEST_ONLY_CAPABILITY_NOT_PUBLIC'],
  });
  const live = resolvePaymentCapability(bankEvidence({ environment: 'LIVE' }));
  assert.equal(live.status, 'UNAVAILABLE');
  if (live.status === 'UNAVAILABLE') assert.ok(live.missing.includes('BANK_LIVE_GATE_OPEN'));
});

test('public checkout advertises only COD and VNPAY, with VNPAY gated by sandbox configuration', () => {
  const summaries = paymentCapabilities.getPublicPaymentCapabilitySummaries();
  assert.deepEqual(
    summaries.map((method) => method.method),
    ['COD', 'VNPAY'],
  );
  assert.equal(summaries.find((method) => method.method === 'COD')?.available, true);
  assert.equal(summaries.length, 2);
});

test('placement remains unavailable if shipping is not configured or payment evidence is incomplete', () => {
  const payment = resolvePaymentCapability(bankEvidence());
  assert.equal(resolvePlacementReadiness(payment, { ready: false }).status, 'UNAVAILABLE');
  const unserved = resolvePlacementReadiness(payment, {
    ready: false,
    reasonCode: 'SHIPPING_CONFIGURATION_UNAVAILABLE',
  });
  assert.equal(unserved.status, 'UNAVAILABLE');
  if (unserved.status === 'UNAVAILABLE') assert.equal(unserved.code, 'SHIPPING_CONFIGURATION_UNAVAILABLE');
  const noPayment = resolvePlacementReadiness(
    resolvePaymentCapability(bankEvidence({ configurationVerified: false })),
    { ready: true },
  );
  assert.equal(noPayment.status, 'UNAVAILABLE');
  if (noPayment.status === 'UNAVAILABLE') assert.equal(noPayment.code, 'PAYMENT_CAPABILITY_UNAVAILABLE');
});

test('local simulator capability is separate, default-closed and never claims a real provider', () => {
  assert.equal(
    typeof paymentCapabilities.resolveLocalSimulatorCapability,
    'function',
    'local simulator needs an explicit capability resolver',
  );
  if (typeof paymentCapabilities.resolveLocalSimulatorCapability !== 'function') return;
  const disabled = paymentCapabilities.resolveLocalSimulatorCapability(false);
  assert.equal(disabled.status, 'UNAVAILABLE');
  if (disabled.status === 'UNAVAILABLE') assert.ok(disabled.missing.includes('LOCAL_SIMULATOR_DISABLED'));
  assert.deepEqual(paymentCapabilities.resolveLocalSimulatorCapability(true), {
    status: 'READY',
    method: 'LOCAL_SIMULATOR',
    providerId: 'LOCAL_SIMULATOR',
    environment: 'LOCAL_DEMO',
    scope: 'LOCAL_DEMO',
    publicCheckoutReady: true,
  });
});

test('ADMIN_DEMO_FIXTURE can never become a checkout or provider capability', () => {
  const result = resolvePaymentCapability({
    method: 'ADMIN_DEMO_FIXTURE',
    providerId: 'ADMIN_DEMO_FIXTURE',
    providerSelected: true,
    officialContractVerified: true,
    configurationVerified: true,
    environment: 'TEST_MODE',
    testEvidencePassed: true,
  });
  assert.equal(result.status, 'UNAVAILABLE');
  if (result.status === 'UNAVAILABLE')
    assert.ok(result.missing.includes('ADMIN_DEMO_FIXTURE_NOT_FOR_CHECKOUT'));
  assert.equal(
    paymentCapabilities
      .getPublicPaymentCapabilitySummaries()
      .some((method) => method.method === 'ADMIN_DEMO_FIXTURE'),
    false,
  );
  assert.equal(getConfiguredPaymentProvider('ADMIN_DEMO_FIXTURE'), null);
});
