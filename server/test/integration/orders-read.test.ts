import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import User from '../../src/models/User.js';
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

let customerAId = '';
let customerAEmail = '';
let customerAOrderId = '';
let customerASecondOrderId = '';
let customerBOrderId = '';
let customerASession: CheckoutTestSession;
let customerBSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminSession: CheckoutTestSession;

before(async () => {
  await startCheckoutApiTest();
  const [customerA, customerB, staff, admin] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('ADMIN'),
  ]);
  customerAId = String(customerA._id);
  customerAEmail = customerA.email;
  [customerASession, customerBSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customerA.email),
    loginCheckoutUser(customerB.email),
    loginCheckoutUser(staff.email),
    loginCheckoutUser(admin.email),
  ]);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
  const fixtureA = await seedTestOnlyOrder({
    customerId: customerAId,
    orderCode: 'READ-A',
    idempotencyKey: 'READ-A',
    items: [{
      variantId: new mongoose.Types.ObjectId().toString(), sku: 'READ-A', productName: 'Ghế A',
      unitPriceVnd: 100_000n, quantity: 1n, groupCode: 'CHAIR', groupName: 'Ghế', perUnitSurchargeVnd: 5_000n,
    }],
    shippingAddress: {
      recipientName: 'Khách A', phone: '0000000001', streetAddress: 'Địa chỉ A',
      localityId: shipping.localityId, catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 100_000n,
    baseFeeVnd: 10_000n,
    groupSurchargeVnd: 5_000n,
  });
  const fixtureB = await seedTestOnlyOrder({
    customerId: String(customerB._id),
    orderCode: 'READ-B',
    idempotencyKey: 'READ-B',
    items: [{
      variantId: new mongoose.Types.ObjectId().toString(), sku: 'READ-B', productName: 'Ghế B',
      unitPriceVnd: 200_000n, quantity: 1n, groupCode: 'CHAIR', groupName: 'Ghế', perUnitSurchargeVnd: 5_000n,
    }],
    shippingAddress: {
      recipientName: 'Khách B', phone: '0000000002', streetAddress: 'Địa chỉ B',
      localityId: shipping.localityId, catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 200_000n,
    baseFeeVnd: 10_000n,
    groupSurchargeVnd: 5_000n,
  });
  customerAOrderId = fixtureA.orderId;
  customerBOrderId = fixtureB.orderId;
  const fixtureASecond = await seedTestOnlyOrder({
    customerId: customerAId,
    orderCode: 'READ-A-SECOND',
    idempotencyKey: 'READ-A-SECOND',
    items: [{
      variantId: new mongoose.Types.ObjectId().toString(), sku: 'READ-A-SECOND', productName: 'Bàn A',
      unitPriceVnd: 300_000n, quantity: 1n, groupCode: 'TABLE', groupName: 'Bàn', perUnitSurchargeVnd: 0n,
    }],
    shippingAddress: {
      recipientName: 'Khách A', phone: '0000000001', streetAddress: 'Địa chỉ A',
      localityId: shipping.localityId, catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 300_000n,
    baseFeeVnd: 10_000n,
    groupSurchargeVnd: 0n,
  });
  customerASecondOrderId = fixtureASecond.orderId;
});

test('CUSTOMER list returns only orders owned by the current account', async () => {
  const response = await checkoutApiRequest('/api/orders', 'GET', undefined, customerASession);
  assert.equal(response.status, 200);
  const body = await response.json() as { orders: Array<{ id: string }> };
  assert.deepEqual(new Set(body.orders.map((order) => order.id)), new Set([customerAOrderId, customerASecondOrderId]));
});

test('CUSTOMER cannot read a foreign order or an unknown order', async () => {
  const foreign = await checkoutApiRequest(`/api/orders/${customerBOrderId}`, 'GET', undefined, customerASession);
  const unknown = await checkoutApiRequest(`/api/orders/${new mongoose.Types.ObjectId()}`, 'GET', undefined, customerASession);
  assert.equal(foreign.status, 404);
  assert.equal(unknown.status, 404);
  assert.deepEqual(await foreign.json(), await unknown.json());
});

test('CUSTOMER order list paginates only their own orders', async () => {
  const firstPage = await checkoutApiRequest('/api/orders?page=1&limit=1', 'GET', undefined, customerASession);
  const secondPage = await checkoutApiRequest('/api/orders?page=2&limit=1', 'GET', undefined, customerASession);
  assert.equal(firstPage.status, 200);
  assert.equal(secondPage.status, 200);
  const first = await firstPage.json() as { orders: Array<{ id: string }>; totalItems: number; page: number; limit: number };
  const second = await secondPage.json() as { orders: Array<{ id: string }>; totalItems: number; page: number; limit: number };
  assert.equal(first.totalItems, 2);
  assert.equal(first.page, 1);
  assert.equal(first.limit, 1);
  assert.equal(second.page, 2);
  assert.deepEqual(new Set([first.orders[0]?.id, second.orders[0]?.id]), new Set([customerAOrderId, customerASecondOrderId]));
});

test('CUSTOMER and ADMIN order lists search/filter/date-range on the server without crossing owner scope', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const customer = await checkoutApiRequest(`/api/orders?q=read-a-second&status=PENDING_PAYMENT&from=${today}&to=${today}&limit=1`, 'GET', undefined, customerASession);
  assert.equal(customer.status, 200);
  const customerBody = await customer.json() as { orders: Array<{ id: string; orderCode: string }>; totalItems: number; page: number };
  assert.equal(customerBody.totalItems, 1);
  assert.equal(customerBody.orders[0]?.id, customerASecondOrderId);
  assert.equal(customerBody.orders[0]?.orderCode, 'TEST_ONLY-READ-A-SECOND');

  const admin = await checkoutApiRequest(`/api/admin/orders?q=read-b&from=${today}&to=${today}`, 'GET', undefined, adminSession);
  assert.equal(admin.status, 200);
  const adminBody = await admin.json() as { orders: Array<{ id: string; orderCode: string }>; totalItems: number };
  assert.equal(adminBody.totalItems, 1);
  assert.equal(adminBody.orders[0]?.id, customerBOrderId);
  assert.equal(adminBody.orders[0]?.orderCode, 'TEST_ONLY-READ-B');

  assert.equal((await checkoutApiRequest('/api/orders?from=2026-11-04&to=2026-11-02', 'GET', undefined, customerASession)).status, 400);
  assert.equal((await checkoutApiRequest('/api/admin/orders?limit=101', 'GET', undefined, adminSession)).status, 400);
});

