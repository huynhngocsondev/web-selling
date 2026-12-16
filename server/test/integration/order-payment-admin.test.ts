import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { config } from '../../src/config.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import RefundCase from '../../src/models/RefundCase.js';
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
import { createRefundEvidenceFixture } from '../helpers/refund-evidence-fixture.js';

after(stopCheckoutApiTest);
let customerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminSession: CheckoutTestSession;
let adminId = '';
let orderId = '';
let paymentId = '';
let refundCaseId = '';

before(async () => {
  await startCheckoutApiTest();
  const [customer, staff, admin] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('ADMIN'),
  ]);
  adminId = String(admin._id);
  [customerSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email),
    loginCheckoutUser(staff.email),
    loginCheckoutUser(admin.email),
  ]);
  const shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
  const customerId = String(customer._id);
  const variantId = new mongoose.Types.ObjectId();
  const createdAt = new Date(Date.now() - 30_000);
  const paymentDueAt = new Date(createdAt.getTime() + 15 * 60_000);
  const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60_000);
  const fixture = await seedTestOnlyOrder({
    customerId,
    orderCode: 'ADMIN-PAYMENT-TEST-001',
    idempotencyKey: 'ADMIN-PAYMENT-TEST-001',
    deadlinePolicyVersion: '008_V1',
    paymentDueAt,
    verificationEndsAt,
    now: createdAt,
    items: [
      {
        variantId: String(variantId),
        sku: 'ADMIN-PAYMENT-SKU',
        productName: 'fixture',
        unitPriceVnd: 100n,
        quantity: 1n,
      },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY address',
      localityId: shipping.localityId,
      catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 100n,
    baseFeeVnd: 0n,
    groupSurchargeVnd: 0n,
  });
  orderId = fixture.orderId;
  const order = await Order.findById(orderId).exec();
  assert.ok(order);
  const payment = await Payment.create({
    orderId: order._id,
    customerId: customer._id,
    deadlinePolicyVersion: '008_V1',
    method: 'BANK_TRANSFER',
    status: 'PENDING',
    amountDueVnd: 100n,
    verifiedReceivedAmountVnd: 0n,
    paymentDueAt,
    verificationEndsAt,
    version: 0,
  });
  paymentId = String(payment._id);
  await PaymentAttempt.create({
    paymentId: payment._id,
    orderId: order._id,
    attemptId: 'ADMIN-PAYMENT-ATTEMPT-001',
    method: 'BANK_TRANSFER',
    idempotencyKey: 'ADMIN-PAYMENT-ATTEMPT-KEY',
    requestFingerprint: 'a'.repeat(64),
    status: 'UNKNOWN',
    createdAt,
    expiresAt: paymentDueAt,
    version: 1,
  });
  const refund = await RefundCase.create({
    orderId: order._id,
    paymentId: payment._id,
    receiptEventIds: [],
    targetAmountVnd: 25n,
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'PENDING_REVIEW',
    createdBy: admin._id,
    eventIds: [],
    version: 0,
  });
  refundCaseId = String(refund._id);
  await PaymentEvent.create({
    eventKind: 'VERIFIED_RECEIPT',
    provider: 'TEST_ONLY_PROVIDER',
    providerAccountScope: 'TEST_ONLY_SCOPE',
    providerTransactionId: 'TEST_ONLY_TXN_ADMIN',
    source: 'TEST_ONLY',
    paymentId: payment._id,
    orderId: order._id,
    amountVnd: 100n,
    currency: 'VND',
    receivedAt: new Date(createdAt.getTime() + 60_000),
    notificationReceivedAt: new Date(),
    verifiedAt: new Date(),
    processingStatus: 'PROCESSED',
    claimState: 'UNCLAIMED',
  });
});

test('ADMIN payment queue/detail are protected and return paginated independent payment state', async () => {
  assert.equal((await checkoutApiRequest('/api/admin/payments', 'GET')).status, 401);
  assert.equal(
    (await checkoutApiRequest('/api/admin/payments', 'GET', undefined, customerSession)).status,
    403,
  );
  assert.equal((await checkoutApiRequest('/api/admin/payments', 'GET', undefined, staffSession)).status, 403);

  const response = await checkoutApiRequest(
    '/api/admin/payments?page=1&limit=1&status=PENDING',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    payments: Array<PaymentDetail>;
    page: number;
    limit: number;
    totalItems: number;
  };
  assert.equal(body.page, 1);
  assert.equal(body.limit, 1);
  assert.equal(body.totalItems, 1);
  assert.equal(body.payments[0]?.order.id, orderId);
  assert.equal(body.payments[0]?.status, 'PENDING');
  assert.equal(body.payments[0]?.attempts[0]?.status, 'UNKNOWN');

  const detail = await checkoutApiRequest(`/api/admin/payments/${paymentId}`, 'GET', undefined, adminSession);
  assert.equal(detail.status, 200);
  const detailBody = (await detail.json()) as { payment: PaymentDetail };
  assert.equal(detailBody.payment.id, paymentId);
  assert.equal(detailBody.payment.receipts[0].amountVnd, '100');
  assert.equal(detailBody.payment.order.status, 'PENDING_PAYMENT');
});

