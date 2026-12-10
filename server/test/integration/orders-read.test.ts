import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import PaymentReconciliation from '../../src/models/PaymentReconciliation.js';
import RefundCase from '../../src/models/RefundCase.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

after(stopCheckoutApiTest);
let customerId = '';
let otherCustomerId = '';
let customerSession: CheckoutTestSession;
let otherSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminId = '';
let adminSession: CheckoutTestSession;
let shippingFixture: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;
let orderId = '';
let legacyOrderId = '';
let variantId = '';
let paymentId = '';
let attemptId = '';
let receiptEventId = '';

before(async () => {
  await startCheckoutApiTest();
  const [customer, other, staff, admin] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('ADMIN'),
  ]);
  customerId = String(customer._id);
  otherCustomerId = String(other._id);
  adminId = String(admin._id);
  [customerSession, otherSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email),
    loginCheckoutUser(other.email),
    loginCheckoutUser(staff.email),
    loginCheckoutUser(admin.email),
  ]);
  shippingFixture = await seedTestOnlyShippingFixture({ actorId: adminId });
  const variant = new mongoose.Types.ObjectId();
  variantId = String(variant);
  const createdAt = new Date(Date.now() - 60_000);
  const paymentDueAt = new Date(createdAt.getTime() + 15 * 60_000);
  const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60_000);
  const seeded = await seedTestOnlyOrder({
    customerId,
    orderCode: 'ORDERS-READ-PAYMENT-001',
    idempotencyKey: 'ORDERS-READ-PAYMENT-001',
    deadlinePolicyVersion: '008_V1',
    paymentDueAt,
    verificationEndsAt,
    now: createdAt,
    items: [
      { variantId, sku: 'ORDERS-READ-SKU', productName: 'Ghế fixture', unitPriceVnd: 100n, quantity: 1n },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY customer',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY street',
      localityId: shippingFixture.localityId,
      catalogVersionId: shippingFixture.catalogVersionId,
    },
    subtotalVnd: 100n,
    baseFeeVnd: 0n,
    groupSurchargeVnd: 0n,
  });
  orderId = seeded.orderId;
  await InventoryBalance.create({
    variantId: new mongoose.Types.ObjectId(variantId),
    onHand: 10n,
    reserved: 1n,
    openingStatus: 'OPENING_RECORDED',
  });
  const order = await Order.findById(orderId).exec();
  assert.ok(order);
  const payment = await Payment.create({
    orderId: order._id,
    customerId: customer._id,
    deadlinePolicyVersion: '008_V1',
    method: 'BANK_TRANSFER',
    status: 'PENDING',
    amountDueVnd: 100n,
    verifiedReceivedAmountVnd: 100n,
    paymentDueAt,
    verificationEndsAt,
    version: 1,
  });
  paymentId = String(payment._id);
  const attempt = await PaymentAttempt.create({
    paymentId: payment._id,
    orderId: order._id,
    attemptId: 'ORDERS-READ-UNKNOWN-ATTEMPT',
    method: 'BANK_TRANSFER',
    idempotencyKey: 'ORDERS-READ-UNKNOWN-IDEM',
    requestFingerprint: 'a'.repeat(64),
    status: 'UNKNOWN',
    createdAt,
    expiresAt: paymentDueAt,
    nextStatusCheckAt: null,
    version: 2,
  });
  attemptId = String(attempt._id);
  const receipt = await PaymentEvent.create({
    eventKind: 'VERIFIED_RECEIPT',
    provider: 'TEST_ONLY_FEED',
    providerAccountScope: 'TEST_ONLY_ACCOUNT',
    orderId: order._id,
    claimedOrderId: order._id,
    providerTransactionId: 'TEST_ONLY_LATE_TXN',
    source: 'TEST_ONLY_FEED',
    receivingAccountScope: 'TEST_ONLY_RECEIVING',
    orderMemo: order.orderCode,
    amountVnd: 100n,
    currency: 'VND',
    receivedAt: new Date(paymentDueAt.getTime() + 1),
    notificationReceivedAt: new Date(),
    verifiedAt: new Date(),
    processingStatus: 'PROCESSED',
    claimState: 'RECONCILIATION',
    reasonCode: 'RECEIPT_LATE',
  });
  receiptEventId = String(receipt._id);
  await PaymentReconciliation.create({
    orderId: order._id,
    paymentId: payment._id,
    receiptEventIds: [receipt._id],
    amountDueVnd: 100n,
    verifiedReceiptTotalVnd: 0n,
    surplusVnd: 0n,
    status: 'OPEN',
    createdBy: admin._id,
    expectedOrderVersion: order.version,
    eventIds: [],
    version: 0,
  });
  await RefundCase.create({
    orderId: order._id,
    paymentId: payment._id,
    receiptEventIds: [receipt._id],
    targetAmountVnd: 100n,
    amountRefundedVnd: 0n,
    reason: 'PAYMENT_AFTER_CANCELLATION',
    status: 'PENDING_REVIEW',
    createdBy: admin._id,
    eventIds: [],
    version: 0,
  });

  const legacy = await seedTestOnlyOrder({
    customerId: otherCustomerId,
    orderCode: 'ORDERS-READ-LEGACY-001',
    idempotencyKey: 'ORDERS-READ-LEGACY-001',
    paymentExpiresAt: new Date(createdAt.getTime() + 5 * 60_000),
    now: createdAt,
    items: [
      {
        variantId: String(new mongoose.Types.ObjectId()),
        sku: 'ORDERS-READ-LEGACY-SKU',
        productName: 'Legacy fixture',
        unitPriceVnd: 100n,
        quantity: 1n,
      },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY other',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY legacy',
      localityId: shippingFixture.localityId,
      catalogVersionId: shippingFixture.catalogVersionId,
    },
    subtotalVnd: 100n,
    baseFeeVnd: 0n,
    groupSurchargeVnd: 0n,
  });
  legacyOrderId = legacy.orderId;
});

