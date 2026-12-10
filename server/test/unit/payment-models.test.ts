import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import Payment from '../../src/models/Payment.js';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import PaymentReconciliation from '../../src/models/PaymentReconciliation.js';
import RefundCase from '../../src/models/RefundCase.js';
import Order from '../../src/models/Order.js';

function requirePath(
  model: {
    schema: {
      path(name: string): { isRequired?: boolean; instance?: string; enumValues?: string[] } | undefined;
    };
  },
  name: string,
) {
  const field = model.schema.path(name);
  assert.ok(field, `expected schema field ${name}`);
  return field;
}

test('Payment requires its order link, immutable method and backend due amount', () => {
  const orderId = requirePath(Payment, 'orderId');
  assert.equal(orderId.isRequired, true);
  const method = requirePath(Payment, 'method');
  assert.deepEqual(method.enumValues, [
    'BANK_TRANSFER',
    'LOCAL_SIMULATOR',
    'ADMIN_DEMO_FIXTURE',
    'COD',
    'VNPAY',
  ]);
  assert.equal(requirePath(Payment, 'amountDueVnd').instance, 'BigInt');
  assert.equal(requirePath(Payment, 'paymentDueAt').instance, 'Date');
  assert.equal(requirePath(Payment, 'verificationEndsAt').instance, 'Date');
});

test('PaymentAttempt status is limited to the approved normalized lifecycle', () => {
  assert.deepEqual(requirePath(PaymentAttempt, 'status').enumValues, [
    'READY_TO_SUBMIT',
    'SUBMITTING',
    'PENDING',
    'UNKNOWN',
    'FAILED_CONFIRMED',
    'SUCCEEDED_VERIFIED',
    'CANCELLED',
    'EXPIRED',
  ]);
  assert.equal(requirePath(PaymentAttempt, 'idempotencyKey').isRequired, true);
});

test('local simulator Payment/Attempt/Order are persistently marked with their separate provider identity', () => {
  assert.deepEqual(requirePath(Payment, 'method').enumValues, [
    'BANK_TRANSFER',
    'LOCAL_SIMULATOR',
    'ADMIN_DEMO_FIXTURE',
    'COD',
    'VNPAY',
  ]);
  assert.deepEqual(requirePath(PaymentAttempt, 'method').enumValues, [
    'BANK_TRANSFER',
    'LOCAL_SIMULATOR',
    'ADMIN_DEMO_FIXTURE',
    'VNPAY',
  ]);
  assert.equal(requirePath(Payment, 'providerId').instance, 'String');
  assert.equal(requirePath(PaymentAttempt, 'providerId').instance, 'String');
  assert.equal(requirePath(Payment, 'demoOnly').isRequired, true);
  assert.equal(requirePath(PaymentAttempt, 'demoOnly').isRequired, true);
  assert.equal(requirePath(Order, 'demoOnly').isRequired, true);
  assert.deepEqual(requirePath(Order, 'simulationProviderId').enumValues, ['LOCAL_SIMULATOR']);
});

test('a full-refund simulation can be visibly demo-only without fabricating a real ADMIN transfer confirmation', async () => {
  const fixture = new RefundCase({
    orderId: new Types.ObjectId(),
    paymentId: new Types.ObjectId(),
    receiptEventIds: [],
    demoOnly: true,
    targetAmountVnd: 100n,
    amountRefundedVnd: 100n,
    reason: 'PAYMENT_AFTER_CANCELLATION',
    status: 'REFUNDED',
    createdBy: new Types.ObjectId(),
    refundConfirmedBy: null,
    refundedAt: null,
    eventIds: [],
    version: 0,
  });
  await assert.doesNotReject(fixture.validate());
  fixture.demoOnly = false;
  await assert.rejects(fixture.validate());
});

test('PaymentEvent distinguishes provider identities and stores VND receipt data as BigInt', () => {
  assert.deepEqual(requirePath(PaymentEvent, 'eventKind').enumValues, [
    'PROVIDER_STATUS',
    'ATTEMPT_STATUS_TRANSITION',
    'PAYMENT_STATUS_TRANSITION',
    'VERIFIED_RECEIPT',
    'ADMIN_RECONCILIATION',
    'REFUND_TRANSFER_CONFIRMED',
    'RETURN_REFUND_TRANSFER_CONFIRMED',
    'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
    'PROVIDER_REFUND_CONFIRMED',
    'REJECTED_DELIVERY',
  ]);
  assert.equal(requirePath(PaymentEvent, 'providerTransactionId').instance, 'String');
  assert.equal(requirePath(PaymentEvent, 'providerAccountScope').instance, 'String');
  assert.equal(requirePath(PaymentEvent, 'amountVnd').instance, 'BigInt');
  assert.equal(requirePath(PaymentEvent, 'receivedAt').instance, 'Date');
  assert.equal(requirePath(PaymentEvent, 'verifiedAt').instance, 'Date');
});

