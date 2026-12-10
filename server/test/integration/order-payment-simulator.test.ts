import assert from 'node:assert/strict';
import test from 'node:test';

// The runner gives this file a unique guarded _test database before any server/config import.
process.env.LOCAL_PAYMENT_SIMULATOR_ENABLED = 'true';

const checkoutApi = await import('../helpers/checkout-api.js');
const { createCheckoutQuote } = await import('../../src/checkout/quote-service.js');
const { createReceiptSettlementProcessor, ingestVerifiedPaymentEvent } =
  await import('../../src/payments/payment-event-service.js');
const { executeLocalPaymentSimulatorAction } =
  await import('../../src/payments/local-payment-simulator-service.js');
const { seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const Variant = (await import('../../src/models/Variant.js')).default;
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const InventoryBalance = (await import('../../src/models/InventoryBalance.js')).default;
const InventoryReservation = (await import('../../src/models/InventoryReservation.js')).default;
const PaymentEvent = (await import('../../src/models/PaymentEvent.js')).default;
const Order = (await import('../../src/models/Order.js')).default;
const { config } = await import('../../src/config.js');
const { createOrderWithPaymentIntent } = await import('../../src/payments/payment-intent-service.js');
const { handoffPaymentAttempt, MongoPaymentAttemptStore } =
  await import('../../src/payments/payment-orchestration-service.js');
const { getConfiguredPaymentProvider } = await import('../../src/payments/payment-provider.js');

// Old simulator payments remain processable, but new public checkout no longer creates them.
async function legacySimulatorFixture(
  customerId: string,
  input: Parameters<typeof createCheckoutQuote>[1],
  fingerprint: string,
  key: string,
) {
  const intent = await createOrderWithPaymentIntent(customerId, input, fingerprint, key, 'LOCAL_SIMULATOR', {
    providerId: 'LOCAL_SIMULATOR',
  });
  const provider = getConfiguredPaymentProvider('LOCAL_SIMULATOR');
  assert.ok(provider);
  const handoff = await handoffPaymentAttempt({
    attemptId: intent.attemptId,
    now: new Date(),
    provider,
    store: new MongoPaymentAttemptStore(),
  });
  return { id: intent.order.id, handoffStatus: handoff.status };
}

test('local simulator action route authenticates the CUSTOMER before resolving an order', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const response = await checkoutApi.checkoutApiRequest(
      '/api/orders/65f000000000000000000001/local-simulator/actions',
      'POST',
      { scenario: 'SUCCESS', idempotencyKey: 'TEST_ONLY_UNAUTH_SIM_ACTION' },
    );
    assert.equal(response.status, 401, 'simulator action must not be exposed to guests');
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});

test('local simulator action route requires CSRF from an authenticated CUSTOMER', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const customer = await checkoutApi.createCheckoutUser('CUSTOMER');
    const session = await checkoutApi.loginCheckoutUser(customer.email);
    const response = await checkoutApi.checkoutApiRequest(
      '/api/orders/65f000000000000000000001/local-simulator/actions',
      'POST',
      { scenario: 'SUCCESS', idempotencyKey: 'TEST_ONLY_NO_CSRF_SIM_ACTION' },
      { ...session, csrfToken: '' },
    );
    assert.equal(response.status, 403, 'simulator mutations must enforce CSRF before looking up the order');
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});

