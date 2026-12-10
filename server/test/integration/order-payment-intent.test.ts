import '../helpers/setup-checkout-payment-env.js';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import Cart from '../../src/models/Cart.js';
import {
  addCheckoutCartLine,
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';
import { createCheckoutQuote } from '../../src/checkout/quote-service.js';
import type { CheckoutQuoteRequest } from '../../src/checkout/checkout-validation.js';
import { setInternalOrderServiceTestHooks } from '../../src/orders/order-service.js';
import { createOrderWithPaymentIntent } from '../../src/payments/payment-intent-service.js';
import {
  handoffPaymentAttempt,
  MongoPaymentAttemptStore,
  retryPaymentAttempt,
} from '../../src/payments/payment-orchestration-service.js';
import type { PaymentProvider } from '../../src/payments/payment-provider.js';
import {
  resolvePaymentCapability,
  resolvePlacementReadiness,
} from '../../src/payments/payment-capabilities.js';
import { cancelCustomerOrder } from '../../src/orders/order-expiry-service.js';

after(stopCheckoutApiTest);

let adminSession: CheckoutTestSession;
let localityId = '';
let shippingGroupId = '';

before(async () => {
  await startCheckoutApiTest();
  const admin = await createCheckoutUser('ADMIN');
  adminSession = await loginCheckoutUser(admin.email);
  const shipping = await seedTestOnlyShippingFixture({
    actorId: String(admin._id),
    baseFeeVnd: 100_000n,
    groupSurchargeVnd: 5_000n,
  });
  localityId = shipping.localityId;
  shippingGroupId = shipping.shippingGroupId;
});

async function fixture(label: string) {
  const customer = await createCheckoutUser('CUSTOMER');
  const customerId = String(customer._id);
  const variants = await Promise.all([createCheckoutVariant(), createCheckoutVariant()]);
  for (const variant of variants) {
    const assignment = await checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      {
        shippingGroupId,
      },
      adminSession,
    );
    assert.equal(assignment.status, 200);
  }
  const first = await addCheckoutCartLine(customerId, variants[0]!.variantId);
  const second = await addCheckoutCartLine(customerId, variants[1]!.variantId);
  assert.equal(first.cartId, second.cartId);
  const input: CheckoutQuoteRequest = {
    expectedCartId: second.cartId,
    expectedCartVersion: second.version,
    recipientName: `TEST_ONLY ${label}`,
    phone: '0000000000',
    streetAddress: `TEST_ONLY ${label} address`,
    localityId,
  };
  const quote = await createCheckoutQuote(customerId, input);
  return { customerId, cartId: second.cartId, input, quote, variants };
}

async function counts() {
  return {
    orders: await Order.countDocuments(),
    payments: await Payment.countDocuments(),
    attempts: await PaymentAttempt.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
  };
}

test('Order, snapshots, HELD reservations, cart CAS and initial Payment/Attempt commit atomically; replay recovers both', async () => {
  const testCase = await fixture('intent');
  const result = await createOrderWithPaymentIntent(
    testCase.customerId,
    testCase.input,
    testCase.quote.quoteFingerprint,
    'TEST_ONLY_PAYMENT_INTENT_KEY_001',
    'BANK_TRANSFER',
  );
  assert.equal(result.status, 'CREATED');
  assert.ok(result.order && result.paymentId && result.attemptId);
  const order = await Order.findById(result.order.id).exec();
  const payment = await Payment.findById(result.paymentId).lean().exec();
  const attempt = await PaymentAttempt.findOne({ attemptId: result.attemptId }).lean().exec();
  assert.ok(order && payment && attempt);
  assert.equal(order.items.length, 2);
  assert.equal(order.totalVnd, 50_120_000n);
  assert.equal(payment.orderId.toString(), order._id.toString());
  assert.equal(BigInt(String(payment.amountDueVnd)), order.totalVnd);
  assert.equal(payment.status, 'UNPAID');
  assert.equal(payment.method, 'BANK_TRANSFER');
  assert.equal(payment.paymentDueAt?.getTime(), order.paymentDueAt?.getTime());
  assert.equal(payment.verificationEndsAt?.getTime(), order.verificationEndsAt?.getTime());
  assert.equal(attempt.orderId.toString(), order._id.toString());
  assert.equal(attempt.paymentId.toString(), payment._id.toString());
  assert.equal(attempt.status, 'READY_TO_SUBMIT');
  assert.equal(attempt.method, 'BANK_TRANSFER');
  assert.equal(await InventoryReservation.countDocuments({ orderId: order._id, status: 'HELD' }), 2);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: order._id, kind: 'RESERVATION' }), 2);
  assert.equal((await Cart.findById(testCase.cartId).lean().exec())?.items.length, 0);
  assert.equal(
    await PaymentEvent.countDocuments(),
    0,
    'intent creation must not synthesize a provider event or call a provider.',
  );

  const replay = await createOrderWithPaymentIntent(
    testCase.customerId,
    testCase.input,
    testCase.quote.quoteFingerprint,
    'TEST_ONLY_PAYMENT_INTENT_KEY_001',
    'BANK_TRANSFER',
  );
  assert.equal(replay.status, 'REPLAY');
  assert.equal(replay.order?.id, result.order.id);
  assert.equal(replay.paymentId, result.paymentId);
  assert.equal(replay.attemptId, result.attemptId);
  assert.deepEqual(await counts(), { orders: 1, payments: 1, attempts: 1, reservations: 2, movements: 2 });
});

