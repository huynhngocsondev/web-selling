import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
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
import { recordRefundTransfer } from '../../src/payments/refund-service.js';

after(stopCheckoutApiTest);
let shippingFixture: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;
let customerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminSession: CheckoutTestSession;
let customerId = '';
let adminId = '';

before(async () => {
  await startCheckoutApiTest();
  const [customer, staff, admin] = await Promise.all([
    createCheckoutUser('CUSTOMER'), createCheckoutUser('STAFF'), createCheckoutUser('ADMIN'),
  ]);
  customerId = String(customer._id);
  adminId = String(admin._id);
  [customerSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email), loginCheckoutUser(staff.email), loginCheckoutUser(admin.email),
  ]);
  shippingFixture = await seedTestOnlyShippingFixture({ actorId: adminId });
});

async function createRefundFixture(label: string, targetAmountVnd = 25n) {
  const now = new Date();
  const order = await seedTestOnlyOrder({
    customerId,
    orderCode: `REFUND-${label}`,
    idempotencyKey: `REFUND-${label}`,
    status: 'CANCELLED',
    reservationStatus: 'RELEASED',
    items: [{ variantId: String(new mongoose.Types.ObjectId()), sku: `REFUND-${label}`, productName: 'fixture', unitPriceVnd: 100n, quantity: 1n }],
    shippingAddress: {
      recipientName: 'TEST_ONLY refund', phone: '0000000000', streetAddress: 'TEST_ONLY address',
      localityId: shippingFixture.localityId, catalogVersionId: shippingFixture.catalogVersionId,
    },
    subtotalVnd: 100n, baseFeeVnd: 0n, groupSurchargeVnd: 0n, now,
  });
  const payment = await Payment.create({
    orderId: order.orderId,
    customerId,
    deadlinePolicyVersion: '008_V1',
    method: 'BANK_TRANSFER',
    status: 'CANCELLED',
    amountDueVnd: 100n,
    verifiedReceivedAmountVnd: targetAmountVnd,
    paymentDueAt: new Date(now.getTime() + 15 * 60_000),
    verificationEndsAt: new Date(now.getTime() + 20 * 60_000),
    version: 0,
  });
  const refund = await RefundCase.create({
    orderId: order.orderId,
    paymentId: payment._id,
    receiptEventIds: [],
    targetAmountVnd,
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'PENDING_REVIEW',
    createdBy: new mongoose.Types.ObjectId(adminId),
    eventIds: [],
    version: 0,
  });
  return { orderId: order.orderId, paymentId: String(payment._id), refundCaseId: String(refund._id), targetAmountVnd };
}

test('partial actual transfer and out-of-order completion update refund ledger once; duplicate replay is idempotent', async () => {
  const fixture = await createRefundFixture('PARTIAL-001');
  const first = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId, adminId, amountVnd: 10n,
    transferReference: 'TEST_ONLY_TRANSFER_002', idempotencyKey: 'TEST_ONLY_REFUND_EVENT_002',
    expectedVersion: 0, now: new Date(), actualTransferConfirmed: true,
  });
  assert.equal(first.status, 'PARTIALLY_REFUNDED');
  assert.equal(first.amountRefundedVnd, '10');
  assert.equal((await RefundCase.findById(fixture.refundCaseId).lean().exec())?.status, 'PARTIALLY_REFUNDED');
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'CANCELLED');

  const completed = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId, adminId, amountVnd: 15n,
    transferReference: 'TEST_ONLY_TRANSFER_001', idempotencyKey: 'TEST_ONLY_REFUND_EVENT_001',
    expectedVersion: 1, now: new Date(Date.now() + 1), actualTransferConfirmed: true,
  });
  assert.equal(completed.status, 'REFUNDED');
  assert.equal(completed.amountRefundedVnd, '25');
  assert.equal(await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED', refundCaseId: fixture.refundCaseId }), 2);

  const replay = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId, adminId, amountVnd: 15n,
    transferReference: 'TEST_ONLY_TRANSFER_001', idempotencyKey: 'TEST_ONLY_REFUND_EVENT_001',
    expectedVersion: 0, now: new Date(Date.now() + 2), actualTransferConfirmed: true,
  });
  assert.equal(replay.status, 'REPLAY');
  assert.equal(await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED', refundCaseId: fixture.refundCaseId }), 2);
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'CANCELLED');
});