test('legacy guarded local-simulator order retains handoff and owner-authorized processing', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const admin = await checkoutApi.createCheckoutUser('ADMIN');
    const customer = await checkoutApi.createCheckoutUser('CUSTOMER');
    const adminSession = await checkoutApi.loginCheckoutUser(admin.email);
    const customerSession = await checkoutApi.loginCheckoutUser(customer.email);
    const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
    const variant = await checkoutApi.createCheckoutVariant();
    const assignment = await checkoutApi.checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      {
        shippingGroupId: shipping.shippingGroupId,
      },
      adminSession,
    );
    assert.equal(assignment.status, 200);
    const cart = await checkoutApi.addCheckoutCartLine(String(customer._id), variant.variantId);
    const quoteInput = {
      expectedCartId: cart.cartId,
      expectedCartVersion: cart.version,
      recipientName: 'TEST_ONLY demo customer',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY demo address',
      localityId: shipping.localityId,
    };
    const quote = await createCheckoutQuote(String(customer._id), quoteInput);
    const legacy = await legacySimulatorFixture(
      String(customer._id),
      quoteInput,
      quote.quoteFingerprint,
      'TEST_ONLY_LOCAL_SIM_ORDER_01',
    );
    const response = await checkoutApi.checkoutApiRequest(
      `/api/orders/${legacy.id}`,
      'GET',
      undefined,
      customerSession,
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      order: {
        id: string;
        status: string;
        simulationProviderId?: string | null;
        paymentSummary: {
          method: string;
          providerId?: string | null;
          status: string;
          attempts: Array<{ method: string; providerId?: string | null; status: string }>;
        };
      };
    };
    assert.equal(body.order.status, 'PENDING_PAYMENT');
    assert.equal(body.order.simulationProviderId, 'LOCAL_SIMULATOR');
    assert.equal(body.order.paymentSummary.method, 'LOCAL_SIMULATOR');
    assert.equal(body.order.paymentSummary.providerId, 'LOCAL_SIMULATOR');
    assert.equal(body.order.paymentSummary.status, 'PENDING');
    assert.equal(body.order.paymentSummary.attempts[0]?.providerId, 'LOCAL_SIMULATOR');
    assert.equal(body.order.paymentSummary.attempts[0]?.status, 'PENDING');
    assert.equal(legacy.handoffStatus, 'HANDOFF_CREATED');
    assert.equal((await Variant.findById(variant.variantId).lean().exec())?.sku, variant.sku);

    const otherCustomer = await checkoutApi.createCheckoutUser('CUSTOMER');
    const otherSession = await checkoutApi.loginCheckoutUser(otherCustomer.email);
    const wrongOwnerAction = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'SUCCESS',
        idempotencyKey: 'TEST_ONLY_WRONG_OWNER_ACTION',
      },
      otherSession,
    );
    assert.equal(wrongOwnerAction.status, 404);

    config.localPaymentSimulatorEnabled = false;
    const disabledAction = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'SUCCESS',
        idempotencyKey: 'TEST_ONLY_DISABLED_SIM_ACTION',
      },
      customerSession,
    );
    config.localPaymentSimulatorEnabled = true;
    assert.equal(disabledAction.status, 503);

    const paymentForGuard = await Payment.findOne({ orderId: body.order.id }).lean().exec();
    assert.ok(paymentForGuard);
    await Payment.collection.updateOne({ _id: paymentForGuard._id }, { $set: { providerId: 'VNPAY' } });
    const crossProviderAction = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'SUCCESS',
        idempotencyKey: 'TEST_ONLY_CROSS_PROVIDER_ACTION',
      },
      customerSession,
    );
    await Payment.collection.updateOne(
      { _id: paymentForGuard._id },
      { $set: { providerId: 'LOCAL_SIMULATOR' } },
    );
    assert.equal(crossProviderAction.status, 409);

    const forgedResultAction = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'SUCCESS',
        idempotencyKey: 'TEST_ONLY_FORGED_RESULT_ACTION',
        amountVnd: '1',
        receivedAt: '2026-11-03T12:00:00.000Z',
        status: 'PAID',
      },
      customerSession,
    );
    assert.equal(forgedResultAction.status, 400);
    const initialAttemptCount = await PaymentAttempt.countDocuments({ orderId: body.order.id });
    const initialEventCount = await PaymentEvent.countDocuments({
      orderId: body.order.id,
      provider: 'LOCAL_SIMULATOR',
    });
    const queryBeforeAction = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'QUERY',
        idempotencyKey: 'TEST_ONLY_QUERY_INITIAL',
      },
      customerSession,
    );
    assert.equal(queryBeforeAction.status, 200);
    assert.equal(((await queryBeforeAction.json()) as { status: string }).status, 'PENDING');
    assert.equal(await PaymentAttempt.countDocuments({ orderId: body.order.id }), initialAttemptCount);
    assert.equal(
      await PaymentEvent.countDocuments({ orderId: body.order.id, provider: 'LOCAL_SIMULATOR' }),
      initialEventCount,
    );

    const failure = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'FAILURE',
        idempotencyKey: 'TEST_ONLY_SIM_ACTION_FAILURE_01',
      },
      customerSession,
    );
    assert.equal(failure.status, 200);
    assert.equal(((await failure.json()) as { status: string }).status, 'FAILED_CONFIRMED');
    assert.equal((await Payment.findOne({ orderId: body.order.id }).lean().exec())?.status, 'FAILED');

    const retry = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/payment-attempts`,
      'POST',
      {
        idempotencyKey: 'TEST_ONLY_SIM_RETRY_01',
      },
      customerSession,
    );
    assert.equal(retry.status, 200);
    assert.equal(((await retry.json()) as { attempt: { status: string } }).attempt.status, 'PENDING');
    assert.equal(await PaymentAttempt.countDocuments({ orderId: body.order.id }), initialAttemptCount + 1);
    assert.equal(
      await PaymentAttempt.countDocuments({ orderId: body.order.id, providerId: 'LOCAL_SIMULATOR' }),
      initialAttemptCount + 1,
    );

    const pending = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'PENDING',
        idempotencyKey: 'TEST_ONLY_SIM_ACTION_PENDING_01',
      },
      customerSession,
    );
    assert.equal(pending.status, 200);
    assert.equal(((await pending.json()) as { status: string }).status, 'PENDING');
    const unknown = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'TIMEOUT_UNKNOWN',
        idempotencyKey: 'TEST_ONLY_SIM_ACTION_UNKNOWN_01',
      },
      customerSession,
    );
    assert.equal(unknown.status, 200);
    assert.equal(((await unknown.json()) as { status: string }).status, 'UNKNOWN');
    const queryUnknown = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'QUERY',
        idempotencyKey: 'TEST_ONLY_QUERY_UNKNOWN',
      },
      customerSession,
    );
    assert.equal(((await queryUnknown.json()) as { status: string }).status, 'UNKNOWN');
    assert.equal(await PaymentAttempt.countDocuments({ orderId: body.order.id }), initialAttemptCount + 1);

    const lateReceipt = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'LATE_RECEIPT',
        idempotencyKey: 'TEST_ONLY_SIM_LATE_RECEIPT_01',
      },
      customerSession,
    );
    assert.equal(lateReceipt.status, 200);
    assert.equal(((await lateReceipt.json()) as { status: string }).status, 'RECONCILIATION_REQUIRED');
    assert.equal((await Payment.findOne({ orderId: body.order.id }).lean().exec())?.status, 'PENDING');
    assert.equal((await Order.findById(body.order.id).lean().exec())?.status, 'PENDING_PAYMENT');

    const balanceBefore = await InventoryBalance.findOne({ variantId: variant.variantId }).lean().exec();
    assert.ok(balanceBefore);
    const action = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'SUCCESS',
        idempotencyKey: 'TEST_ONLY_SIM_ACTION_SUCCESS_01',
      },
      customerSession,
    );
    assert.equal(
      action.status,
      200,
      'owner-authorized simulator action must be available only after local handoff',
    );
    const actionBody = (await action.json()) as { status: string; eventId: string; duplicate: boolean };
    assert.equal(actionBody.status, 'SUCCEEDED_VERIFIED');
    assert.equal(actionBody.duplicate, false);

    const readOrder = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}`,
      'GET',
      undefined,
      customerSession,
    );
    assert.equal(readOrder.status, 200);
    const orderBody = (await readOrder.json()) as {
      order: {
        status: string;
        paymentSummary: { status: string; attempts: Array<{ status: string; providerId: string }> };
      };
    };
    assert.equal(orderBody.order.status, 'CONFIRMED');
    assert.equal(orderBody.order.paymentSummary.status, 'PAID');
    assert.equal(orderBody.order.paymentSummary.attempts.at(-1)?.status, 'SUCCEEDED_VERIFIED');
    assert.equal(orderBody.order.paymentSummary.attempts.at(-1)?.providerId, 'LOCAL_SIMULATOR');
    assert.deepEqual(
      (await InventoryReservation.find({ orderId: body.order.id }).distinct('status')).sort(),
      ['ALLOCATED'],
    );
    const balanceAfter = await InventoryBalance.findOne({ variantId: variant.variantId }).lean().exec();
    assert.equal(String(balanceAfter?.onHand), String(balanceBefore.onHand));
    assert.equal(String(balanceAfter?.reserved), String(balanceBefore.reserved));

    const eventCountBeforeReplay = await PaymentEvent.countDocuments({
      orderId: body.order.id,
      provider: 'LOCAL_SIMULATOR',
    });
    const idempotentReplay = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'SUCCESS',
        idempotencyKey: 'TEST_ONLY_SIM_ACTION_SUCCESS_01',
      },
      customerSession,
    );
    assert.equal(idempotentReplay.status, 200);
    const idempotentReplayBody = (await idempotentReplay.json()) as {
      status: string;
      eventId: string;
      duplicate: boolean;
    };
    assert.equal(idempotentReplayBody.status, 'SUCCEEDED_VERIFIED');
    assert.equal(idempotentReplayBody.eventId, actionBody.eventId);
    assert.equal(idempotentReplayBody.duplicate, true);
    assert.equal(
      await PaymentEvent.countDocuments({ orderId: body.order.id, provider: 'LOCAL_SIMULATOR' }),
      eventCountBeforeReplay,
    );

    const replay = await checkoutApi.checkoutApiRequest(
      `/api/orders/${body.order.id}/local-simulator/actions`,
      'POST',
      {
        scenario: 'DUPLICATE_CALLBACK',
        idempotencyKey: 'TEST_ONLY_SIM_ACTION_DUPLICATE_01',
      },
      customerSession,
    );
    assert.equal(replay.status, 200);
    const replayBody = (await replay.json()) as { status: string; eventId: string; duplicate: boolean };
    assert.equal(replayBody.status, 'SUCCEEDED_VERIFIED');
    assert.equal(replayBody.eventId, actionBody.eventId);
    assert.equal(replayBody.duplicate, true);
    assert.equal(
      await PaymentEvent.countDocuments({ orderId: body.order.id, provider: 'LOCAL_SIMULATOR' }),
      eventCountBeforeReplay,
    );
    assert.equal((await Payment.findOne({ orderId: body.order.id }).lean().exec())?.status, 'PAID');
    assert.equal(
      (await PaymentAttempt.findOne({ orderId: body.order.id }).sort({ createdAt: -1 }).lean().exec())
        ?.status,
      'SUCCEEDED_VERIFIED',
    );
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});