test('a later-line failure rolls back Order, Payment, Attempt, reservations, movements and cart clear', async () => {
  const testCase = await fixture('line-rollback');
  const before = {
    counts: await counts(),
    cart: await Cart.findById(testCase.cartId).lean().exec(),
    balances: await InventoryBalance.find({
      variantId: { $in: testCase.variants.map((item) => item.variantId) },
    })
      .sort({ variantId: 1 })
      .lean()
      .exec(),
  };
  const restore = setInternalOrderServiceTestHooks({
    beforeReserveLine: ({ index }) => {
      if (index === 1) throw new Error('TEST_ONLY second-line payment intent rollback');
    },
  });
  try {
    await assert.rejects(
      createOrderWithPaymentIntent(
        testCase.customerId,
        testCase.input,
        testCase.quote.quoteFingerprint,
        'TEST_ONLY_PAYMENT_INTENT_LINE_ROLLBACK',
        'BANK_TRANSFER',
      ),
      /TEST_ONLY second-line payment intent rollback/,
    );
  } finally {
    restore();
  }
  assert.deepEqual(await counts(), before.counts);
  assert.deepEqual(await Cart.findById(testCase.cartId).lean().exec(), before.cart);
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: testCase.variants.map((item) => item.variantId) } })
      .sort({ variantId: 1 })
      .lean()
      .exec(),
    before.balances,
  );
});

test('a Payment participant failure rolls back the already-written order and all stock/cart participants', async () => {
  const testCase = await fixture('participant-rollback');
  const before = {
    counts: await counts(),
    cart: await Cart.findById(testCase.cartId).lean().exec(),
    balances: await InventoryBalance.find({
      variantId: { $in: testCase.variants.map((item) => item.variantId) },
    })
      .sort({ variantId: 1 })
      .lean()
      .exec(),
  };
  const restore = setInternalOrderServiceTestHooks({
    afterPaymentSummary: () => {
      throw new Error('TEST_ONLY initial attempt participant failure');
    },
  });
  try {
    await assert.rejects(
      createOrderWithPaymentIntent(
        testCase.customerId,
        testCase.input,
        testCase.quote.quoteFingerprint,
        'TEST_ONLY_PAYMENT_INTENT_PARTICIPANT_ROLLBACK',
        'BANK_TRANSFER',
      ),
      /TEST_ONLY initial attempt participant failure/,
    );
  } finally {
    restore();
  }
  assert.deepEqual(await counts(), before.counts);
  assert.deepEqual(await Cart.findById(testCase.cartId).lean().exec(), before.cart);
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: testCase.variants.map((item) => item.variantId) } })
      .sort({ variantId: 1 })
      .lean()
      .exec(),
    before.balances,
  );
});