test('unconfirmed transfers and amounts above the remaining target are rejected without ledger writes', async () => {
  const fixture = await createRefundFixture('INVALID-001');
  await assert.rejects(recordRefundTransfer({
    refundCaseId: fixture.refundCaseId, adminId, amountVnd: 1n,
    transferReference: 'TEST_ONLY_NOT_SENT', idempotencyKey: 'TEST_ONLY_REFUND_NOT_SENT',
    expectedVersion: 0, now: new Date(), actualTransferConfirmed: false,
  }), { code: 'REFUND_TRANSFER_NOT_CONFIRMED' });
  await assert.rejects(recordRefundTransfer({
    refundCaseId: fixture.refundCaseId, adminId, amountVnd: fixture.targetAmountVnd + 1n,
    transferReference: 'TEST_ONLY_TOO_MUCH', idempotencyKey: 'TEST_ONLY_REFUND_TOO_MUCH',
    expectedVersion: 0, now: new Date(), actualTransferConfirmed: true,
  }), { code: 'REFUND_AMOUNT_EXCEEDS_TARGET' });
  assert.equal((await RefundCase.findById(fixture.refundCaseId).lean().exec())?.amountRefundedVnd, 0);
  assert.equal(await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED', refundCaseId: fixture.refundCaseId }), 0);
});

test('the same actual transfer reference cannot be counted again under a different idempotency key', async () => {
  const fixture = await createRefundFixture('DUPLICATE-REFERENCE');
  const first = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId, adminId, amountVnd: 10n,
    transferReference: 'TEST_ONLY_SAME_ACTUAL_TRANSFER', idempotencyKey: 'TEST_ONLY_REFUND_REFERENCE_1',
    expectedVersion: 0, now: new Date(), actualTransferConfirmed: true,
  });
  assert.equal(first.status, 'PARTIALLY_REFUNDED');
  const replay = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId, adminId, amountVnd: 10n,
    transferReference: 'TEST_ONLY_SAME_ACTUAL_TRANSFER', idempotencyKey: 'TEST_ONLY_REFUND_REFERENCE_2',
    expectedVersion: 1, now: new Date(), actualTransferConfirmed: true,
  });
  assert.equal(replay.status, 'REPLAY');
  assert.equal((await RefundCase.findById(fixture.refundCaseId).lean().exec())?.amountRefundedVnd, 10);
  assert.equal(await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED', refundCaseId: fixture.refundCaseId }), 1);
});

test('refund event endpoint denies guest/CUSTOMER/STAFF and requires CSRF for ADMIN', async () => {
  const fixture = await createRefundFixture('ACCESS-001');
  const eventsBefore = await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED' });
  const path = `/api/admin/refunds/${fixture.refundCaseId}/events`;
  const body = { amountVnd: '1', transferReference: 'TEST_ONLY_TRANSFER', idempotencyKey: 'TEST_ONLY_REFUND_ACCESS', expectedVersion: 0 };
  assert.equal((await checkoutApiRequest(path, 'POST', body)).status, 401);
  assert.equal((await checkoutApiRequest(path, 'POST', body, customerSession)).status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', body, staffSession)).status, 403);
  const missingCsrf = await fetch(`${getCheckoutApiTestBaseUrl()}${path}`, {
    method: 'POST',
    headers: { Origin: config.clientOrigin, Cookie: adminSession.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(missingCsrf.status, 403);
  assert.equal(await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED' }), eventsBefore);
});