test('CUSTOMER cancels with UNKNOWN attempt while payment and late receipt/refund states remain separate', async () => {
  const cancel = await checkoutApiRequest(
    `/api/orders/${orderId}/cancel`,
    'POST',
    { expectedVersion: 0 },
    customerSession,
  );
  assert.equal(cancel.status, 200);
  const response = await checkoutApiRequest(`/api/orders/${orderId}`, 'GET', undefined, customerSession);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { order: Record<string, any> };
  assert.equal(body.order.status, 'CANCELLED');
  assert.equal(body.order.paymentSummary?.status, 'PENDING');
  assert.equal(body.order.paymentSummary?.amountDueVnd, '100');
  assert.equal(body.order.paymentSummary?.verifiedReceivedAmountVnd, '100');
  assert.equal(body.order.paymentSummary?.attempts?.[0]?.id, attemptId);
  assert.equal(body.order.paymentSummary?.attempts?.[0]?.status, 'UNKNOWN');
  assert.equal(body.order.paymentSummary?.receipts?.[0]?.id, receiptEventId);
  assert.equal(
    body.order.paymentSummary?.receipts?.[0]?.receivedAt,
    (await PaymentEvent.findById(receiptEventId).lean())?.receivedAt?.toISOString(),
  );
  assert.equal(body.order.refundSummary?.cases?.[0]?.status, 'PENDING_REVIEW');
  assert.equal(body.order.refundSummary?.cases?.[0]?.targetAmountVnd, '100');
  assert.equal(body.order.refundSummary?.cases?.[0]?.amountRefundedVnd, '0');
});

test('order reads remain customer-owned and legacy orders do not get fabricated 008 deadlines', async () => {
  const foreign = await checkoutApiRequest(`/api/orders/${legacyOrderId}`, 'GET', undefined, customerSession);
  assert.equal(foreign.status, 404);
  const legacy = await checkoutApiRequest(`/api/orders/${legacyOrderId}`, 'GET', undefined, otherSession);
  assert.equal(legacy.status, 200);
  const dto = ((await legacy.json()) as { order: Record<string, any> }).order;
  assert.equal(dto.deadlinePolicyVersion, null);
  assert.equal(dto.paymentDueAt, null);
  assert.equal(dto.verificationEndsAt, null);
  assert.equal(dto.paymentExpiresAt, new Date(new Date(dto.createdAt).getTime() + 5 * 60_000).toISOString());
  const staff = await checkoutApiRequest(`/api/orders/${orderId}`, 'GET', undefined, staffSession);
  assert.equal(staff.status, 403);
});