test('payment capability revoked after TEST_ONLY preflight is rechecked inside the order transaction', async () => {
  const testCase = await fixture('capability-recheck');
  const preflight = resolvePlacementReadiness(
    resolvePaymentCapability({
      method: 'VNPAY',
      providerId: 'VNPAY',
      providerSelected: true,
      officialContractVerified: true,
      configurationVerified: true,
      environment: 'SANDBOX',
      testEvidencePassed: true,
    }),
    { ready: true },
  );
  assert.equal(preflight.status, 'READY');
  const before = {
    counts: await counts(),
    cart: await Cart.findById(testCase.cartId).lean().exec(),
    balances: await InventoryBalance.find({
      variantId: { $in: testCase.variants.map((item) => item.variantId) },
    })
      .sort({ variantId: 1 })
      .lean()
      .exec(),
  };
  await assert.rejects(
    createOrderWithPaymentIntent(
      testCase.customerId,
      testCase.input,
      testCase.quote.quoteFingerprint,
      'TEST_ONLY_PAYMENT_INTENT_CAPABILITY_REVOKED',
      'VNPAY',
      {
        providerId: 'VNPAY',
        recheckPaymentCapability: async () => ({
          status: 'UNAVAILABLE',
          code: 'PAYMENT_CAPABILITY_UNAVAILABLE',
          missing: ['TEST_ONLY_CAPABILITY_REVOKED'],
        }),
      },
    ),
    { code: 'PAYMENT_CAPABILITY_UNAVAILABLE' },
  );
  assert.deepEqual(await counts(), before.counts);
  assert.deepEqual(await Cart.findById(testCase.cartId).lean().exec(), before.cart);
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: testCase.variants.map((item) => item.variantId) } })
      .sort({ variantId: 1 })
      .lean()
      .exec(),
    before.balances,
  );
});

test('Mongo handoff commits SUBMITTING before provider I/O and a persisted pending replay does not call twice', async () => {
  const testCase = await fixture('handoff');
  const intent = await createOrderWithPaymentIntent(
    testCase.customerId,
    testCase.input,
    testCase.quote.quoteFingerprint,
    'TEST_ONLY_HANDOFF_KEY_001',
    'BANK_TRANSFER',
  );
  let providerCalls = 0;
  const provider: PaymentProvider = {
    method: 'BANK_TRANSFER',
    async submit(input) {
      providerCalls += 1;
      const attempt = await PaymentAttempt.findOne({ attemptId: input.attemptId }).lean().exec();
      const payment = await Payment.findById(input.paymentId).lean().exec();
      assert.equal(attempt?.status, 'SUBMITTING', 'SUBMITTING must be committed before provider I/O begins.');
      assert.equal(payment?.status, 'PENDING');
      assert.equal((await Order.findById(input.orderId).lean().exec())?.status, 'PENDING_PAYMENT');
      return {
        status: 'PENDING',
        providerRequestReference: 'TEST_ONLY_PROVIDER_REQUEST_001',
        redirectUrl: 'https://test-payment.bank.example.test/pay?test=1',
      };
    },
  };
  const store = new MongoPaymentAttemptStore();
  const first = await handoffPaymentAttempt({
    attemptId: intent.attemptId,
    now: new Date(),
    provider,
    store,
  });
  assert.equal(first.status, 'HANDOFF_CREATED');
  assert.equal(providerCalls, 1);
  const persistedAttempt = await PaymentAttempt.findOne({ attemptId: intent.attemptId }).lean().exec();
  const persistedPayment = await Payment.findById(intent.paymentId).lean().exec();
  assert.equal(persistedAttempt?.status, 'PENDING');
  assert.equal(persistedAttempt?.providerRequestReference, 'TEST_ONLY_PROVIDER_REQUEST_001');
  assert.equal(persistedPayment?.status, 'PENDING');
  const orderAfterHandoff = await Order.findById(intent.order.id).lean().exec();
  assert.equal(orderAfterHandoff?.status, 'PENDING_PAYMENT');
  assert.equal(
    orderAfterHandoff?.version,
    1,
    'attempt start shares the Order CAS used by customer cancellation.',
  );
  assert.equal(
    await PaymentEvent.countDocuments(),
    0,
    'a provider handoff is not an inbound receipt or settlement.',
  );

  const replay = await handoffPaymentAttempt({
    attemptId: intent.attemptId,
    now: new Date(),
    provider,
    store,
  });
  assert.equal(replay.status, 'REPLAY');
  assert.equal(providerCalls, 1);
  assert.equal((await Order.findById(intent.order.id).lean().exec())?.version, 1);
});

