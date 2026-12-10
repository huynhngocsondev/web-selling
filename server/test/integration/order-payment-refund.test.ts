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
import { createRefundEvidenceFixture } from '../helpers/refund-evidence-fixture.js';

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
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('ADMIN'),
  ]);
  customerId = String(customer._id);
  adminId = String(admin._id);
  [customerSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email),
    loginCheckoutUser(staff.email),
    loginCheckoutUser(admin.email),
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
    items: [
      {
        variantId: String(new mongoose.Types.ObjectId()),
        sku: `REFUND-${label}`,
        productName: 'fixture',
        unitPriceVnd: 100n,
        quantity: 1n,
      },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY refund',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY address',
      localityId: shippingFixture.localityId,
      catalogVersionId: shippingFixture.catalogVersionId,
    },
    subtotalVnd: 100n,
    baseFeeVnd: 0n,
    groupSurchargeVnd: 0n,
    now,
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
  return {
    orderId: order.orderId,
    paymentId: String(payment._id),
    refundCaseId: String(refund._id),
    targetAmountVnd,
  };
}

test('partial actual transfer and out-of-order completion update refund ledger once; duplicate replay is idempotent', async () => {
  const fixture = await createRefundFixture('PARTIAL-001');
  const evidenceA = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: fixture.refundCaseId,
    adminId,
  });
  const first = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId,
    adminId,
    amountVnd: 10n,
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_TRANSFER_002',
    evidenceIds: evidenceA,
    idempotencyKey: 'TEST_ONLY_REFUND_EVENT_002',
    expectedVersion: 0,
    now: new Date(),
    actualTransferConfirmed: true,
  });
  assert.equal(first.status, 'PARTIALLY_REFUNDED');
  assert.equal(first.amountRefundedVnd, '10');
  assert.equal((await RefundCase.findById(fixture.refundCaseId).lean().exec())?.status, 'PARTIALLY_REFUNDED');
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'CANCELLED');

  const evidenceB = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: fixture.refundCaseId,
    adminId,
  });
  const completed = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId,
    adminId,
    amountVnd: 15n,
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_TRANSFER_001',
    evidenceIds: evidenceB,
    idempotencyKey: 'TEST_ONLY_REFUND_EVENT_001',
    expectedVersion: 1,
    now: new Date(Date.now() + 1),
    actualTransferConfirmed: true,
  });
  assert.equal(completed.status, 'REFUNDED');
  assert.equal(completed.amountRefundedVnd, '25');
  assert.equal(
    await PaymentEvent.countDocuments({
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      refundCaseId: fixture.refundCaseId,
    }),
    2,
  );

  const replay = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId,
    adminId,
    amountVnd: 15n,
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_TRANSFER_001',
    evidenceIds: evidenceB,
    idempotencyKey: 'TEST_ONLY_REFUND_EVENT_001',
    expectedVersion: 0,
    now: new Date(Date.now() + 2),
    actualTransferConfirmed: true,
  });
  assert.equal(replay.status, 'REPLAY');
  assert.equal(
    await PaymentEvent.countDocuments({
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      refundCaseId: fixture.refundCaseId,
    }),
    2,
  );
  assert.equal((await Order.findById(fixture.orderId).lean().exec())?.status, 'CANCELLED');
});

test('unconfirmed transfers and amounts above the remaining target are rejected without ledger writes', async () => {
  const fixture = await createRefundFixture('INVALID-001');
  const evidence = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: fixture.refundCaseId,
    adminId,
  });
  await assert.rejects(
    recordRefundTransfer({
      refundCaseId: fixture.refundCaseId,
      adminId,
      amountVnd: 1n,
      refundMethod: 'BANK_TRANSFER',
      transferReference: 'TEST_ONLY_NOT_SENT',
      evidenceIds: evidence,
      idempotencyKey: 'TEST_ONLY_REFUND_NOT_SENT',
      expectedVersion: 0,
      now: new Date(),
      actualTransferConfirmed: false,
    }),
    { code: 'REFUND_TRANSFER_NOT_CONFIRMED' },
  );
  await assert.rejects(
    recordRefundTransfer({
      refundCaseId: fixture.refundCaseId,
      adminId,
      amountVnd: fixture.targetAmountVnd + 1n,
      refundMethod: 'BANK_TRANSFER',
      transferReference: 'TEST_ONLY_TOO_MUCH',
      evidenceIds: evidence,
      idempotencyKey: 'TEST_ONLY_REFUND_TOO_MUCH',
      expectedVersion: 0,
      now: new Date(),
      actualTransferConfirmed: true,
    }),
    { code: 'REFUND_AMOUNT_EXCEEDS_TARGET' },
  );
  assert.equal((await RefundCase.findById(fixture.refundCaseId).lean().exec())?.amountRefundedVnd, 0);
  assert.equal(
    await PaymentEvent.countDocuments({
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      refundCaseId: fixture.refundCaseId,
    }),
    0,
  );
});

