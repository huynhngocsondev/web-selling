import assert from 'node:assert/strict';
import test from 'node:test';
import * as paymentCapabilities from '../../src/payments/payment-capabilities.js';
import { getConfiguredPaymentProvider } from '../../src/payments/payment-provider.js';
import {
  resolvePaymentCapability,
  resolvePlacementReadiness,
  type PaymentCapabilityEvidence,
} from '../../src/payments/payment-capabilities.js';

function momoEvidence(overrides: Partial<PaymentCapabilityEvidence> = {}): PaymentCapabilityEvidence {
  return {
    method: 'MOMO',
    providerId: 'TEST_ONLY_MOMO_SANDBOX',
    providerSelected: true,
    officialContractVerified: true,
    configurationVerified: true,
    environment: 'SANDBOX',
    testEvidencePassed: true,
    ...overrides,
  };
}

test('an unselected method is unavailable even when config and test evidence are present', () => {
  const result = resolvePaymentCapability(momoEvidence({ providerId: null, providerSelected: false }));
  assert.equal(result.status, 'UNAVAILABLE');
  if (result.status === 'UNAVAILABLE') assert.ok(result.missing.includes('PROVIDER_UNSELECTED'));
});

test('configuration presence alone cannot enable a method without verified contract and sandbox evidence', () => {
  const noContract = resolvePaymentCapability(momoEvidence({ officialContractVerified: false }));
  const noSandbox = resolvePaymentCapability(momoEvidence({ testEvidencePassed: false }));
  assert.equal(noContract.status, 'UNAVAILABLE');
  assert.equal(noSandbox.status, 'UNAVAILABLE');
  if (noContract.status === 'UNAVAILABLE') assert.ok(noContract.missing.includes('OFFICIAL_CONTRACT_UNVERIFIED'));
  if (noSandbox.status === 'UNAVAILABLE') assert.ok(noSandbox.missing.includes('SANDBOX_EVIDENCE_MISSING'));
});

test('MoMo capability is available only with verified sandbox evidence and never in LIVE', () => {
  const sandbox = resolvePaymentCapability(momoEvidence());
  assert.deepEqual(sandbox, {
    status: 'READY',
    method: 'MOMO',
    providerId: 'TEST_ONLY_MOMO_SANDBOX',
    environment: 'SANDBOX',
    scope: 'SANDBOX',
    publicCheckoutReady: true,
  });
  assert.equal(resolvePaymentCapability(momoEvidence({ environment: 'LIVE' })).status, 'UNAVAILABLE');
});

test('Bank Transfer Test Mode is explicitly test-only and cannot enable a live capability', () => {
  const result = resolvePaymentCapability({
    method: 'BANK_TRANSFER',
    providerId: 'TEST_ONLY_BANK_FEED',
    providerSelected: true,
    officialContractVerified: true,
    configurationVerified: true,
    environment: 'TEST_MODE',
    testEvidencePassed: true,
  });
  assert.deepEqual(result, {
    status: 'READY',
    method: 'BANK_TRANSFER',
    providerId: 'TEST_ONLY_BANK_FEED',
    environment: 'TEST_MODE',
    scope: 'TEST_ONLY',
    publicCheckoutReady: false,
  });
  assert.deepEqual(resolvePlacementReadiness(result, { ready: true }), {
    status: 'UNAVAILABLE',
    code: 'PAYMENT_CAPABILITY_UNAVAILABLE',
    missing: ['TEST_ONLY_CAPABILITY_NOT_PUBLIC'],
  });
  assert.equal(resolvePaymentCapability({
    method: 'BANK_TRANSFER', providerId: 'TEST_ONLY_BANK_FEED', providerSelected: true,
    officialContractVerified: true, configurationVerified: true, environment: 'LIVE', testEvidencePassed: true,
  }).status, 'UNAVAILABLE');
});

test('placement remains unavailable if shipping is not configured or payment evidence is incomplete', () => {
  const payment = resolvePaymentCapability(momoEvidence());
  assert.equal(resolvePlacementReadiness(payment, { ready: false }).status, 'UNAVAILABLE');
  const unserved = resolvePlacementReadiness(payment, { ready: false, reasonCode: 'SHIPPING_CONFIGURATION_UNAVAILABLE' });
  assert.equal(unserved.status, 'UNAVAILABLE');
  if (unserved.status === 'UNAVAILABLE') assert.equal(unserved.code, 'SHIPPING_CONFIGURATION_UNAVAILABLE');
  const noPayment = resolvePlacementReadiness(resolvePaymentCapability(momoEvidence({ configurationVerified: false })), { ready: true });
  assert.equal(noPayment.status, 'UNAVAILABLE');
  if (noPayment.status === 'UNAVAILABLE') assert.equal(noPayment.code, 'PAYMENT_CAPABILITY_UNAVAILABLE');
});

test('local simulator capability is separate, default-closed and never claims a real provider', () => {
  assert.equal(typeof paymentCapabilities.resolveLocalSimulatorCapability, 'function',
    'local simulator needs an explicit capability resolver');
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
    method: 'ADMIN_DEMO_FIXTURE', providerId: 'ADMIN_DEMO_FIXTURE', providerSelected: true,
    officialContractVerified: true, configurationVerified: true, environment: 'TEST_MODE', testEvidencePassed: true,
  });
  assert.equal(result.status, 'UNAVAILABLE');
  if (result.status === 'UNAVAILABLE') assert.ok(result.missing.includes('ADMIN_DEMO_FIXTURE_NOT_FOR_CHECKOUT'));
  assert.equal(paymentCapabilities.getPublicPaymentCapabilitySummaries().some((method) => method.method === 'ADMIN_DEMO_FIXTURE'), false);
  assert.equal(getConfiguredPaymentProvider('ADMIN_DEMO_FIXTURE'), null);
});