test('lost provider response and stale SUBMITTING recovery stay UNKNOWN without a second charge', async () => {
  const testCase = await fixture('handoff-unknown');
  const intent = await createOrderWithPaymentIntent(
    testCase.customerId,
    testCase.input,
    testCase.quote.quoteFingerprint,
    'TEST_ONLY_HANDOFF_UNKNOWN_KEY',
    'BANK_TRANSFER',
  );
  let providerCalls = 0;
  const provider: PaymentProvider = {
    method: 'BANK_TRANSFER',
    async submit() {
      providerCalls += 1;
      throw new Error('TEST_ONLY response lost');
    },
  };
  const store = new MongoPaymentAttemptStore();
  const first = await handoffPaymentAttempt({
    attemptId: intent.attemptId,
    now: new Date(),
    provider,
    store,
  });
  assert.equal(first.status, 'UNKNOWN');
  assert.equal(
    (await PaymentAttempt.findOne({ attemptId: intent.attemptId }).lean().exec())?.status,
    'UNKNOWN',
  );
  const replay = await handoffPaymentAttempt({
    attemptId: intent.attemptId,
    now: new Date(),
    provider,
    store,
  });
  assert.equal(replay.status, 'REPLAY');
  assert.equal(providerCalls, 1);

  const secondFixture = await fixture('handoff-restart');
  const secondIntent = await createOrderWithPaymentIntent(
    secondFixture.customerId,
    secondFixture.input,
    secondFixture.quote.quoteFingerprint,
    'TEST_ONLY_HANDOFF_RESTART_KEY',
    'BANK_TRANSFER',
  );
  await PaymentAttempt.updateOne(
    { attemptId: secondIntent.attemptId },
    { $set: { status: 'SUBMITTING', submittedAt: new Date() }, $inc: { version: 1 } },
  ).exec();
  await Payment.updateOne(
    { _id: secondIntent.paymentId },
    { $set: { status: 'PENDING' }, $inc: { version: 1 } },
  ).exec();
  const restarted = await handoffPaymentAttempt({
    attemptId: secondIntent.attemptId,
    now: new Date(),
    provider,
    store,
  });
  assert.equal(restarted.status, 'UNKNOWN');
  assert.equal(
    (await PaymentAttempt.findOne({ attemptId: secondIntent.attemptId }).lean().exec())?.status,
    'UNKNOWN',
  );
  assert.equal(providerCalls, 1, 'recovery must not resubmit an ambiguous attempt.');
});

test('same-method retry needs a definitive failure, preserves the order/deadline and replays one attempt', async () => {
  const testCase = await fixture('same-method-retry');
  const intent = await createOrderWithPaymentIntent(
    testCase.customerId,
    testCase.input,
    testCase.quote.quoteFingerprint,
    'TEST_ONLY_INITIAL_RETRY_KEY',
    'BANK_TRANSFER',
  );
  const store = new MongoPaymentAttemptStore();
  let providerCalls = 0;
  const failedProvider: PaymentProvider = {
    method: 'BANK_TRANSFER',
    async submit() {
      providerCalls += 1;
      return { status: 'FAILED_CONFIRMED', failureCode: 'TEST_ONLY_DECLINED' };
    },
  };
  assert.equal(
    (
      await handoffPaymentAttempt({
        attemptId: intent.attemptId,
        now: new Date(),
        provider: failedProvider,
        store,
      })
    ).status,
    'FAILED_CONFIRMED',
  );
  const orderBefore = await Order.findById(intent.order.id).lean().exec();
  const reservationsBefore = await InventoryReservation.find({ orderId: intent.order.id })
    .sort({ orderItemId: 1 })
    .lean()
    .exec();
  const movementsBefore = await InventoryMovement.countDocuments({ referenceId: intent.order.id });
  const pendingProvider: PaymentProvider = {
    method: 'BANK_TRANSFER',
    async submit() {
      providerCalls += 1;
      return {
        status: 'PENDING',
        providerRequestReference: 'TEST_ONLY_RETRY_REQUEST',
        redirectUrl: 'https://test-payment.bank.example.test/pay?test=retry',
      };
    },
  };

  const retry = await retryPaymentAttempt({
    customerId: testCase.customerId,
    orderId: intent.order.id,
    idempotencyKey: 'TEST_ONLY_RETRY_KEY_001',
    now: new Date(),
    provider: pendingProvider,
    store,
  });
  assert.equal(retry.status, 'HANDOFF_CREATED');
  if (retry.status === 'NOT_CHARGEABLE' || retry.status === 'METHOD_MISMATCH') return;
  assert.notEqual(retry.attempt.attemptId, intent.attemptId);
  assert.equal(retry.attempt.method, 'BANK_TRANSFER');
  const replay = await retryPaymentAttempt({
    customerId: testCase.customerId,
    orderId: intent.order.id,
    idempotencyKey: 'TEST_ONLY_RETRY_KEY_001',
    now: new Date(),
    provider: pendingProvider,
    store,
  });
  assert.equal(replay.status, 'REPLAY');
  assert.equal(providerCalls, 2);

  const changedKey = await retryPaymentAttempt({
    customerId: testCase.customerId,
    orderId: intent.order.id,
    idempotencyKey: 'TEST_ONLY_RETRY_KEY_002',
    now: new Date(),
    provider: pendingProvider,
    store,
  });
  assert.equal(changedKey.status, 'NOT_CHARGEABLE', 'pending result blocks another charge retry.');
  const atDeadline = await retryPaymentAttempt({
    customerId: testCase.customerId,
    orderId: intent.order.id,
    idempotencyKey: 'TEST_ONLY_RETRY_KEY_003',
    now: orderBefore!.paymentDueAt!,
    provider: pendingProvider,
    store,
  });
  assert.equal(atDeadline.status, 'NOT_CHARGEABLE');
  assert.equal(providerCalls, 2);
  assert.equal(await Order.countDocuments({ _id: intent.order.id }), 1);
  assert.equal(await PaymentAttempt.countDocuments({ paymentId: intent.paymentId }), 2);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: intent.order.id }), movementsBefore);
  assert.deepEqual(
    await InventoryReservation.find({ orderId: intent.order.id }).sort({ orderItemId: 1 }).lean().exec(),
    reservationsBefore,
  );
  const orderAfter = await Order.findById(intent.order.id).lean().exec();
  assert.equal(orderAfter?.status, 'PENDING_PAYMENT');
  assert.equal(orderAfter?.paymentDueAt?.getTime(), orderBefore?.paymentDueAt?.getTime());
  assert.equal(orderAfter?.verificationEndsAt?.getTime(), orderBefore?.verificationEndsAt?.getTime());
});

