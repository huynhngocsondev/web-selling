import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import CustomerReturnRequest from '../../src/models/CustomerReturnRequest.js';
import ReturnRefundObligation from '../../src/models/ReturnRefundObligation.js';
import { createRefundEvidenceFixture } from '../helpers/refund-evidence-fixture.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

let customer: CheckoutTestSession;
let admin: CheckoutTestSession;
let staff: CheckoutTestSession;
let other: CheckoutTestSession;
let customerId = '';
let actorId = '';
let localityId = '';
let catalogVersionId = '';
before(async () => {
  await startCheckoutApiTest();
  const [buyer, administrator, employee, stranger] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('ADMIN'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('CUSTOMER'),
  ]);
  customerId = String(buyer._id);
  actorId = String(administrator._id);
  [customer, admin, staff, other] = await Promise.all([
    loginCheckoutUser(buyer.email),
    loginCheckoutUser(administrator.email),
    loginCheckoutUser(employee.email),
    loginCheckoutUser(stranger.email),
  ]);
  const shipping = await seedTestOnlyShippingFixture({ actorId });
  localityId = shipping.localityId;
  catalogVersionId = shipping.catalogVersionId;
});
after(stopCheckoutApiTest);
async function paidOrder(method: 'VNPAY' | 'BANK_TRANSFER' = 'VNPAY') {
  const variant = await createCheckoutVariant();
  const now = new Date();
  const paymentDueAt = new Date(now.getTime() + 15 * 60_000);
  const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60_000);
  const fixture = await seedTestOnlyOrder({
    customerId,
    orderCode: `PAID-CANCEL-${variant.variantId}`,
    idempotencyKey: `paid-cancel-${variant.variantId}`,
    deadlinePolicyVersion: '008_V1',
    paymentDueAt,
    verificationEndsAt,
    now,
    status: 'PROCESSING',
    reservationStatus: 'ALLOCATED',
    items: [
      {
        variantId: variant.variantId,
        sku: variant.sku,
        productName: variant.productName,
        unitPriceVnd: 1000n,
        quantity: 2n,
      },
    ],
    shippingAddress: {
      recipientName: 'TEST',
      phone: '0000000000',
      streetAddress: 'TEST',
      localityId,
      catalogVersionId,
    },
    subtotalVnd: 2000n,
    baseFeeVnd: 100n,
    groupSurchargeVnd: 0n,
  });
  await Order.updateOne(
    { _id: fixture.orderId },
    {
      $set: {
        statusHistory: [
          { status: 'CONFIRMED', at: now, actorId, reason: 'TEST_ONLY verified settlement fixture' },
          { status: 'PROCESSING', at: now, actorId, reason: null },
        ],
      },
    },
  );
  await Payment.create({
    orderId: fixture.orderId,
    customerId,
    deadlinePolicyVersion: '008_V1',
    method,
    providerId: method,
    status: 'PAID',
    amountDueVnd: 2100n,
    verifiedReceivedAmountVnd: 2100n,
    paymentDueAt,
    verificationEndsAt,
  });
  return { ...fixture, variantId: variant.variantId };
}
const payload = {
  type: 'CANCEL_PAID_BEFORE_SHIPPING',
  expectedOrderVersion: 0,
  reason: 'TEST_ONLY hủy trước giao',
  idempotencyKey: 'TEST-CANCEL-PAID-REQUEST',
};
const create = (id: string, session = customer, input = payload) =>
  checkoutApiRequest(`/api/orders/${id}/return-requests`, 'POST', input, session);
const review = (id: string, input: unknown, session = admin) =>
  checkoutApiRequest(`/api/admin/return-requests/${id}/paid-cancellation-review`, 'POST', input, session);
const ship = (id: string, version: number) =>
  checkoutApiRequest(
    `/api/admin/orders/${id}/status`,
    'PATCH',
    { expectedVersion: version, toStatus: 'SHIPPING' },
    admin,
  );