test('late local-simulator receipt after CUSTOMER cancellation stays reconciliation-only', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const admin = await checkoutApi.createCheckoutUser('ADMIN');
    const customer = await checkoutApi.createCheckoutUser('CUSTOMER');
    const adminSession = await checkoutApi.loginCheckoutUser(admin.email);
    const customerSession = await checkoutApi.loginCheckoutUser(customer.email);
    const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
    const variant = await checkoutApi.createCheckoutVariant();
    const assignment = await checkoutApi.checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      {
        shippingGroupId: shipping.shippingGroupId,
      },
      adminSession,
    );
    assert.equal(assignment.status, 200);
    const cart = await checkoutApi.addCheckoutCartLine(String(customer._id), variant.variantId);
    const quoteInput = {
      expectedCartId: cart.cartId,
      expectedCartVersion: cart.version,
      recipientName: 'TEST_ONLY cancel customer',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY cancel address',
      localityId: shipping.localityId,
    };
    const quote = await createCheckoutQuote(String(customer._id), quoteInput);
    const orderId = (
      await legacySimulatorFixture(
        String(customer._id),
        quoteInput,
        quote.quoteFingerprint,
        'TEST_ONLY_LOCAL_SIM_CANCEL_ORDER_01',
      )
    ).id;

    const unknown = await checkoutApi.checkoutApiRequest(
      `/api/orders/${orderId}/local-simulator/actions`,
      'POST',
      {
        scenario: 'TIMEOUT_UNKNOWN',
        idempotencyKey: 'TEST_ONLY_CANCEL_UNKNOWN_01',
      },
      customerSession,
    );
    assert.equal(unknown.status, 200);
    const beforeCancelResponse = await checkoutApi.checkoutApiRequest(
      `/api/orders/${orderId}`,
      'GET',
      undefined,
      customerSession,
    );
    const beforeCancel = (await beforeCancelResponse.json()) as {
      order: { version: number; status: string };
    };
    assert.equal(beforeCancel.order.status, 'PENDING_PAYMENT');
    const cancel = await checkoutApi.checkoutApiRequest(
      `/api/orders/${orderId}/cancel`,
      'POST',
      {
        expectedVersion: beforeCancel.order.version,
      },
      customerSession,
    );
    assert.equal(cancel.status, 200);
    assert.equal((await Order.findById(orderId).lean().exec())?.status, 'CANCELLED');
    assert.deepEqual(await InventoryReservation.find({ orderId }).distinct('status'), ['RELEASED']);
    const balanceAfterCancel = await InventoryBalance.findOne({ variantId: variant.variantId }).lean().exec();
    assert.ok(balanceAfterCancel);

    const late = await checkoutApi.checkoutApiRequest(
      `/api/orders/${orderId}/local-simulator/actions`,
      'POST',
      {
        scenario: 'LATE_RECEIPT',
        idempotencyKey: 'TEST_ONLY_CANCEL_LATE_RECEIPT_01',
      },
      customerSession,
    );
    assert.equal(late.status, 200);
    assert.equal(((await late.json()) as { status: string }).status, 'RECONCILIATION_REQUIRED');
    assert.equal((await Order.findById(orderId).lean().exec())?.status, 'CANCELLED');
    assert.equal((await Payment.findOne({ orderId }).lean().exec())?.status, 'PENDING');
    assert.deepEqual(await InventoryReservation.find({ orderId }).distinct('status'), ['RELEASED']);
    const balanceAfterLate = await InventoryBalance.findOne({ variantId: variant.variantId }).lean().exec();
    assert.equal(String(balanceAfterLate?.onHand), String(balanceAfterCancel.onHand));
    assert.equal(String(balanceAfterLate?.reserved), String(balanceAfterCancel.reserved));

    const delayed = await checkoutApi.checkoutApiRequest(
      `/api/orders/${orderId}/local-simulator/actions`,
      'POST',
      {
        scenario: 'DELAYED_CALLBACK',
        idempotencyKey: 'TEST_ONLY_CANCEL_DELAYED_CALLBACK_01',
      },
      customerSession,
    );
    assert.equal(delayed.status, 200);
    assert.equal(((await delayed.json()) as { status: string }).status, 'RECONCILIATION_REQUIRED');
    assert.equal((await Order.findById(orderId).lean().exec())?.status, 'CANCELLED');
    assert.equal((await Payment.findOne({ orderId }).lean().exec())?.status, 'PENDING');
    const balanceAfterDelayed = await InventoryBalance.findOne({ variantId: variant.variantId })
      .lean()
      .exec();
    assert.equal(String(balanceAfterDelayed?.onHand), String(balanceAfterCancel.onHand));
    assert.equal(String(balanceAfterDelayed?.reserved), String(balanceAfterCancel.reserved));
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});

