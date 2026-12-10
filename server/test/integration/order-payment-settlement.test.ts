import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import {
  claimPaymentEvent,
  finalizePaymentEvent,
  ingestVerifiedPaymentEvent,
  createReceiptSettlementProcessor,
  processPaymentEvent,
} from '../../src/payments/payment-event-service.js';
import { settleVerifiedReceipt } from '../../src/payments/payment-settlement-service.js';
import { cancelCustomerOrder, expirePendingOrder } from '../../src/orders/order-expiry-service.js';
import { startCheckoutApiTest, stopCheckoutApiTest } from '../helpers/checkout-api.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

after(stopCheckoutApiTest);
let shippingFixture: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;

before(async () => {
  await startCheckoutApiTest();
  const actor = new mongoose.Types.ObjectId();
  shippingFixture = await seedTestOnlyShippingFixture({ actorId: String(actor) });
});

async function paymentFixture(label: string, receivedAtOffsetMs = 10 * 60_000) {
  const customerId = new mongoose.Types.ObjectId();
  const variants = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
  const createdAt = new Date(Date.now() - 60_000);
  const paymentDueAt = new Date(createdAt.getTime() + 15 * 60_000);
  const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60_000);
  const seeded = await seedTestOnlyOrder({
    customerId: String(customerId),
    orderCode: `SETTLEMENT-${label}`,
    idempotencyKey: `SETTLEMENT-${label}`,
    deadlinePolicyVersion: '008_V1',
    paymentDueAt,
    verificationEndsAt,
    now: createdAt,
    items: variants.map((variantId, index) => ({
      variantId: String(variantId),
      sku: `SETTLEMENT-${label}-${index}`,
      productName: `fixture ${index}`,
      unitPriceVnd: 100n,
      quantity: 1n,
    })),
    shippingAddress: {
      recipientName: 'TEST_ONLY settlement',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY address',
      localityId: shippingFixture.localityId,
      catalogVersionId: shippingFixture.catalogVersionId,
    },
    subtotalVnd: 200n,
    baseFeeVnd: 0n,
    groupSurchargeVnd: 0n,
  });
  await InventoryBalance.create(
    variants.map((variantId) => ({
      variantId,
      onHand: 10n,
      reserved: 1n,
      openingStatus: 'OPENING_RECORDED',
    })),
  );
  const order = await Order.findById(seeded.orderId).exec();
  assert.ok(order);
  const payment = await Payment.create({
    orderId: order._id,
    customerId,
    deadlinePolicyVersion: '008_V1',
    method: 'BANK_TRANSFER',
    status: 'UNPAID',
    amountDueVnd: order.totalVnd,
    verifiedReceivedAmountVnd: 0n,
    paymentDueAt,
    verificationEndsAt,
    version: 0,
  });
  const receivedAt = new Date(createdAt.getTime() + receivedAtOffsetMs);
  const verifiedAt = new Date(createdAt.getTime() + 16 * 60_000);
  const eventInput = {
    provider: 'TEST_ONLY_BANK_FEED',
    providerAccountScope: 'TEST_ONLY_PROVIDER_ACCOUNT',
    providerEventId: `TEST_ONLY_DELIVERY_${label}`,
    providerTransactionId: `TEST_ONLY_TXN_${label}`,
    eventKind: 'VERIFIED_RECEIPT',
    source: 'TEST_ONLY_RECEIPT_FIXTURE',
    receivingAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    orderMemo: order.orderCode,
    amountVnd: 200n,
    currency: 'VND',
    receivedAt,
    notificationReceivedAt: new Date(createdAt.getTime() + 16 * 60_000),
    verifiedAt,
    authenticated: true,
  } as const;
  const captured = await ingestVerifiedPaymentEvent(eventInput);
  return {
    customerId: String(customerId),
    orderId: seeded.orderId,
    paymentId: String(payment._id),
    eventId: captured.eventId,
    paymentDueAt,
    verificationEndsAt,
    now: new Date(createdAt.getTime() + 17 * 60_000),
    variants,
    eventInput,
  };
}

