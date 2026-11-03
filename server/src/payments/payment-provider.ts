import type { PaymentMethod } from './payment-capabilities.js';
import { config } from '../config.js';
import { LocalSimulatorPaymentProvider } from './providers/local-simulator.js';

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
  | { status: 'PENDING'; providerRequestReference: string }
  | { status: 'FAILED_CONFIRMED'; failureCode: string }
  | { status: 'UNKNOWN'; providerRequestReference?: string };

export interface PaymentProvider {
  readonly method: PaymentMethod;
  readonly providerId?: string;
  submit(input: PaymentProviderSubmission): Promise<unknown>;
}

/** Only the explicitly guarded local simulator is registered before provider contracts are verified. */
export function getConfiguredPaymentProvider(method: PaymentMethod): PaymentProvider | null {
  if (method === 'LOCAL_SIMULATOR' && config.localPaymentSimulatorEnabled) return new LocalSimulatorPaymentProvider();
  return null;
}

export function normalizeProviderSubmissionResult(value: unknown): PaymentProviderSubmissionResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { status: 'UNKNOWN' };
  const result = value as Record<string, unknown>;
  if (result.status === 'PENDING' && typeof result.providerRequestReference === 'string' && result.providerRequestReference.trim()) {
    return { status: 'PENDING', providerRequestReference: result.providerRequestReference.trim() };
  }
  if (result.status === 'FAILED_CONFIRMED' && typeof result.failureCode === 'string' &&
      /^[A-Za-z0-9._:-]{1,100}$/.test(result.failureCode.trim())) {
    return { status: 'FAILED_CONFIRMED', failureCode: result.failureCode.trim() };
  }
  if (result.status === 'UNKNOWN') {
    const reference = typeof result.providerRequestReference === 'string' ? result.providerRequestReference.trim() : '';
    return reference ? { status: 'UNKNOWN', providerRequestReference: reference } : { status: 'UNKNOWN' };
  }
  return { status: 'UNKNOWN' };
}