test('ADMIN refund list/detail apply validated status/reason/page and remain role-protected', async () => {
  assert.equal((await checkoutApiRequest('/api/admin/refunds', 'GET')).status, 401);
  assert.equal(
    (await checkoutApiRequest('/api/admin/refunds', 'GET', undefined, customerSession)).status,
    403,
  );
  assert.equal((await checkoutApiRequest('/api/admin/refunds', 'GET', undefined, staffSession)).status, 403);
  const list = await checkoutApiRequest(
    '/api/admin/refunds?page=1&limit=1&status=PENDING_REVIEW&reason=PD05_SURPLUS',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(list.status, 200);
  const listBody = (await list.json()) as {
    refunds: Array<RefundDetail>;
    page: number;
    limit: number;
    totalItems: number;
  };
  assert.equal(listBody.page, 1);
  assert.equal(listBody.limit, 1);
  assert.equal(listBody.totalItems, 1);
  assert.equal(listBody.refunds[0]?.id, refundCaseId);
  assert.equal(listBody.refunds[0]?.remainingAmountVnd, '25');
  const detail = await checkoutApiRequest(
    `/api/admin/refunds/${refundCaseId}`,
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(detail.status, 200);
  const detailBody = (await detail.json()) as { refund: RefundDetail };
  assert.equal(detailBody.refund.status, 'PENDING_REVIEW');
  assert.equal(detailBody.refund.transfers.length, 0);
});

test('ADMIN refund event write is CSRF-protected; duplicate/idempotent and stale writes keep the ledger bounded', async () => {
  const path = `/api/admin/refunds/${refundCaseId}/events`;
  const evidenceIds = await createRefundEvidenceFixture({ kind: 'CASE', targetId: refundCaseId, adminId });
  const request = {
    amountVnd: '10',
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_ADMIN_TRANSFER',
    evidenceIds,
    actualTransferConfirmed: true,
    idempotencyKey: 'TEST_ONLY_ADMIN_REFUND_KEY',
    expectedVersion: 0,
  };
  assert.equal((await checkoutApiRequest(path, 'POST', request, customerSession)).status, 403);
  assert.equal((await checkoutApiRequest(path, 'POST', request, staffSession)).status, 403);
  const missingCsrf = await fetch(`${getCheckoutApiTestBaseUrl()}${path}`, {
    method: 'POST',
    headers: { Origin: config.clientOrigin, Cookie: adminSession.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  assert.equal(missingCsrf.status, 403);

  const first = await checkoutApiRequest(path, 'POST', request, adminSession);
  assert.equal(first.status, 200);
  const replay = await checkoutApiRequest(path, 'POST', request, adminSession);
  assert.equal(replay.status, 200);
  assert.equal(
    ((await replay.json()) as { refundCase: { status: string; amountRefundedVnd: string } }).refundCase
      .status,
    'REPLAY',
  );
  const stale = await checkoutApiRequest(
    path,
    'POST',
    {
      ...request,
      transferReference: 'TEST_ONLY_ADMIN_TRANSFER_2',
      idempotencyKey: 'TEST_ONLY_ADMIN_REFUND_KEY_2',
    },
    adminSession,
  );
  assert.equal(stale.status, 409);
  assert.equal(
    await PaymentEvent.countDocuments({ eventKind: 'REFUND_TRANSFER_CONFIRMED', refundCaseId }),
    1,
  );
  assert.equal((await Order.findById(orderId).lean().exec())?.status, 'PENDING_PAYMENT');
});

type PaymentDetail = Awaited<
  ReturnType<typeof import('../../src/payments/payment-admin-service.js').getAdminPayment>
>;

type RefundDetail = Awaited<
  ReturnType<typeof import('../../src/payments/payment-admin-service.js').getAdminRefund>
>;