test('recovery settlement processes a durable local receipt without bank-feed configuration', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const admin = await checkoutApi.createCheckoutUser('ADMIN');
    const customer = await checkoutApi.createCheckoutUser('CUSTOMER');
    const adminSession = await checkoutApi.loginCheckoutUser(admin.email);
    const customerSession = await checkoutApi.loginCheckoutUser(customer.email);
    const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
    const variant = await checkoutApi.createCheckoutVariant();
    const assignment = await checkoutApi.checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      {
        shippingGroupId: shipping.shippingGroupId,
      },
      adminSession,
    );
    assert.equal(assignment.status, 200);
    const cart = await checkoutApi.addCheckoutCartLine(String(customer._id), variant.variantId);
    const quoteInput = {
      expectedCartId: cart.cartId,
      expectedCartVersion: cart.version,
      recipientName: 'TEST_ONLY recovery customer',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY recovery address',
      localityId: shipping.localityId,
    };
    const quote = await createCheckoutQuote(String(customer._id), quoteInput);
    const fixture = await legacySimulatorFixture(
      String(customer._id),
      quoteInput,
      quote.quoteFingerprint,
      'TEST_ONLY_LOCAL_SIM_RECOVERY_ORDER',
    );
    const placement = await checkoutApi.checkoutApiRequest(
      `/api/orders/${fixture.id}`,
      'GET',
      undefined,
      customerSession,
    );
    const read = (await placement.json()) as {
      order: { id: string; paymentSummary: { id: string; amountDueVnd: string; paymentDueAt: string } };
    };
    const placementBody = { order: read.order, payment: read.order.paymentSummary };
    const attempt = await PaymentAttempt.findOne({ orderId: placementBody.order.id }).lean().exec();
    assert.ok(attempt);
    const now = new Date();
    const event = await ingestVerifiedPaymentEvent({
      provider: 'LOCAL_SIMULATOR',
      providerAccountScope: 'LOCAL_SIMULATOR',
      providerEventId: 'TEST_ONLY_RECOVERY_LOCAL_RECEIPT_01',
      providerTransactionId: 'TEST_ONLY_RECOVERY_LOCAL_RECEIPT_01',
      eventKind: 'VERIFIED_RECEIPT',
      paymentId: placementBody.payment.id,
      orderId: placementBody.order.id,
      paymentAttemptId: String(attempt._id),
      source: 'LOCAL_SIMULATOR',
      receivingAccountScope: 'LOCAL_SIMULATOR',
      orderMemo: (await Order.findById(placementBody.order.id).lean().exec())!.orderCode,
      amountVnd: BigInt(placementBody.payment.amountDueVnd),
      currency: 'VND',
      receivedAt: new Date(Date.parse(placementBody.payment.paymentDueAt) - 1),
      notificationReceivedAt: now,
      verifiedAt: now,
      authenticated: true,
      payloadFingerprint: 'a'.repeat(64),
    });
    assert.equal(event.duplicate, false);
    const eventDocument = await PaymentEvent.findById(event.eventId).exec();
    assert.ok(eventDocument);
    const processor = createReceiptSettlementProcessor({ configuredAccountScope: null, clock: () => now });
    assert.deepEqual(await processor(eventDocument), { status: 'PROCESSED' });
    assert.equal((await Order.findById(placementBody.order.id).lean().exec())?.status, 'CONFIRMED');
    assert.equal((await Payment.findById(placementBody.payment.id).lean().exec())?.status, 'PAID');
    assert.equal((await PaymentAttempt.findById(attempt._id).lean().exec())?.status, 'SUCCEEDED_VERIFIED');
    assert.deepEqual(
      await InventoryReservation.find({ orderId: placementBody.order.id }).distinct('status'),
      ['ALLOCATED'],
    );
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});

