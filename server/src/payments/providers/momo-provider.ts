import { config } from '../../config.js';
import Order from '../../models/Order.js';
import Payment from '../../models/Payment.js';
import PaymentAttempt from '../../models/PaymentAttempt.js';
import type { PaymentProvider, PaymentProviderSubmission, PaymentProviderSubmissionResult } from '../payment-provider.js';
import { buildMomoCaptureWalletRequest, isMomoSandboxPayUrl, verifyMomoCaptureResponse } from './momo-contract.js';

const MAX_RESPONSE_BYTES = 32 * 1024;

/** Creates one MoMo Sandbox captureWallet request for the already-persisted attempt. */
export class MomoSandboxPaymentProvider implements PaymentProvider {
  readonly method = 'MOMO' as const;
  readonly providerId = 'MOMO';

  constructor(private readonly transport: typeof fetch = fetch) {}

  async submit(input: PaymentProviderSubmission): Promise<PaymentProviderSubmissionResult> {
    const settings = config.momoSandbox;
    if (settings.status !== 'CONFIGURED' || input.method !== 'MOMO') return { status: 'FAILED_CONFIRMED', failureCode: 'MOMO_CONFIGURATION_UNAVAILABLE' };
    const attempt = await PaymentAttempt.findOne({ attemptId: input.attemptId, method: 'MOMO', providerId: 'MOMO' }).exec();
    if (!attempt || String(attempt.orderId) !== input.orderId || String(attempt.paymentId) !== input.paymentId) return { status: 'FAILED_CONFIRMED', failureCode: 'MOMO_ATTEMPT_INVALID' };
    if (attempt.status !== 'SUBMITTING') return { status: 'UNKNOWN', providerRequestReference: attempt.attemptId };
    const [payment, order] = await Promise.all([Payment.findById(attempt.paymentId).exec(), Order.findById(attempt.orderId).exec()]);
    if (!payment || !order || payment.method !== 'MOMO' || payment.providerId !== 'MOMO' || payment.amountDueVnd !== order.totalVnd ||
        String(payment.amountDueVnd) !== input.amountVnd || !payment.paymentDueAt || payment.paymentDueAt.getTime() !== input.paymentDueAt.getTime() ||
        order.status !== 'PENDING_PAYMENT' || attempt.expiresAt.getTime() !== payment.paymentDueAt.getTime()) {
      return { status: 'FAILED_CONFIRMED', failureCode: 'MOMO_PAYMENT_INVALID' };
    }

    // attemptId is stable and persisted before I/O; reusing it makes a timeout/restart refer to the same request.
    const requestId = attempt.attemptId;
    const orderId = attempt.attemptId;
    let payload: Record<string, string | number | boolean>;
    try {
      payload = buildMomoCaptureWalletRequest({ partnerCode: settings.partnerCode, accessKey: settings.accessKey, secretKey: settings.secretKey,
        requestId, orderId, amountVnd: payment.amountDueVnd, orderInfo: order.orderCode, redirectUrl: settings.returnUrl,
        ipnUrl: settings.ipnUrl, extraData: attempt.attemptId });
    } catch { return { status: 'FAILED_CONFIRMED', failureCode: 'MOMO_REQUEST_INVALID' }; }

    try {
      const response = await this.transport('https://test-payment.momo.vn/v2/gateway/api/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000), redirect: 'error',
      });
      if (!response.ok) return { status: 'UNKNOWN', providerRequestReference: requestId };
      const raw = await readBoundedJson(response);
      if (!verifyMomoCaptureResponse(raw, { partnerCode: settings.partnerCode, accessKey: settings.accessKey, secretKey: settings.secretKey,
        requestId, orderId, amountVnd: payment.amountDueVnd })) return { status: 'UNKNOWN', providerRequestReference: requestId };
      if (raw.resultCode !== 0 || !isMomoSandboxPayUrl(raw.payUrl)) return { status: 'UNKNOWN', providerRequestReference: requestId };
      return { status: 'PENDING', providerRequestReference: requestId, redirectUrl: raw.payUrl };
    } catch {
      return { status: 'UNKNOWN', providerRequestReference: requestId };
    }
  }
}

async function readBoundedJson(response: Response): Promise<Record<string, unknown>> {
  const contentLength = response.headers.get('content-length');
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_RESPONSE_BYTES)) throw new Error('MoMo response too large.');
  if (!response.body) throw new Error('MoMo response missing body.');
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength; if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error('MoMo response too large.'); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size).toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid MoMo response.');
  return parsed as Record<string, unknown>;
}
