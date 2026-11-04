import { config } from '../config.js';

export type PaymentMethod = 'MOMO' | 'BANK_TRANSFER' | 'LOCAL_SIMULATOR' | 'ADMIN_DEMO_FIXTURE';
export type PaymentEnvironment = 'SANDBOX' | 'TEST_MODE' | 'LIVE' | 'LOCAL_DEMO';

export interface PaymentCapabilityEvidence {
  method: PaymentMethod;
  providerId: string | null;
  providerSelected: boolean;
  officialContractVerified: boolean;
  configurationVerified: boolean;
  environment: PaymentEnvironment | null;
  testEvidencePassed: boolean;
}

export interface ShippingCapabilityEvidence {
  ready: boolean;
  reasonCode?: string;
}

export type PaymentCapabilityResult =
  | { status: 'READY'; method: PaymentMethod; providerId: string; environment: PaymentEnvironment; scope: 'SANDBOX' | 'TEST_ONLY' | 'LIVE' | 'LOCAL_DEMO'; publicCheckoutReady: boolean }
  | { status: 'UNAVAILABLE'; method: PaymentMethod; code: 'PAYMENT_CAPABILITY_UNAVAILABLE'; missing: string[] };

export type PlacementReadinessResult =
  | { status: 'READY'; payment: Extract<PaymentCapabilityResult, { status: 'READY' }> }
  | { status: 'UNAVAILABLE'; code: 'PAYMENT_CAPABILITY_UNAVAILABLE' | 'SHIPPING_CONFIGURATION_UNAVAILABLE'; missing: string[] };

/** Evidence is server-owned; callers must never populate it from a CUSTOMER request body. */
export function resolvePaymentCapability(evidence: PaymentCapabilityEvidence): PaymentCapabilityResult {
  if (evidence.method === 'LOCAL_SIMULATOR') return resolveLocalSimulatorCapability(false);
  if (evidence.method === 'ADMIN_DEMO_FIXTURE') {
    return {
      status: 'UNAVAILABLE', method: 'ADMIN_DEMO_FIXTURE', code: 'PAYMENT_CAPABILITY_UNAVAILABLE',
      missing: ['ADMIN_DEMO_FIXTURE_NOT_FOR_CHECKOUT'],
    };
  }
  const missing: string[] = [];
  const providerId = evidence.providerId?.trim() ?? '';
  if (!evidence.providerSelected || !providerId) missing.push('PROVIDER_UNSELECTED');
  if (!evidence.officialContractVerified) missing.push('OFFICIAL_CONTRACT_UNVERIFIED');
  if (!evidence.configurationVerified) missing.push('PROVIDER_CONFIGURATION_UNVERIFIED');

  if (evidence.method === 'MOMO') {
    if (evidence.environment !== 'SANDBOX') missing.push('MOMO_SANDBOX_REQUIRED');
    if (!evidence.testEvidencePassed) missing.push('SANDBOX_EVIDENCE_MISSING');
  } else if (evidence.environment !== 'TEST_MODE') {
    missing.push(evidence.environment === 'LIVE' ? 'BANK_LIVE_GATE_OPEN' : 'BANK_TEST_MODE_REQUIRED');
  } else if (!evidence.testEvidencePassed) {
    missing.push('TEST_MODE_EVIDENCE_MISSING');
  }

  if (missing.length > 0 || !providerId || !evidence.environment) {
    return {
      status: 'UNAVAILABLE',
      method: evidence.method,
      code: 'PAYMENT_CAPABILITY_UNAVAILABLE',
      missing: [...new Set(missing.length > 0 ? missing : ['CAPABILITY_EVIDENCE_INVALID'])],
    };
  }

  const isTestOnly = evidence.method === 'BANK_TRANSFER' && evidence.environment === 'TEST_MODE';
  return {
    status: 'READY',
    method: evidence.method,
    providerId,
    environment: evidence.environment,
    scope: isTestOnly ? 'TEST_ONLY' : 'SANDBOX',
    publicCheckoutReady: !isTestOnly,
  };
}

/** No provider has been selected/verified yet; default application capability is intentionally closed. */
export function getUnconfiguredPaymentCapability(method: PaymentMethod): PaymentCapabilityResult {
  if (method === 'LOCAL_SIMULATOR') return resolveLocalSimulatorCapability(false);
  return resolvePaymentCapability({
    method,
    providerId: null,
    providerSelected: false,
    officialContractVerified: false,
    configurationVerified: false,
    environment: null,
    testEvidencePassed: false,
  });
}

export function resolveLocalSimulatorCapability(enabled: boolean, mode: 'LOCAL_DEMO' | 'TEST_ONLY' = 'LOCAL_DEMO'): PaymentCapabilityResult {
  if (!enabled) {
    return {
      status: 'UNAVAILABLE', method: 'LOCAL_SIMULATOR', code: 'PAYMENT_CAPABILITY_UNAVAILABLE',
      missing: ['LOCAL_SIMULATOR_DISABLED'],
    };
  }
  return {
    status: 'READY', method: 'LOCAL_SIMULATOR', providerId: 'LOCAL_SIMULATOR',
    environment: 'LOCAL_DEMO', scope: mode, publicCheckoutReady: true,
  };
}

export function getLocalSimulatorCapability(): PaymentCapabilityResult {
  const mode = config.localPaymentSimulatorMode === 'TEST_ONLY' ? 'TEST_ONLY' : 'LOCAL_DEMO';
  return resolveLocalSimulatorCapability(config.localPaymentSimulatorEnabled, mode);
}

/** No owner-approved bank receiving account is configured in this repository. */
export function getConfiguredReceivingAccountScope(): string | null {
  return null;
}

export function getPublicPaymentCapabilitySummaries(): Array<{
  method: PaymentMethod;
  providerId?: string | null;
  available: boolean;
  reasonCode: string | null;
}> {
  const methods: PaymentMethod[] = ['MOMO', 'BANK_TRANSFER'];
  if (config.localPaymentSimulatorEnabled) methods.push('LOCAL_SIMULATOR');
  return methods.map((method) => {
    if (method === 'LOCAL_SIMULATOR') {
      const result = resolveLocalSimulatorCapability(true, config.localPaymentSimulatorMode === 'TEST_ONLY' ? 'TEST_ONLY' : 'LOCAL_DEMO');
      return { method, providerId: 'LOCAL_SIMULATOR', available: result.status === 'READY', reasonCode: result.status === 'READY' ? null : result.code };
    }
    const result = getUnconfiguredPaymentCapability(method);
    return {
      method,
      available: result.status === 'READY' && result.publicCheckoutReady,
      reasonCode: result.status === 'READY' && result.publicCheckoutReady ? null : 'PAYMENT_CAPABILITY_UNAVAILABLE',
    };
  });
}

export function resolvePlacementReadiness(
  payment: PaymentCapabilityResult,
  shipping: ShippingCapabilityEvidence,
): PlacementReadinessResult {
  if (!shipping.ready) {
    return {
      status: 'UNAVAILABLE',
      code: 'SHIPPING_CONFIGURATION_UNAVAILABLE',
      missing: [shipping.reasonCode || 'SHIPPING_CONFIGURATION_UNAVAILABLE'],
    };
  }
  if (payment.status === 'UNAVAILABLE') {
    return { status: 'UNAVAILABLE', code: payment.code, missing: payment.missing };
  }
  if (!payment.publicCheckoutReady) {
    return { status: 'UNAVAILABLE', code: 'PAYMENT_CAPABILITY_UNAVAILABLE', missing: ['TEST_ONLY_CAPABILITY_NOT_PUBLIC'] };
  }
  return { status: 'READY', payment };
}
