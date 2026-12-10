import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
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

let customerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminSession: CheckoutTestSession;
let orderId = '';
let variantId = '';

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
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
  variantId = new mongoose.Types.ObjectId().toString();
  const order = await seedTestOnlyOrder({
    customerId: String(customer._id),
    orderCode: 'ADMIN-WORKFLOW-001',
    idempotencyKey: 'ADMIN-WORKFLOW-001',
    status: 'CONFIRMED',
    reservationStatus: 'ALLOCATED',
    items: [
      { variantId, sku: 'ADMIN-WORKFLOW-001', productName: 'Ghế fixture', unitPriceVnd: 100n, quantity: 1n },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY',
      localityId: shipping.localityId,
      catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 100n,
    baseFeeVnd: 0n,
    groupSurchargeVnd: 0n,
  });
  orderId = order.orderId;
  await InventoryBalance.create({ variantId, onHand: 1n, reserved: 1n, openingStatus: 'OPENING_RECORDED' });
});

test('ADMIN may advance a payment-confirmed order to PROCESSING with expected version', async () => {
  const response = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/status`,
    'PATCH',
    {
      expectedVersion: 0,
      toStatus: 'PROCESSING',
    },
    adminSession,
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    order: { status: string; version: number; paymentSummary: unknown; refundSummary: unknown };
  };
  assert.equal(body.order.status, 'PROCESSING');
  assert.equal(body.order.version, 1);
  assert.equal(body.order.paymentSummary, null);
  assert.equal(body.order.refundSummary, null);
});

test('CUSTOMER, STAFF and guest cannot mutate Admin order status', async () => {
  const customer = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/status`,
    'PATCH',
    { expectedVersion: 0, toStatus: 'PROCESSING' },
    customerSession,
  );
  const staff = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/status`,
    'PATCH',
    { expectedVersion: 0, toStatus: 'PROCESSING' },
    staffSession,
  );
  const guest = await checkoutApiRequest(`/api/admin/orders/${orderId}/status`, 'PATCH', {
    expectedVersion: 0,
    toStatus: 'PROCESSING',
  });
  assert.equal(customer.status, 403);
  assert.equal(staff.status, 403);
  assert.equal(guest.status, 401);
});

test('Admin order list and detail routes deny CUSTOMER, STAFF and guest sessions', async () => {
  const paths = ['/api/admin/orders', `/api/admin/orders/${orderId}`];
  for (const path of paths) {
    assert.equal((await checkoutApiRequest(path)).status, 401);
    assert.equal((await checkoutApiRequest(path, 'GET', undefined, customerSession)).status, 403);
    assert.equal((await checkoutApiRequest(path, 'GET', undefined, staffSession)).status, 403);
    assert.equal((await checkoutApiRequest(path, 'GET', undefined, adminSession)).status, 200);
  }
});

test('ADMIN stale order version conflicts without changing the current workflow state', async () => {
  const stale = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/status`,
    'PATCH',
    {
      expectedVersion: 0,
      toStatus: 'PROCESSING',
    },
    adminSession,
  );
  assert.equal(stale.status, 409);
  assert.equal((await Order.findById(orderId).lean())?.status, 'PROCESSING');
  assert.equal((await Order.findById(orderId).lean())?.version, 1);
  assert.equal(await InventoryIssue.countDocuments({ orderId }), 0);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: orderId, kind: 'ISSUE' }), 0);
});

test('Admin has no public paid-state mutation endpoint', async () => {
  const response = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/paid`,
    'POST',
    { paymentStatus: 'PAID' },
    adminSession,
  );
  assert.equal(response.status, 404);
});

test('ADMIN SHIPPING delegates to the atomic D-06 issue and COMPLETED does not change stock twice', async () => {
  const shipping = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/status`,
    'PATCH',
    {
      expectedVersion: 1,
      toStatus: 'SHIPPING',
    },
    adminSession,
  );
  assert.equal(shipping.status, 200);
  assert.equal(
    ((await shipping.json()) as { order: { status: string; version: number } }).order.status,
    'SHIPPING',
  );
  assert.equal(await InventoryIssue.countDocuments({ orderId, status: 'POSTED' }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId, status: 'CONSUMED' }), 1);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: orderId, kind: 'ISSUE' }), 1);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.onHand, 0);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.reserved, 0);

  const unsupportedDeliveryFailure = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/status`,
    'PATCH',
    {
      expectedVersion: 2,
      toStatus: 'DELIVERY_FAILED',
    },
    adminSession,
  );
  assert.equal(unsupportedDeliveryFailure.status, 400);
  assert.equal((await Order.findById(orderId).lean())?.status, 'SHIPPING');
  assert.equal(await InventoryIssue.countDocuments({ orderId, status: 'POSTED' }), 1);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: orderId, kind: 'ISSUE' }), 1);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.onHand, 0);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.reserved, 0);

  const completed = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/status`,
    'PATCH',
    {
      expectedVersion: 2,
      toStatus: 'COMPLETED',
    },
    adminSession,
  );
  assert.equal(completed.status, 200);
  assert.equal((await Order.findById(orderId).lean())?.status, 'COMPLETED');
  assert.equal(await InventoryIssue.countDocuments({ orderId, status: 'POSTED' }), 1);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: orderId, kind: 'ISSUE' }), 1);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.onHand, 0);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.reserved, 0);
});