test('PaymentReconciliation uses its approved review statuses and receipt references', () => {
  assert.deepEqual(requirePath(PaymentReconciliation, 'status').enumValues, [
    'OPEN',
    'CONFIRMED_PAID',
    'LATE_REFUND_REQUIRED',
    'SURPLUS_REFUND_REQUIRED',
    'CLOSED_NO_MATCH',
  ]);
  assert.equal(requirePath(PaymentReconciliation, 'receiptEventIds').instance, 'Array');
  assert.equal(requirePath(PaymentReconciliation, 'expectedOrderVersion').instance, 'Number');
});

test('RefundCase records a bounded target, cumulative paid amount and actual transfer status', () => {
  assert.deepEqual(requirePath(RefundCase, 'status').enumValues, [
    'PENDING_REVIEW',
    'PARTIALLY_REFUNDED',
    'REFUNDED',
  ]);
  assert.equal(requirePath(RefundCase, 'targetAmountVnd').instance, 'BigInt');
  assert.equal(requirePath(RefundCase, 'amountRefundedVnd').instance, 'BigInt');
  assert.equal(requirePath(RefundCase, 'createdBy').isRequired, true);
  assert.notEqual(requirePath(RefundCase, 'refundConfirmedBy').isRequired, true);
});

test('payment models reject invalid enum values and negative or overflowing VND', () => {
  const paymentError = new Payment({
    orderId: new Types.ObjectId(),
    customerId: new Types.ObjectId(),
    method: 'INVALID',
    status: 'REFUNDED',
    amountDueVnd: -1n,
    paymentDueAt: new Date(),
    verificationEndsAt: new Date(),
  }).validateSync();
  assert.ok(paymentError?.errors.method);
  assert.ok(paymentError?.errors.status);
  assert.ok(paymentError?.errors.amountDueVnd);

  const overflowPaymentError = new Payment({
    orderId: new Types.ObjectId(),
    customerId: new Types.ObjectId(),
    method: 'VNPAY',
    status: 'UNPAID',
    amountDueVnd: 9_223_372_036_854_775_808n,
    paymentDueAt: new Date(),
    verificationEndsAt: new Date(),
  }).validateSync();
  assert.ok(overflowPaymentError?.errors.amountDueVnd);

  const attemptError = new PaymentAttempt({
    paymentId: new Types.ObjectId(),
    orderId: new Types.ObjectId(),
    attemptId: 'attempt',
    method: 'COD',
    idempotencyKey: 'retry',
    status: 'PAID',
    createdAt: new Date(),
    expiresAt: new Date(),
  }).validateSync();
  assert.ok(attemptError?.errors.method);
  assert.ok(attemptError?.errors.status);
});

test('refund model rejects cumulative transfers above the backend target', async () => {
  const error = await new RefundCase({
    orderId: new Types.ObjectId(),
    paymentId: new Types.ObjectId(),
    receiptEventIds: [new Types.ObjectId()],
    targetAmountVnd: 100n,
    amountRefundedVnd: 101n,
    reason: 'PD05_SURPLUS',
    status: 'PARTIALLY_REFUNDED',
    createdBy: new Types.ObjectId(),
  })
    .validate()
    .then(
      () => undefined,
      (validationError: unknown) => validationError as { errors?: Record<string, unknown> },
    );
  assert.ok(error?.errors.amountRefundedVnd);
});

test('REFUNDED requires ADMIN actor and actual transfer time while review states may remain unconfirmed', async () => {
  const reviewed = new RefundCase({
    orderId: new Types.ObjectId(),
    paymentId: new Types.ObjectId(),
    targetAmountVnd: 100n,
    receiptEventIds: [],
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'PENDING_REVIEW',
    createdBy: new Types.ObjectId(),
  });
  await reviewed.validate();

  const falselyRefunded = new RefundCase({
    orderId: new Types.ObjectId(),
    paymentId: new Types.ObjectId(),
    targetAmountVnd: 100n,
    receiptEventIds: [],
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'REFUNDED',
    createdBy: new Types.ObjectId(),
  });
  const validationError = await falselyRefunded.validate().then(
    () => undefined,
    (error: unknown) => error as { errors?: Record<string, unknown> },
  );
  assert.ok(validationError?.errors?.status || validationError?.errors?.amountRefundedVnd);
});
