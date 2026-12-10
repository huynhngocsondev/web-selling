import { config } from '../../config.js';
import Order from '../../models/Order.js';
import Payment from '../../models/Payment.js';
import PaymentAttempt from '../../models/PaymentAttempt.js';
import type {
  PaymentProvider,
  PaymentProviderSubmission,
  PaymentProviderSubmissionResult,
} from '../payment-provider.js';
import { createVnpayPayUrl, formatVnpayRequestTimestamp, VNPAY_SANDBOX_PAY_URL } from './vnpay-contract.js';
import { decodeVnpayAmount, verifyVnpaySignature } from './vnpay-codec.js';

export function matchesCurrentVnpayPayUrl(
  value: unknown,
  reference: string | null | undefined,
  amountVnd: bigint,
  paymentDueAt: Date,
): value is string {
  if (config.vnpaySandbox.status !== 'CONFIGURED' || typeof value !== 'string' || !reference) return false;
  try {
    const url = new URL(value);
    const payUrl = new URL(VNPAY_SANDBOX_PAY_URL);
    const allowedOrigin = url.origin === payUrl.origin || url.origin === 'https://sandbox.vnpayment.vn';
    if (!allowedOrigin || url.pathname !== payUrl.pathname || url.username || url.password || url.hash)
      return false;
    const params: Record<string, string> = {};
    for (const [key, item] of url.searchParams) {
      if (Object.hasOwn(params, key)) return false;
      params[key] = item;
    }
    return (
      params.vnp_Version === '2.1.0' &&
      params.vnp_Command === 'pay' &&
      params.vnp_TmnCode === config.vnpaySandbox.tmnCode &&
      params.vnp_TxnRef === reference &&
      params.vnp_ReturnUrl === config.vnpaySandbox.returnUrl &&
      params.vnp_ExpireDate === formatVnpayRequestTimestamp(paymentDueAt) &&
      decodeVnpayAmount(params.vnp_Amount) === amountVnd &&
      verifyVnpaySignature(params, config.vnpaySandbox.hashSecret)
    );
  } catch {
    return false;
  }
}

/** Builds a sandbox URL locally; this does not submit, capture or settle a payment. */
export class VnpaySandboxPaymentProvider implements PaymentProvider {
  readonly method = 'VNPAY' as const;
  readonly providerId = 'VNPAY';

  async submit(input: PaymentProviderSubmission): Promise<PaymentProviderSubmissionResult> {
    if (config.vnpaySandbox.status !== 'CONFIGURED' || input.method !== 'VNPAY')
      return { status: 'FAILED_CONFIRMED', failureCode: 'VNPAY_CONFIGURATION_UNAVAILABLE' };
    const attempt = await PaymentAttempt.findOne({
      attemptId: input.attemptId,
      method: 'VNPAY',
      providerId: 'VNPAY',
    }).exec();
    if (
      !attempt ||
      !attempt.vnpTxnRef ||
      !attempt.vnpClientIp ||
      String(attempt.orderId) !== input.orderId ||
      String(attempt.paymentId) !== input.paymentId
    ) {
      return { status: 'FAILED_CONFIRMED', failureCode: 'VNPAY_ATTEMPT_INVALID' };
    }
    if (attempt.status !== 'SUBMITTING')
      return { status: 'UNKNOWN', providerRequestReference: attempt.vnpTxnRef };
    const [payment, order] = await Promise.all([
      Payment.findById(attempt.paymentId).exec(),
      Order.findById(attempt.orderId).exec(),
    ]);
    if (
      !payment ||
      !order ||
      payment.method !== 'VNPAY' ||
      payment.providerId !== 'VNPAY' ||
      payment.amountDueVnd !== order.totalVnd ||
      String(payment.amountDueVnd) !== input.amountVnd ||
      !payment.paymentDueAt ||
      payment.paymentDueAt.getTime() !== input.paymentDueAt.getTime() ||
      order.status !== 'PENDING_PAYMENT' ||
      attempt.expiresAt.getTime() !== payment.paymentDueAt.getTime()
    ) {
      return { status: 'FAILED_CONFIRMED', failureCode: 'VNPAY_PAYMENT_INVALID' };
    }
    try {
      const result = createVnpayPayUrl({
        tmnCode: config.vnpaySandbox.tmnCode,
        hashSecret: config.vnpaySandbox.hashSecret,
        returnUrl: config.vnpaySandbox.returnUrl,
        attemptReference: attempt.vnpTxnRef,
        amountVnd: payment.amountDueVnd,
        orderCreatedAt: order.createdAt,
        createdAt: attempt.createdAt,
        paymentDueAt: payment.paymentDueAt,
        now: new Date(),
        clientIp: attempt.vnpClientIp,
      });
      return { status: 'PENDING', providerRequestReference: attempt.vnpTxnRef, redirectUrl: result.url };
    } catch {
      return { status: 'FAILED_CONFIRMED', failureCode: 'VNPAY_URL_UNAVAILABLE' };
    }
  }
}
