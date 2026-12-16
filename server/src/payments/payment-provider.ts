import type { PaymentMethod } from './payment-capabilities.js';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { LocalSimulatorPaymentProvider } from './providers/local-simulator.js';
import { VnpaySandboxPaymentProvider } from './providers/vnpay-provider.js';

export interface PaymentProviderSubmission {
  orderId: string;
  paymentId: string;
  attemptId: string;
  method: PaymentMethod;
  amountVnd: string;
  paymentDueAt: Date;
}

/** Provider handoff outcomes are not payment settlement outcomes. */
export type PaymentProviderSubmissionResult =
  | { status: 'PENDING'; providerRequestReference: string; redirectUrl?: string }
  | { status: 'FAILED_CONFIRMED'; failureCode: string }
  | { status: 'UNKNOWN'; providerRequestReference?: string };

export interface PaymentProvider {
  readonly method: PaymentMethod;
  readonly providerId?: string;
  submit(input: PaymentProviderSubmission): Promise<unknown>;
}

const testProviderOverrides = new Map<PaymentMethod, PaymentProvider>();

/** Test-only provider seam; it cannot be activated outside a guarded checkout `_test` database. */
export function setPaymentProviderTestOverride(
  method: PaymentMethod,
  provider: PaymentProvider | null,
): () => void {
  if (
    process.env.NODE_ENV !== 'test' ||
    !/^webselling_auth_checkout_[a-z0-9_-]+_test$/.test(mongoose.connection.name)
  ) {
    throw new Error('Provider overrides are restricted to guarded checkout tests.');
  }
  const previous = testProviderOverrides.get(method);
  if (provider) testProviderOverrides.set(method, provider);
  else testProviderOverrides.delete(method);
  return () => {
    if (previous) testProviderOverrides.set(method, previous);
    else testProviderOverrides.delete(method);
  };
}

/** Only VNPAY Sandbox and the explicitly guarded local simulator are registered for new checkout. */
export function getConfiguredPaymentProvider(method: PaymentMethod): PaymentProvider | null {
  const override = testProviderOverrides.get(method);
  if (override) return override;
  if (method === 'LOCAL_SIMULATOR' && config.localPaymentSimulatorEnabled)
    return new LocalSimulatorPaymentProvider();
  if (method === 'VNPAY' && config.vnpaySandbox.status === 'CONFIGURED')
    return new VnpaySandboxPaymentProvider();
  return null;
}

export function normalizeProviderSubmissionResult(value: unknown): PaymentProviderSubmissionResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { status: 'UNKNOWN' };
  const result = value as Record<string, unknown>;
  if (
    result.status === 'PENDING' &&
    typeof result.providerRequestReference === 'string' &&
    result.providerRequestReference.trim()
  ) {
    const redirectUrl = typeof result.redirectUrl === 'string' ? result.redirectUrl : undefined;
    return {
      status: 'PENDING',
      providerRequestReference: result.providerRequestReference.trim(),
      ...(redirectUrl ? { redirectUrl } : {}),
    };
  }
  if (
    result.status === 'FAILED_CONFIRMED' &&
    typeof result.failureCode === 'string' &&
    /^[A-Za-z0-9._:-]{1,100}$/.test(result.failureCode.trim())
  ) {
    return { status: 'FAILED_CONFIRMED', failureCode: result.failureCode.trim() };
  }
  if (result.status === 'UNKNOWN') {
    const reference =
      typeof result.providerRequestReference === 'string' ? result.providerRequestReference.trim() : '';
    return reference ? { status: 'UNKNOWN', providerRequestReference: reference } : { status: 'UNKNOWN' };
  }
  return { status: 'UNKNOWN' };
}