test('disabled account and expired session cannot read order data', async () => {
  const user = await User.findById(customerAId).exec();
  assert.ok(user);
  try {
    user.isActive = false;
    await user.save();
    const disabled = await checkoutApiRequest('/api/orders', 'GET', undefined, customerASession);
    assert.equal(disabled.status, 401);
  } finally {
    user.isActive = true;
    await user.save();
  }

  const originalDateNow = Date.now;
  try {
    Date.now = () => originalDateNow() + 9 * 60 * 60 * 1000;
    const expired = await checkoutApiRequest('/api/orders', 'GET', undefined, customerASession);
    assert.equal(expired.status, 401);
  } finally {
    Date.now = originalDateNow;
  }
  customerASession = await loginCheckoutUser(customerAEmail);
});

test('STAFF and guest have no order API access; ADMIN reads orders only through the Admin route', async () => {
  const staff = await checkoutApiRequest('/api/orders', 'GET', undefined, staffSession);
  const guest = await checkoutApiRequest('/api/orders');
  const adminCustomerRoute = await checkoutApiRequest('/api/orders', 'GET', undefined, adminSession);
  const adminRoute = await checkoutApiRequest('/api/admin/orders', 'GET', undefined, adminSession);
  assert.equal(staff.status, 403);
  assert.equal(guest.status, 401);
  assert.equal(adminCustomerRoute.status, 403);
  assert.equal(adminRoute.status, 200);
});

test('order reads do not alter immutable snapshots, reservations or ownership', async () => {
  const orderBefore = await Order.find({}).sort({ _id: 1 }).lean();
  const reservationsBefore = await InventoryReservation.find({}).sort({ orderId: 1 }).lean();
  const [customerAList, customerBDetail, adminList] = await Promise.all([
    checkoutApiRequest('/api/orders', 'GET', undefined, customerASession),
    checkoutApiRequest(`/api/orders/${customerBOrderId}`, 'GET', undefined, customerBSession),
    checkoutApiRequest('/api/admin/orders', 'GET', undefined, adminSession),
  ]);
  assert.deepEqual([customerAList.status, customerBDetail.status, adminList.status], [200, 200, 200]);
  assert.deepEqual(await Order.find({}).sort({ _id: 1 }).lean(), orderBefore);
  assert.deepEqual(await InventoryReservation.find({}).sort({ orderId: 1 }).lean(), reservationsBefore);
});
