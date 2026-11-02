import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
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

after(stopCheckoutApiTest);

let customerSession: CheckoutTestSession;

before(async () => {
  await startCheckoutApiTest();
  const customer = await createCheckoutUser('CUSTOMER');
  customerSession = await loginCheckoutUser(customer.email);
});

test('guest cannot create an order or set payment state', async () => {
  for (const attempt of [
    { method: 'POST', path: '/api/orders', body: { status: 'PENDING_PAYMENT' } },
    { method: 'POST', path: '/api/orders/test-order/mark-paid', body: { status: 'PAID' } },
    { method: 'PATCH', path: '/api/orders/test-order/payment', body: { paymentStatus: 'PAID' } },
  ]) {
    const response = await checkoutApiRequest(attempt.path, attempt.method, attempt.body);
    assert.equal(response.status, 401);
  }
});

test('authenticated CUSTOMER still cannot create public orders or set PAID state', async () => {
  for (const attempt of [
    { method: 'POST', path: '/api/orders', body: { status: 'PENDING_PAYMENT' } },
    { method: 'POST', path: '/api/orders/test-order/mark-paid', body: { status: 'PAID' } },
    { method: 'PATCH', path: '/api/orders/test-order/payment', body: { paymentStatus: 'PAID' } },
  ]) {
    const response = await checkoutApiRequest(attempt.path, attempt.method, attempt.body, customerSession);
    assert.equal(response.status, 404, `${attempt.method} ${attempt.path} must remain absent in feature 007.`);
  }
  assert.equal(await Order.countDocuments(), 0);
  assert.equal(await InventoryReservation.countDocuments(), 0);
});
