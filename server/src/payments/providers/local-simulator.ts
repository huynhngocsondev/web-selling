import type { PaymentProvider, PaymentProviderSubmission } from '../payment-provider.js';

/** Importable local-only transport seam; it must never call an external provider. */
export class LocalSimulatorPaymentProvider implements PaymentProvider {
  readonly method = 'LOCAL_SIMULATOR' as const;
  readonly providerId = 'LOCAL_SIMULATOR' as const;

  async submit(input: PaymentProviderSubmission): Promise<unknown> {
    return { status: 'PENDING', providerRequestReference: `LOCAL_SIMULATOR:${input.attemptId}` };
  }
}