test('CUSTOMER cancellation can win after an ambiguous handoff starts and handoff cannot reopen the Order', async () => {
  const testCase = await fixture('cancel-handoff-race');
  const intent = await createOrderWithPaymentIntent(
    testCase.customerId,
    testCase.input,
    testCase.quote.quoteFingerprint,
    'TEST_ONLY_CANCEL_HANDOFF_KEY',
    'BANK_TRANSFER',
  );
  let cancelResult: Awaited<ReturnType<typeof cancelCustomerOrder>> | undefined;
  const provider: PaymentProvider = {
    method: 'BANK_TRANSFER',
    async submit() {
      cancelResult = await cancelCustomerOrder(testCase.customerId, intent.order.id);
      return { status: 'UNKNOWN' };
    },
  };
  const handoff = await handoffPaymentAttempt({
    attemptId: intent.attemptId,
    now: new Date(),
    provider,
    store: new MongoPaymentAttemptStore(),
  });
  assert.equal(handoff.status, 'UNKNOWN');
  assert.equal(cancelResult?.status, 'CANCELLED');
  assert.equal((await Order.findById(intent.order.id).lean().exec())?.status, 'CANCELLED');
  assert.equal((await Payment.findById(intent.paymentId).lean().exec())?.status, 'PENDING');
  assert.equal(
    (await PaymentAttempt.findOne({ attemptId: intent.attemptId }).lean().exec())?.status,
    'UNKNOWN',
  );
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: intent.order.id, status: 'RELEASED' }),
    2,
  );
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: intent.order.id, kind: 'RESERVATION_RELEASE' }),
    2,
  );
});
test('late handoff result cannot overwrite a settlement that committed while provider was responding', async () => {
  const testCase = await fixture('settlement-handoff-race');
  const intent = await createOrderWithPaymentIntent(
    testCase.customerId,
    testCase.input,
    testCase.quote.quoteFingerprint,
    'TEST_ONLY_SETTLEMENT_HANDOFF',
    'BANK_TRANSFER',
  );
  const provider: PaymentProvider = {
    method: 'BANK_TRANSFER',
    async submit() {
      await Payment.updateOne(
        { _id: intent.paymentId },
        {
          $set: { status: 'PAID', verifiedReceivedAmountVnd: BigInt(intent.order.totalVnd) },
          $inc: { version: 1 },
        },
      );
      await Order.updateOne(
        { _id: intent.order.id },
        { $set: { status: 'CONFIRMED' }, $inc: { version: 1 } },
      );
      return {
        status: 'PENDING',
        providerRequestReference: 'TEST_ONLY_LATE_HANDOFF',
        redirectUrl: 'https://test-payment.bank.example.test/pay?test=late',
      };
    },
  };
  await handoffPaymentAttempt({
    attemptId: intent.attemptId,
    now: new Date(),
    provider,
    store: new MongoPaymentAttemptStore(),
  });
  assert.equal((await Order.findById(intent.order.id))?.status, 'CONFIRMED');
  assert.equal((await Payment.findById(intent.paymentId))?.status, 'PAID');
});
