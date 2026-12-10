import mongoose, { Types } from 'mongoose';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import { checkoutUnavailable } from '../checkout/checkout-errors.js';
import { orderConflict } from '../orders/order-errors.js';
import {
  createInternalOrder,
  type InternalOrderResult,
  type PaymentCapabilityRecheck,
} from '../orders/order-service.js';
import type { CheckoutQuoteRequest } from '../checkout/checkout-validation.js';
import type { PaymentMethod } from './payment-capabilities.js';

export interface OrderPaymentIntentResult {
  status: 'CREATED' | 'REPLAY';
  order: InternalOrderResult;
  paymentId: string;
  attemptId: string;
  paymentStatus: string;
  attemptStatus: string;
}

/**
 * Extends the existing 007 order transaction with a local Payment/READY_TO_SUBMIT participant.
 * It does not call a provider, create a receipt or treat the intent/handoff as a successful payment.
 */
export async function createOrderWithPaymentIntent(
  customerIdValue: string,
  quoteRequest: CheckoutQuoteRequest,
  confirmedQuoteFingerprint: string,
  idempotencyKey: string,
  method: PaymentMethod,
  options: {
    providerId?: string | null;
    paymentClientIp?: string | null;
    recheckPaymentCapability?: PaymentCapabilityRecheck;
  } = {},
): Promise<OrderPaymentIntentResult> {
  if (method === 'ADMIN_DEMO_FIXTURE') {
    throw checkoutUnavailable(
      'PAYMENT_CAPABILITY_UNAVAILABLE',
      'Dữ liệu thanh toán mẫu không dùng cho đặt hàng hoặc handoff.',
    );
  }
  if (!options.recheckPaymentCapability && !isGuardedCheckoutTestHarness()) {
    throw checkoutUnavailable(
      'PAYMENT_CAPABILITY_UNAVAILABLE',
      'Chức năng payment intent chỉ chạy khi phương thức thanh toán đã được xác minh.',
    );
  }
  const order = await createInternalOrder(
    customerIdValue,
    quoteRequest,
    confirmedQuoteFingerprint,
    idempotencyKey,
    {
      paymentMethod: method,
      paymentProviderId: options.providerId ?? (method === 'LOCAL_SIMULATOR' ? 'LOCAL_SIMULATOR' : null),
      paymentClientIp: options.paymentClientIp,
      recheckPaymentCapability: options.recheckPaymentCapability,
    },
  );
  const payment = await Payment.findOne({ orderId: new Types.ObjectId(order.id) }).exec();
  if (!payment || payment.method !== method) {
    throw orderConflict('PAYMENT_INTENT_INCOMPLETE', 'Không khôi phục được payment intent gắn với đơn hàng.');
  }
  const attempt = await PaymentAttempt.findOne({
    paymentId: payment._id,
    idempotencyKey: `initial:${idempotencyKey}`,
  }).exec();
  if (!attempt)
    throw orderConflict('PAYMENT_INTENT_INCOMPLETE', 'Không khôi phục được attempt ban đầu của đơn hàng.');
  return {
    status: order.idempotent ? 'REPLAY' : 'CREATED',
    order,
    paymentId: String(payment._id),
    attemptId: attempt.attemptId,
    paymentStatus: payment.status,
    attemptStatus: attempt.status,
  };
}

function isGuardedCheckoutTestHarness(): boolean {
  return (
    process.env.NODE_ENV === 'test' &&
    /^webselling_auth_checkout_[a-z0-9_-]+_test$/.test(mongoose.connection.name)
  );
}