test('a timely verified receipt settles Order/Payment/reservations once; replay does not allocate twice', async () => {
  const fixture = await paymentFixture('TIMELY-001');
  const beforeBalances = await InventoryBalance.find({ variantId: { $in: fixture.variants } })
    .sort({ variantId: 1 })
    .lean()
    .exec();
  const beforeMovements = await InventoryMovement.countDocuments({ referenceId: fixture.orderId });
  const result = await settleVerifiedReceipt({
    orderId: fixture.orderId,
    eventId: fixture.eventId,
    configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    now: fixture.now,
  });
  assert.equal(result.status, 'SETTLED');
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'CONFIRMED');
  assert.equal((await Payment.findById(fixture.paymentId).lean().exec())?.status, 'PAID');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'ALLOCATED' }),
    2,
  );
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: fixture.variants } })
      .sort({ variantId: 1 })
      .lean()
      .exec(),
    beforeBalances,
  );
  assert.equal(await InventoryMovement.countDocuments({ referenceId: fixture.orderId }), beforeMovements);
  assert.equal((await PaymentEvent.findById(fixture.eventId).lean().exec())?.claimState, 'CLAIMED');

  const replay = await settleVerifiedReceipt({
    orderId: fixture.orderId,
    eventId: fixture.eventId,
    configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    now: fixture.now,
  });
  assert.ok(replay.status === 'ALREADY_SETTLED' || replay.status === 'SETTLED');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'ALLOCATED' }),
    2,
  );
  assert.equal(await InventoryMovement.countDocuments({ referenceId: fixture.orderId }), beforeMovements);
});

test('an online receipt cannot settle a COD payment or change COD reservations', async () => {
  const fixture = await paymentFixture('COD-CROSS-PROVIDER');
  await Payment.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(fixture.paymentId) },
    {
      $set: { method: 'COD', deadlinePolicyVersion: 'COD_V1', providerId: null },
      $unset: { paymentDueAt: '', verificationEndsAt: '' },
    },
  );
  await Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(fixture.orderId) },
    {
      $set: { status: 'CONFIRMED', deadlinePolicyVersion: 'COD_V1' },
      $unset: { paymentDueAt: '', verificationEndsAt: '', paymentExpiresAt: '' },
    },
  );
  await InventoryReservation.updateMany({ orderId: fixture.orderId }, { $set: { status: 'ALLOCATED' } });
  const result = await settleVerifiedReceipt({
    orderId: fixture.orderId,
    eventId: fixture.eventId,
    configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    now: fixture.now,
  });
  assert.equal(result.status, 'RECONCILIATION_REQUIRED');
  assert.equal((await Payment.findById(fixture.paymentId).lean().exec())?.status, 'UNPAID');
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'CONFIRMED');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'ALLOCATED' }),
    2,
  );
});

test('a receipt received at paymentDueAt during grace is recorded but does not settle or release the hold', async () => {
  const fixture = await paymentFixture('LATE-IN-GRACE', 15 * 60_000);
  const result = await settleVerifiedReceipt({
    orderId: fixture.orderId,
    eventId: fixture.eventId,
    configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    now: fixture.now,
  });
  assert.deepEqual(result, {
    status: 'RECONCILIATION_REQUIRED',
    orderId: fixture.orderId,
    reason: 'RECEIPT_LATE',
  });
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'PENDING_PAYMENT');
  assert.equal((await Payment.findById(fixture.paymentId).lean().exec())?.status, 'UNPAID');
  assert.equal(await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'HELD' }), 2);
  assert.equal((await PaymentEvent.findById(fixture.eventId).lean().exec())?.eventKind, 'VERIFIED_RECEIPT');

  assert.equal(await expirePendingOrder(fixture.orderId, fixture.verificationEndsAt), true);
  const afterExpiry = await settleVerifiedReceipt({
    orderId: fixture.orderId,
    eventId: fixture.eventId,
    configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    now: new Date(fixture.verificationEndsAt.getTime() + 1),
  });
  assert.equal(afterExpiry.status, 'RECONCILIATION_REQUIRED');
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'CANCELLED');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'RELEASED' }),
    2,
  );
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'RESERVATION_RELEASE' }),
    2,
  );
});