test('simulated receipt at verificationEndsAt expires and releases once; replay cannot restore the order', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const admin = await checkoutApi.createCheckoutUser('ADMIN');
    const customer = await checkoutApi.createCheckoutUser('CUSTOMER');
    const adminSession = await checkoutApi.loginCheckoutUser(admin.email);
    const customerSession = await checkoutApi.loginCheckoutUser(customer.email);
    const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
    const variant = await checkoutApi.createCheckoutVariant();
    const assignment = await checkoutApi.checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      {
        shippingGroupId: shipping.shippingGroupId,
      },
      adminSession,
    );
    assert.equal(assignment.status, 200);
    const cart = await checkoutApi.addCheckoutCartLine(String(customer._id), variant.variantId);
    const quoteInput = {
      expectedCartId: cart.cartId,
      expectedCartVersion: cart.version,
      recipientName: 'TEST_ONLY expiry customer',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY expiry address',
      localityId: shipping.localityId,
    };
    const quote = await createCheckoutQuote(String(customer._id), quoteInput);
    const fixture = await legacySimulatorFixture(
      String(customer._id),
      quoteInput,
      quote.quoteFingerprint,
      'TEST_ONLY_LOCAL_SIM_EXPIRY_ORDER',
    );
    const placementBody = { order: { id: fixture.id } };
    const expiredCreatedAt = new Date(Date.now() - 21 * 60_000);
    const paymentDueAt = new Date(expiredCreatedAt.getTime() + 15 * 60_000);
    const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60_000);
    assert.ok(verificationEndsAt.getTime() < Date.now());
    const orderId = placementBody.order.id;
    const order = await Order.findById(orderId).lean().exec();
    const payment = await Payment.findOne({ orderId }).lean().exec();
    assert.ok(order && payment);
    await Order.collection.updateOne(
      { _id: order._id },
      { $set: { createdAt: expiredCreatedAt, paymentDueAt, verificationEndsAt } },
    );
    await Payment.collection.updateOne(
      { _id: payment._id },
      { $set: { createdAt: expiredCreatedAt, paymentDueAt, verificationEndsAt } },
    );

    const actionInput = {
      customerId: String(customer._id),
      orderId,
      body: { scenario: 'LATE_RECEIPT', idempotencyKey: 'TEST_ONLY_SIM_AT_VERIFICATION_END' },
      now: verificationEndsAt,
    };
    const result = await executeLocalPaymentSimulatorAction(actionInput);
    assert.equal(result.status, 'RECONCILIATION_REQUIRED');
    assert.equal((await Order.findById(orderId).lean().exec())?.status, 'CANCELLED');
    assert.equal((await Payment.findOne({ orderId }).lean().exec())?.status, 'EXPIRED');
    assert.deepEqual(await InventoryReservation.find({ orderId }).distinct('status'), ['RELEASED']);
    const balanceAfterExpiry = await InventoryBalance.findOne({ variantId: variant.variantId }).lean().exec();
    assert.ok(balanceAfterExpiry);

    const replay = await executeLocalPaymentSimulatorAction(actionInput);
    assert.equal(replay.status, 'RECONCILIATION_REQUIRED');
    assert.equal(replay.duplicate, true);
    assert.equal((await Order.findById(orderId).lean().exec())?.status, 'CANCELLED');
    assert.deepEqual(await InventoryReservation.find({ orderId }).distinct('status'), ['RELEASED']);
    const balanceAfterReplay = await InventoryBalance.findOne({ variantId: variant.variantId }).lean().exec();
    assert.equal(String(balanceAfterReplay?.onHand), String(balanceAfterExpiry.onHand));
    assert.equal(String(balanceAfterReplay?.reserved), String(balanceAfterExpiry.reserved));
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});