test('the same actual transfer reference cannot be counted again under a different idempotency key', async () => {
  const fixture = await createRefundFixture('DUPLICATE-REFERENCE');
  const evidence = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: fixture.refundCaseId,
    adminId,
  });
  const first = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId,
    adminId,
    amountVnd: 10n,
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_SAME_ACTUAL_TRANSFER',
    evidenceIds: evidence,
    idempotencyKey: 'TEST_ONLY_REFUND_REFERENCE_1',
    expectedVersion: 0,
    now: new Date(),
    actualTransferConfirmed: true,
  });
  assert.equal(first.status, 'PARTIALLY_REFUNDED');
  const replay = await recordRefundTransfer({
    refundCaseId: fixture.refundCaseId,
    adminId,
    amountVnd: 10n,
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_SAME_ACTUAL_TRANSFER',
    evidenceIds: evidence,
    idempotencyKey: 'TEST_ONLY_REFUND_REFERENCE_2',
    expectedVersion: 1,
    now: new Date(),
    actualTransferConfirmed: true,
  });
  assert.equal(replay.status, 'REPLAY');
  assert.equal((await RefundCase.findById(fixture.refundCaseId).lean().exec())?.amountRefundedVnd, 10);
  assert.equal(
    await PaymentEvent.countDocuments({
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      refundCaseId: fixture.refundCaseId,
    }),
    1,
  );
});

test('refund event endpoint denies guest/CUSTOMER/STAFF and requires CSRF for ADMIN', async () => {
  const fixture = await createRefundFixture('ACCESS-001');
  const eventsBefore = await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED' });
  const path = `/api/admin/refunds/${fixture.refundCaseId}/events`;
  const body = {
    amountVnd: '1',
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_TRANSFER',
    evidenceIds: [new mongoose.Types.ObjectId().toString()],
    actualTransferConfirmed: true,
    idempotencyKey: 'TEST_ONLY_REFUND_ACCESS',
    expectedVersion: 0,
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
  assert.equal(await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED' }), eventsBefore);
});

test('two legacy cases on the same payment cannot concurrently refund more than actually collected', async () => {
  const fixture = await createRefundFixture('PAYMENT-CAP-RACE', 25n);
  const second = await RefundCase.create({
    orderId: fixture.orderId,
    paymentId: fixture.paymentId,
    receiptEventIds: [],
    targetAmountVnd: 25n,
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'PENDING_REVIEW',
    createdBy: adminId,
    eventIds: [],
    version: 0,
  });
  const evidenceA = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: fixture.refundCaseId,
    adminId,
  });
  const evidenceB = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: String(second._id),
    adminId,
  });
  const common = {
    adminId,
    amountVnd: 20n,
    refundMethod: 'BANK_TRANSFER' as const,
    evidenceIds: evidenceA,
    expectedVersion: 0,
    now: new Date(),
    actualTransferConfirmed: true,
  };
  const outcomes = await Promise.allSettled([
    recordRefundTransfer({
      ...common,
      refundCaseId: fixture.refundCaseId,
      transferReference: 'TEST_CAP_REF_A',
      idempotencyKey: 'TEST-CAP-RACE-A',
    }),
    recordRefundTransfer({
      ...common,
      evidenceIds: evidenceB,
      refundCaseId: String(second._id),
      transferReference: 'TEST_CAP_REF_B',
      idempotencyKey: 'TEST-CAP-RACE-B',
    }),
  ]);
  assert.equal(
    outcomes.filter((outcome) => outcome.status === 'fulfilled').length,
    0,
    'Overallocated historical obligations must fail closed.',
  );
  for (const outcome of outcomes) {
    assert.equal(outcome.status, 'rejected');
    if (outcome.status === 'rejected') assert.equal(outcome.reason.code, 'REFUND_COLLECTION_CAP_EXCEEDED');
  }
  const cases = await RefundCase.find({ paymentId: fixture.paymentId }).exec();
  assert.equal(
    cases.reduce((sum, entry) => sum + entry.amountRefundedVnd, 0n),
    0n,
  );
  assert.equal(
    await PaymentEvent.countDocuments({
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      refundCaseId: { $in: cases.map((entry) => entry._id) },
    }),
    0,
  );
});

test('concurrent legacy refunds within collection cap commit both and replay without another payment write', async () => {
  const fixture = await createRefundFixture('VALID-CAP-RACE', 25n);
  await Payment.updateOne({ _id: fixture.paymentId }, { $set: { verifiedReceivedAmountVnd: 50n } });
  const second = await RefundCase.create({
    orderId: fixture.orderId,
    paymentId: fixture.paymentId,
    receiptEventIds: [],
    targetAmountVnd: 25n,
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'PENDING_REVIEW',
    createdBy: adminId,
    eventIds: [],
    version: 0,
  });
  const evidenceA = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: fixture.refundCaseId,
    adminId,
  });
  const evidenceB = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: String(second._id),
    adminId,
  });
  const inputs = [fixture.refundCaseId, String(second._id)].map((refundCaseId, index) => ({
    refundCaseId,
    adminId,
    amountVnd: 25n,
    refundMethod: 'BANK_TRANSFER' as const,
    evidenceIds: index === 0 ? evidenceA : evidenceB,
    expectedVersion: 0,
    now: new Date(),
    actualTransferConfirmed: true,
    transferReference: `TEST_VALID_CAP_${index}`,
    idempotencyKey: `TEST-VALID-CAP-${index}`,
  }));
  const results = await Promise.all(inputs.map(recordRefundTransfer));
  assert.ok(results.every((result) => result.status === 'REFUNDED'));
  const payment = await Payment.findById(fixture.paymentId).lean();
  const order = await Order.findById(fixture.orderId).lean();
  assert.equal(payment?.version, 2);
  assert.equal((await recordRefundTransfer(inputs[0]!)).status, 'REPLAY');
  assert.deepEqual(await Payment.findById(fixture.paymentId).lean(), payment);
  assert.deepEqual(await Order.findById(fixture.orderId).lean(), order);
  const cases = await RefundCase.find({ paymentId: fixture.paymentId }).exec();
  assert.equal(
    cases.reduce((sum, entry) => sum + entry.amountRefundedVnd, 0n),
    50n,
  );
});
