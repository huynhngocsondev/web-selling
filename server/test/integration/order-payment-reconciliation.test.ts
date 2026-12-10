import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import PaymentReconciliation from '../../src/models/PaymentReconciliation.js';
import RefundCase from '../../src/models/RefundCase.js';
import { config } from '../../src/config.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  getCheckoutApiTestBaseUrl,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';
import { ingestVerifiedPaymentEvent } from '../../src/payments/payment-event-service.js';
import { reconcilePaymentReceipts } from '../../src/payments/payment-reconciliation-service.js';

after(stopCheckoutApiTest);
let shippingFixture: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;
let customerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminSession: CheckoutTestSession;

before(async () => {
  await startCheckoutApiTest();
  const [customer, staff, admin] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('ADMIN'),
  ]);
  [customerSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email),
    loginCheckoutUser(staff.email),
    loginCheckoutUser(admin.email),
  ]);
  shippingFixture = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
});

test('ADMIN reconciliation route blocks guests/CUSTOMER/STAFF and requires CSRF before resource lookup', async () => {
  const paymentId = new mongoose.Types.ObjectId().toString();
  const path = `/api/admin/payments/${paymentId}/reconciliations`;
  const body = {
    receiptEventIds: [new mongoose.Types.ObjectId().toString()],
    expectedOrderVersion: 0,
    expectedPaymentVersion: 0,
  };
  assert.equal((await checkoutApiRequest(path, 'POST', body)).status, 401);
  assert.equal((await checkoutApiRequest(path, 'POST', body, customerSession)).status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', body, staffSession)).status, 403);
  const missingCsrf = await fetch(`${getCheckoutApiTestBaseUrl()}${path}`, {
    method: 'POST',
    headers: { Origin: config.clientOrigin, Cookie: adminSession.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(missingCsrf.status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', body, adminSession)).status, 404);
});

test('payment reconciliation route is ADMIN-only and requires CSRF before resolving a payment', async () => {
  const path = `/api/admin/payments/${new mongoose.Types.ObjectId()}/reconciliations`;
  const body = {
    receiptEventIds: [new mongoose.Types.ObjectId().toString()],
    expectedOrderVersion: 0,
    expectedPaymentVersion: 0,
  };
  assert.equal((await checkoutApiRequest(path, 'POST', body)).status, 401);
  assert.equal((await checkoutApiRequest(path, 'POST', body, customerSession)).status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', body, staffSession)).status, 403);
  const missingCsrf = await fetch(`${getCheckoutApiTestBaseUrl()}${path}`, {
    method: 'POST',
    headers: { Origin: config.clientOrigin, Cookie: adminSession.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(missingCsrf.status, 403);
  const authorizedButMissingPayment = await checkoutApiRequest(path, 'POST', body, adminSession);
  assert.equal(authorizedButMissingPayment.status, 404);
});

async function fixture(label: string, amounts: bigint[], receivedOffsets?: number[]) {
  const customerId = new mongoose.Types.ObjectId();
  const variants = amounts.map(() => new mongoose.Types.ObjectId());
  const createdAt = new Date(Date.now() - 60_000);
  const paymentDueAt = new Date(createdAt.getTime() + 15 * 60_000);
  const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60_000);
  const seeded = await seedTestOnlyOrder({
    customerId: String(customerId),
    orderCode: `RECON-${label}`,
    idempotencyKey: `RECON-${label}`,
    deadlinePolicyVersion: '008_V1',
    paymentDueAt,
    verificationEndsAt,
    now: createdAt,
    items: variants.map((variantId, index) => ({
      variantId: String(variantId),
      sku: `RECON-${label}-${index}`,
      productName: `fixture ${index}`,
      unitPriceVnd: 100n,
      quantity: 1n,
    })),
    shippingAddress: {
      recipientName: 'TEST_ONLY reconciliation',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY address',
      localityId: shippingFixture.localityId,
      catalogVersionId: shippingFixture.catalogVersionId,
    },
    subtotalVnd: BigInt(amounts.length) * 100n,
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
  const receipts = [];
  for (let index = 0; index < amounts.length; index += 1) {
    const receivedAt = new Date(createdAt.getTime() + (receivedOffsets?.[index] ?? 10 * 60_000));
    const receipt = await ingestVerifiedPaymentEvent({
      provider: 'TEST_ONLY_BANK_FEED',
      providerAccountScope: 'TEST_ONLY_PROVIDER_ACCOUNT',
      providerEventId: `TEST_ONLY_DELIVERY_${label}_${index}`,
      providerTransactionId: `TEST_ONLY_TXN_${label}_${index}`,
      eventKind: 'VERIFIED_RECEIPT',
      source: 'TEST_ONLY_RECONCILIATION_FIXTURE',
      receivingAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
      orderMemo: order.orderCode,
      amountVnd: amounts[index]!,
      currency: 'VND',
      receivedAt,
      notificationReceivedAt: new Date(createdAt.getTime() + 16 * 60_000),
      verifiedAt: new Date(createdAt.getTime() + 16 * 60_000),
      authenticated: true,
    });
    receipts.push(receipt);
  }
  return {
    customerId: String(customerId),
    orderId: seeded.orderId,
    paymentId: String(payment._id),
    orderVersion: order.version,
    paymentVersion: payment.version,
    receiptIds: receipts.map((receipt) => receipt.eventId),
    paymentDueAt,
    verificationEndsAt,
    variants,
  };
}

function input(
  testCase: Awaited<ReturnType<typeof fixture>>,
  receiptEventIds = testCase.receiptIds,
  changes: Partial<{
    expectedOrderVersion: number;
    expectedPaymentVersion: number;
    now: Date;
  }> = {},
) {
  return {
    orderId: testCase.orderId,
    paymentId: testCase.paymentId,
    adminId: testCase.customerId, // TEST_ONLY actor fixture; HTTP authorization is verified separately.
    receiptEventIds,
    configuredAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    expectedOrderVersion: testCase.orderVersion,
    expectedPaymentVersion: testCase.paymentVersion,
    now: new Date(testCase.paymentDueAt.getTime() - 1),
    ...changes,
  };
}

test('ADMIN underpayment stays OPEN and exact aggregation settles from distinct eligible receipts', async () => {
  const underpaid = await fixture('UNDER', [50n, 50n]);
  const under = await reconcilePaymentReceipts(input(underpaid));
  assert.equal(under.status, 'OPEN');
  assert.equal(under.eligibleTotalVnd, '100');
  assert.equal((await Order.findById(underpaid.orderId).lean().exec())?.status, 'PENDING_PAYMENT');

  const exact = await fixture('EXACT', [100n, 100n]);
  const result = await reconcilePaymentReceipts(input(exact));
  assert.equal(result.status, 'CONFIRMED_PAID');
  assert.equal(result.eligibleTotalVnd, '200');
  assert.equal(result.surplusVnd, '0');
  assert.equal((await Order.findById(exact.orderId).lean().exec())?.status, 'CONFIRMED');
  assert.equal((await Payment.findById(exact.paymentId).lean().exec())?.status, 'PAID');
  assert.equal(await InventoryReservation.countDocuments({ orderId: exact.orderId, status: 'ALLOCATED' }), 2);
});

test('ADMIN overpayment records only the exact surplus refund target', async () => {
  const testCase = await fixture('SURPLUS', [125n, 100n]);
  const result = await reconcilePaymentReceipts(input(testCase));
  assert.equal(result.status, 'SURPLUS_REFUND_REQUIRED');
  assert.equal(result.eligibleTotalVnd, '225');
  assert.equal(result.surplusVnd, '25');
  const refund = await RefundCase.findOne({ orderId: testCase.orderId }).lean().exec();
  assert.equal(refund?.targetAmountVnd, 25);
  assert.equal(refund?.status, 'PENDING_REVIEW');
  assert.equal(refund?.amountRefundedVnd, 0);
  assert.equal((await Order.findById(testCase.orderId).lean().exec())?.status, 'CONFIRMED');
});

test('late receipt is excluded from the aggregate and remains available for review', async () => {
  const testCase = await fixture('LATE-EXCLUDED', [100n, 100n], [10 * 60_000, 15 * 60_000]);
  const result = await reconcilePaymentReceipts(input(testCase));
  assert.equal(result.status, 'OPEN');
  assert.equal(result.eligibleTotalVnd, '100');
  assert.deepEqual(result.excludedReceiptEventIds, [testCase.receiptIds[1]]);
  assert.equal((await PaymentEvent.findById(testCase.receiptIds[1]).lean().exec())?.claimState, 'UNCLAIMED');
  assert.equal((await Order.findById(testCase.orderId).lean().exec())?.status, 'PENDING_PAYMENT');
});

test('stale versions, receipts claimed by another order and cross-order reuse cannot mutate financial state', async () => {
  const stale = await fixture('STALE', [100n, 100n]);
  await assert.rejects(
    reconcilePaymentReceipts(
      input(stale, stale.receiptIds, {
        expectedOrderVersion: stale.orderVersion + 1,
      }),
    ),
    { code: 'RECONCILIATION_VERSION_CONFLICT' },
  );

  const claimed = await fixture('CLAIMED', [100n, 100n]);
  await PaymentEvent.updateOne(
    { _id: claimed.receiptIds[0] },
    {
      $set: { claimState: 'CLAIMED', claimedOrderId: new mongoose.Types.ObjectId() },
    },
  ).exec();
  await assert.rejects(reconcilePaymentReceipts(input(claimed)), { code: 'RECEIPT_ALREADY_CLAIMED' });
  assert.equal((await Order.findById(claimed.orderId).lean().exec())?.status, 'PENDING_PAYMENT');

  const settled = await fixture('CROSS-ORDER', [100n, 100n]);
  assert.equal((await reconcilePaymentReceipts(input(settled))).status, 'CONFIRMED_PAID');
  const other = await fixture('CROSS-ORDER-OTHER', [100n, 100n]);
  await assert.rejects(reconcilePaymentReceipts(input(other, settled.receiptIds)), {
    code: 'RECEIPT_ALREADY_CLAIMED',
  });
  assert.equal((await Order.findById(other.orderId).lean().exec())?.status, 'PENDING_PAYMENT');
});

test('BigInt receipt aggregation rejects signed-int64 overflow without partial state changes', async () => {
  const testCase = await fixture('OVERFLOW', [9_223_372_036_854_775_807n, 1n]);
  const before = {
    order: await Order.findById(testCase.orderId).lean().exec(),
    payment: await Payment.findById(testCase.paymentId).lean().exec(),
    reservations: await InventoryReservation.find({ orderId: testCase.orderId })
      .sort({ orderItemId: 1 })
      .lean()
      .exec(),
    movements: await InventoryMovement.countDocuments({ referenceId: testCase.orderId }),
  };
  await assert.rejects(reconcilePaymentReceipts(input(testCase)), { code: 'RECONCILIATION_AMOUNT_OVERFLOW' });
  assert.deepEqual(await Order.findById(testCase.orderId).lean().exec(), before.order);
  assert.deepEqual(await Payment.findById(testCase.paymentId).lean().exec(), before.payment);
  assert.deepEqual(
    await InventoryReservation.find({ orderId: testCase.orderId }).sort({ orderItemId: 1 }).lean().exec(),
    before.reservations,
  );
  assert.equal(await InventoryMovement.countDocuments({ referenceId: testCase.orderId }), before.movements);
  assert.equal(await PaymentReconciliation.countDocuments({ orderId: testCase.orderId }), 0);
});