test('a winning CUSTOMER cancel keeps a timely later receipt in reconciliation and never re-reserves', async () => {
  const fixture = await paymentFixture('CANCEL-WINS');
  await cancelCustomerOrder(fixture.customerId, fixture.orderId, 0, fixture.now);
  const result = await settleVerifiedReceipt({
    orderId: fixture.orderId,
    eventId: fixture.eventId,
    configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    now: fixture.now,
  });
  assert.equal(result.status, 'RECONCILIATION_REQUIRED');
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'CANCELLED');
  assert.equal((await Payment.findById(fixture.paymentId).lean().exec())?.status, 'UNPAID');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'RELEASED' }),
    2,
  );
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'RESERVATION_RELEASE' }),
    2,
  );
});

test('cancel and timely receipt settlement race has one winner and no duplicate stock effect', async () => {
  const fixture = await paymentFixture('CANCEL-RACE');
  const outcomes = await Promise.allSettled([
    cancelCustomerOrder(fixture.customerId, fixture.orderId, 0, fixture.now),
    settleVerifiedReceipt({
      orderId: fixture.orderId,
      eventId: fixture.eventId,
      configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
      now: fixture.now,
    }),
  ]);
  assert.equal(outcomes.length, 2);
  const settlementOutcome = outcomes[1];
  assert.ok(settlementOutcome?.status === 'fulfilled');
  if (settlementOutcome?.status === 'fulfilled') {
    assert.ok(
      settlementOutcome.value.status === 'SETTLED' ||
        settlementOutcome.value.status === 'RECONCILIATION_REQUIRED',
    );
  }
  const order = await Order.findById(fixture.orderId).lean().exec();
  assert.ok(order?.status === 'CONFIRMED' || order?.status === 'CANCELLED');
  assert.equal(
    (await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'ALLOCATED' })) +
      (await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'RELEASED' })),
    2,
  );
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'RESERVATION_RELEASE' }),
    order?.status === 'CANCELLED' ? 2 : 0,
  );
  if (order?.status === 'CONFIRMED')
    assert.equal((await Payment.findById(fixture.paymentId).lean().exec())?.status, 'PAID');
});

test('settlement committed before event finalization is idempotent after worker restart and duplicate delivery', async () => {
  const fixture = await paymentFixture('WORKER-RESTART');
  const duplicateDelivery = await ingestVerifiedPaymentEvent(fixture.eventInput);
  assert.equal(duplicateDelivery.eventId, fixture.eventId);
  assert.equal(duplicateDelivery.duplicate, true);
  const firstNow = fixture.now;
  const firstLease = await claimPaymentEvent({
    eventId: fixture.eventId,
    workerId: 'TEST_ONLY_WORKER_1',
    now: firstNow,
    leaseUntil: new Date(firstNow.getTime() + 10_000),
  });
  assert.deepEqual(firstLease, { status: 'CLAIMED', workerId: 'TEST_ONLY_WORKER_1' });
  const processor = createReceiptSettlementProcessor({
    configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    clock: () => firstNow,
  });
  assert.deepEqual(await processPaymentEvent({ eventId: fixture.eventId }, processor), {
    status: 'PROCESSED',
  });
  // Simulate process death after the settlement transaction committed but before event finalization.
  const restartedAt = new Date(firstNow.getTime() + 10_001);
  const secondLease = await claimPaymentEvent({
    eventId: fixture.eventId,
    workerId: 'TEST_ONLY_WORKER_2',
    now: restartedAt,
    leaseUntil: new Date(restartedAt.getTime() + 10_000),
  });
  assert.deepEqual(secondLease, { status: 'CLAIMED', workerId: 'TEST_ONLY_WORKER_2' });
  assert.deepEqual(
    await processPaymentEvent(
      { eventId: fixture.eventId },
      createReceiptSettlementProcessor({
        configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
        clock: () => restartedAt,
      }),
    ),
    { status: 'PROCESSED' },
  );
  assert.deepEqual(
    await finalizePaymentEvent({
      eventId: fixture.eventId,
      workerId: 'TEST_ONLY_WORKER_2',
      now: restartedAt,
    }),
    { status: 'FINALIZED' },
  );
  assert.equal((await PaymentEvent.findById(fixture.eventId).lean().exec())?.processingStatus, 'PROCESSED');
  assert.equal(
    await PaymentEvent.countDocuments({ providerTransactionId: fixture.eventInput.providerTransactionId }),
    1,
  );
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'ALLOCATED' }),
    2,
  );
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'RESERVATION_RELEASE' }),
    0,
  );
});