test('owner-only paid cancellation request blocks shipping; rejection permits shipping', async () => {
  const f = await paidOrder();
  assert.equal(
    (await checkoutApiRequest(`/api/orders/${f.orderId}/return-requests`, 'POST', payload)).status,
    401,
  );
  assert.equal((await create(f.orderId, other)).status, 404);
  assert.equal((await create(f.orderId, { ...customer, csrfToken: '' })).status, 403);
  const result = await create(f.orderId);
  assert.equal(result.status, 201, await result.clone().text());
  const { id } = (await result.json()) as { id: string };
  assert.equal((await create(f.orderId)).status, 200);
  assert.equal((await create(f.orderId, customer, { ...payload, reason: 'TEST_ONLY thay đổi' })).status, 409);
  const order = await Order.findById(f.orderId).exec();
  assert.ok(order);
  const adminRead = await checkoutApiRequest(`/api/admin/orders/${f.orderId}`, 'GET', undefined, admin);
  assert.equal(adminRead.status, 200);
  const snapshot = (await adminRead.json()) as {
    order: { shippingEligible: boolean; paidCancellationPending: boolean };
  };
  assert.equal(snapshot.order.shippingEligible, false);
  assert.equal(snapshot.order.paidCancellationPending, true);
  assert.equal((await ship(f.orderId, order.version)).status, 409);
  const decision = {
    expectedVersion: 0,
    idempotencyKey: 'TEST-CANCEL-REJECT-001',
    decision: 'REJECT',
    reason: 'TEST_ONLY lý do từ chối',
  };
  assert.equal((await review(id, decision, staff)).status, 403);
  assert.equal((await review(id, decision, admin)).status, 200);
  assert.equal((await review(id, decision, admin)).status, 200);
  assert.equal((await review(id, { ...decision, reason: 'TEST_ONLY thay đổi' }, admin)).status, 409);
  const updated = await Order.findById(f.orderId).exec();
  assert.ok(updated);
  assert.equal((await ship(f.orderId, updated.version)).status, 200);
});
test('a cancellation awaiting review blocks starting fulfillment from CONFIRMED, even with the current version', async () => {
  const f = await paidOrder();
  await Order.updateOne(
    { _id: f.orderId },
    { $set: { status: 'CONFIRMED' }, $pull: { statusHistory: { status: 'PROCESSING' } } },
  );
  const created = await create(f.orderId);
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: string };
  const before = await Order.findById(f.orderId).lean();
  assert.ok(before);
  const process = (version: number) =>
    checkoutApiRequest(
      `/api/admin/orders/${f.orderId}/status`,
      'PATCH',
      { expectedVersion: version, toStatus: 'PROCESSING' },
      admin,
    );
  const blocked = await process(before.version);
  assert.equal(blocked.status, 409);
  assert.equal(((await blocked.json()) as { error: { code: string } }).error.code, 'RETURN_REQUEST_ACTIVE');
  assert.deepEqual(await Order.findById(f.orderId).lean(), before);
  assert.equal(await InventoryIssue.countDocuments({ orderId: f.orderId }), 0);
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.orderId, status: 'ALLOCATED' }), 1);

  const rejected = await review(id, {
    expectedVersion: 0,
    idempotencyKey: 'TEST-CANCEL-REJECT-PROCESSING',
    decision: 'REJECT',
    reason: 'TEST_ONLY lý do từ chối',
  });
  assert.equal(rejected.status, 200);
  const afterReview = await Order.findById(f.orderId).lean();
  assert.ok(afterReview);
  assert.equal((await process(afterReview.version)).status, 200);
  assert.equal((await Order.findById(f.orderId).lean())?.status, 'PROCESSING');
});
test('VNPAY paid cancellation keeps the existing customer/admin workflow and creates a manual-only obligation', async () => {
  const f = await paidOrder('VNPAY');
  const created = await create(f.orderId);
  assert.equal(created.status, 201, await created.clone().text());
  const { id } = (await created.json()) as { id: string };
  const current = await Order.findById(f.orderId).exec();
  assert.ok(current);
  assert.equal((await ship(f.orderId, current.version)).status, 409);
  const approved = await review(id, {
    expectedVersion: 0,
    idempotencyKey: 'TEST-VNPAY-CANCEL-APPROVE',
    decision: 'APPROVE',
    reason: 'TEST_ONLY VNPAY cancellation',
  });
  assert.equal(approved.status, 200);
  const order = await Order.findById(f.orderId).exec();
  const payment = await Payment.findOne({ orderId: f.orderId }).exec();
  const obligation = await ReturnRefundObligation.findOne({ requestId: id }).exec();
  assert.equal(order?.status, 'CANCELLED');
  assert.equal(payment?.status, 'PAID');
  assert.ok(obligation);
  assert.equal(obligation.targetAmountVnd, order?.totalVnd);
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.orderId, status: 'RELEASED' }), 1);
});
test('a pending cancellation and shipping cannot both commit when raced', async () => {
  const f = await paidOrder();
  const created = await create(f.orderId);
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: string };
  const current = await Order.findById(f.orderId).exec();
  assert.ok(current);
  const [approval, shipping] = await Promise.all([
    review(id, {
      expectedVersion: 0,
      idempotencyKey: 'TEST-CANCEL-RACE-APPROVAL',
      decision: 'APPROVE',
      reason: 'TEST_ONLY duyệt',
    }),
    ship(f.orderId, current.version),
  ]);
  assert.equal(approval.status, 200);
  assert.equal(shipping.status, 409);
  assert.equal((await Order.findById(f.orderId))?.status, 'CANCELLED');
  assert.equal(await InventoryIssue.countDocuments({ orderId: f.orderId }), 0);
});
test('unpaid and stale VNPAY orders do not create cancellation requests', async () => {
  const f = await paidOrder();
  const stale = await create(f.orderId, customer, { ...payload, expectedOrderVersion: 1 });
  assert.equal(stale.status, 409);
  await Payment.updateOne(
    { orderId: f.orderId },
    { $set: { status: 'PENDING', verifiedReceivedAmountVnd: 0n } },
  );
  assert.equal((await create(f.orderId)).status, 409);
  assert.equal(await CustomerReturnRequest.countDocuments({ orderId: f.orderId }), 0);
});
test('failed release rolls back order, request and refund obligation', async () => {
  const f = await paidOrder();
  const created = await create(f.orderId);
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: string };
  await InventoryBalance.updateOne({ variantId: f.variantId }, { $set: { reserved: 0n } });
  const before = await Order.findById(f.orderId).lean();
  const response = await review(id, {
    expectedVersion: 0,
    idempotencyKey: 'TEST-CANCEL-ROLLBACK-01',
    decision: 'APPROVE',
    reason: 'TEST_ONLY duyệt',
  });
  assert.equal(response.status, 409);
  assert.deepEqual(await Order.findById(f.orderId).lean(), before);
  assert.equal((await CustomerReturnRequest.findById(id))?.status, 'SUBMITTED');
  assert.equal(await ReturnRefundObligation.countDocuments({ requestId: id }), 0);
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.orderId, status: 'ALLOCATED' }), 1);
});
test('ADMIN approval cancels, releases allocated stock and creates one pending obligation', async () => {
  const f = await paidOrder();
  const before = await InventoryBalance.findOne({ variantId: f.variantId }).exec();
  assert.ok(before);
  const created = await create(f.orderId);
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: string };
  const decision = {
    expectedVersion: 0,
    idempotencyKey: 'TEST-CANCEL-APPROVE-01',
    decision: 'APPROVE',
    reason: 'TEST_ONLY hợp lệ',
  };
  const [a, b] = await Promise.all([review(id, decision), review(id, decision)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal((await Order.findById(f.orderId))?.status, 'CANCELLED');
  assert.equal((await Payment.findOne({ orderId: f.orderId }))?.status, 'PAID');
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.orderId, status: 'RELEASED' }), 1);
  const balance = await InventoryBalance.findOne({ variantId: f.variantId }).exec();
  assert.equal(balance?.onHand, before.onHand);
  assert.equal(balance?.reserved, before.reserved - 2n);
  const obligation = await ReturnRefundObligation.findOne({ requestId: id }).exec();
  assert.ok(obligation);
  assert.equal(obligation.targetAmountVnd, 2100n);
  assert.equal(obligation.amountRefundedVnd, 0n);
  assert.equal(obligation.status, 'PENDING');
  assert.equal(await ReturnRefundObligation.countDocuments({ requestId: id }), 1);
  const refundEvidence = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId: actorId,
  });
  const refund = {
    obligationId: String(obligation._id),
    expectedVersion: 0,
    amountVnd: '1000',
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_PAID_CANCEL_REFUND',
    evidenceIds: refundEvidence,
    idempotencyKey: 'TEST-PAID-CANCEL-REFUND',
    actualTransferConfirmed: true,
  };
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${id}/refund-transfers`,
        'POST',
        { ...refund, actualTransferConfirmed: false },
        admin,
      )
    ).status,
    400,
  );
  assert.equal((await ReturnRefundObligation.findById(obligation._id))?.amountRefundedVnd, 0n);
  assert.equal(
    (await checkoutApiRequest(`/api/admin/return-requests/${id}/refund-transfers`, 'POST', refund, staff))
      .status,
    403,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/return-requests/${id}/refund-transfers`, 'POST', refund, admin))
      .status,
    200,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/return-requests/${id}/refund-transfers`, 'POST', refund, admin))
      .status,
    200,
  );
  assert.equal((await ReturnRefundObligation.findById(obligation._id))?.status, 'PARTIALLY_REFUNDED');
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${id}/refund-transfers`,
        'POST',
        { ...refund, amountVnd: '1001' },
        admin,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${id}/refund-transfers`,
        'POST',
        { ...refund, idempotencyKey: 'TEST-PAID-CANCEL-REFUND-DUP', expectedVersion: 1 },
        admin,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${id}/refund-transfers`,
        'POST',
        {
          ...refund,
          amountVnd: '1101',
          transferReference: 'TEST_ONLY_PAID_REFUND_OVER',
          idempotencyKey: 'TEST-PAID-CANCEL-OVER',
          expectedVersion: 1,
        },
        admin,
      )
    ).status,
    409,
  );
  const finalEvidence = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId: actorId,
  });
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${id}/refund-transfers`,
        'POST',
        {
          ...refund,
          amountVnd: '1100',
          transferReference: 'TEST_ONLY_PAID_CANCEL_FINAL',
          evidenceIds: finalEvidence,
          idempotencyKey: 'TEST-PAID-CANCEL-FINAL',
          expectedVersion: 1,
        },
        admin,
      )
    ).status,
    200,
  );
  assert.equal((await ReturnRefundObligation.findById(obligation._id))?.status, 'REFUNDED');
  assert.equal((await Order.findById(f.orderId))?.status, 'CANCELLED');
  assert.equal((await Payment.findOne({ orderId: f.orderId }))?.status, 'PAID');
});
test('request creation races SHIPPING through the shared order fence', async () => {
  const f = await paidOrder();
  const [request, shipping] = await Promise.all([create(f.orderId), ship(f.orderId, 0)]);
  assert.ok(
    (request.status === 201 && shipping.status === 409) ||
      (request.status === 409 && shipping.status === 200),
    `${request.status}/${shipping.status}`,
  );
  const order = await Order.findById(f.orderId).lean();
  const count = await CustomerReturnRequest.countDocuments({ orderId: f.orderId, status: 'SUBMITTED' });
  assert.ok((order?.status === 'PROCESSING' && count === 1) || (order?.status === 'SHIPPING' && count === 0));
  assert.equal(
    await InventoryIssue.countDocuments({ orderId: f.orderId, status: 'POSTED' }),
    order?.status === 'SHIPPING' ? 1 : 0,
  );
});
test('delivered VNPAY PAID fixture supports return and explicit manual refund without provider calls', async () => {
  const f = await paidOrder();
  assert.equal((await ship(f.orderId, 0)).status, 200);
  const shipped = await Order.findById(f.orderId).exec();
  assert.ok(shipped);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${f.orderId}/status`,
        'PATCH',
        { expectedVersion: shipped.version, toStatus: 'COMPLETED' },
        admin,
      )
    ).status,
    200,
  );
  const delivered = await Order.findById(f.orderId).exec();
  assert.ok(delivered);
  const created = await checkoutApiRequest(
    `/api/orders/${f.orderId}/return-requests`,
    'POST',
    {
      type: 'RETURN_DELIVERED',
      expectedOrderVersion: delivered.version,
      idempotencyKey: 'TEST-VNPAY-RETURN-01',
      lines: [
        {
          orderItemId: f.orderItemIds[0],
          requestedQty: '1',
          reason: 'DEFECTIVE_PRODUCT',
          description: 'TEST lỗi',
          explanation: 'TEST không nhìn thấy',
          visibleDefect: false,
          evidenceIds: [],
        },
      ],
    },
    customer,
  );
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: string };
  const review = await checkoutApiRequest(
    `/api/admin/return-requests/${id}/review`,
    'POST',
    {
      idempotencyKey: 'TEST-VNPAY-REVIEW',
      expectedVersion: 0,
      lines: [{ orderItemId: f.orderItemIds[0], approvedQty: '1', decisionReason: '' }],
    },
    admin,
  );
  assert.equal(review.status, 200);
  const inspect = await checkoutApiRequest(
    `/api/admin/return-requests/${id}/inspect`,
    'POST',
    {
      idempotencyKey: 'TEST-VNPAY-INSPECT',
      expectedVersion: 1,
      lines: [
        {
          orderItemId: f.orderItemIds[0],
          receivedQty: '1',
          acceptedQty: '1',
          storeFault: true,
          inspectionReason: '',
        },
      ],
    },
    admin,
  );
  assert.equal(inspect.status, 200);
  const obligation = await ReturnRefundObligation.findOne({ requestId: id }).exec();
  assert.ok(obligation);
  assert.equal(obligation.targetAmountVnd, 1000n);
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId: actorId,
  });
  const refund = await checkoutApiRequest(
    `/api/admin/return-requests/${id}/refund-transfers`,
    'POST',
    {
      obligationId: String(obligation._id),
      expectedVersion: 0,
      amountVnd: '1000',
      refundMethod: 'BANK_TRANSFER',
      transferReference: 'TEST_ONLY_VNPAY_MANUAL_RETURN',
      evidenceIds,
      idempotencyKey: 'TEST-VNPAY-MANUAL-RETURN',
      actualTransferConfirmed: true,
    },
    admin,
  );
  assert.equal(refund.status, 200);
  assert.equal((await Order.findById(f.orderId))?.status, 'COMPLETED');
  assert.equal((await Payment.findOne({ orderId: f.orderId }))?.status, 'PAID');
  assert.equal((await ReturnRefundObligation.findById(obligation._id))?.status, 'REFUNDED');
});
