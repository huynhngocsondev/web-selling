import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { config } from '../../src/config.js';
import Cart from '../../src/models/Cart.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import ShippingRate from '../../src/models/ShippingRate.js';
import Variant from '../../src/models/Variant.js';
import {
  addCheckoutCartLine,
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  getCheckoutApiTestBaseUrl,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';
import { createOrderWithPaymentIntent } from '../../src/payments/payment-intent-service.js';

after(stopCheckoutApiTest);

let customerId: string;
let customerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminSession: CheckoutTestSession;
let cartId: string;
let cartVersion: number;
let variantId: string;
let localityId: string;
let rateId: string;

before(async () => {
  await startCheckoutApiTest();
  const [customer, staff, admin] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('ADMIN'),
  ]);
  customerId = String(customer._id);
  [customerSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email),
    loginCheckoutUser(staff.email),
    loginCheckoutUser(admin.email),
  ]);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id), localityCode: '01' });
  localityId = shipping.localityId;
  rateId = shipping.shippingRateId;
  const variant = await createCheckoutVariant();
  variantId = variant.variantId;
  const assigned = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variantId}`,
    'PATCH',
    {
      shippingGroupId: shipping.shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assigned.status, 200);
  const cart = await addCheckoutCartLine(customerId, variantId);
  cartId = cart.cartId;
  cartVersion = cart.version;
});

function quoteRequest(expectedCartVersion = cartVersion) {
  return {
    expectedCartId: cartId,
    expectedCartVersion,
    recipientName: 'TEST_ONLY recipient',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY street',
    localityId,
    wardCode: '00004',
  };
}

async function currentQuote() {
  const response = await checkoutApiRequest('/api/checkout/quote', 'POST', quoteRequest(), customerSession);
  assert.equal(response.status, 200);
  return (await response.json()) as { quoteFingerprint: string };
}

function placementRequest(quoteFingerprint: string, key = 'TEST_ONLY-PLACE-001') {
  return {
    ...quoteRequest(),
    quoteFingerprint,
    method: 'COD',
    idempotencyKey: key,
  };
}

async function recordCounts() {
  return {
    orders: await Order.countDocuments(),
    payments: await Payment.countDocuments(),
    attempts: await PaymentAttempt.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
  };
}

async function assertNoPlacementWrites(before: Awaited<ReturnType<typeof recordCounts>>) {
  assert.deepEqual(await recordCounts(), before);
}

test('public placement requires CUSTOMER auth and CSRF; STAFF and guests cannot reach placement', async () => {
  const payload = placementRequest('0'.repeat(64));
  const guest = await checkoutApiRequest('/api/orders', 'POST', payload);
  assert.equal(guest.status, 401);

  const staff = await checkoutApiRequest('/api/orders', 'POST', payload, staffSession);
  assert.equal(staff.status, 403);

  const noCsrf = await fetch(`${getCheckoutApiTestBaseUrl()}/api/orders`, {
    method: 'POST',
    headers: {
      Origin: config.clientOrigin,
      Cookie: customerSession.cookie,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  assert.equal(noCsrf.status, 403);
  assert.equal(((await noCsrf.json()) as { error: { code: string } }).error.code, 'CSRF_INVALID');

  const missingWard = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...payload,
      wardCode: undefined,
    },
    customerSession,
  );
  assert.equal(missingWard.status, 400);
});

test('a fresh quote cannot create an order while VNPAY Sandbox capability is unavailable', async () => {
  const beforeCounts = await recordCounts();
  const beforeCart = await Cart.findById(cartId).lean().exec();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean().exec();
  const quote = await currentQuote();
  const response = await checkoutApiRequest(
    '/api/orders',
    'POST',
    { ...placementRequest(quote.quoteFingerprint), method: 'VNPAY' },
    customerSession,
  );
  assert.equal(response.status, 503);
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    'PAYMENT_CAPABILITY_UNAVAILABLE',
  );
  await assertNoPlacementWrites(beforeCounts);
  assert.equal((await Cart.findById(cartId).lean().exec())?.version, beforeCart?.version);
  assert.deepEqual((await Cart.findById(cartId).lean().exec())?.items, beforeCart?.items);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean().exec())?.onHand, beforeBalance?.onHand);
  assert.equal(
    (await InventoryBalance.findOne({ variantId }).lean().exec())?.reserved,
    beforeBalance?.reserved,
  );
});

test('a stale cart version is rejected before any order, payment intent, attempt or stock write', async () => {
  const quote = await currentQuote();
  const beforeCounts = await recordCounts();
  const beforeCart = await Cart.findById(cartId).lean().exec();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean().exec();
  const response = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...placementRequest(quote.quoteFingerprint),
      expectedCartVersion: cartVersion + 1,
    },
    customerSession,
  );
  assert.equal(response.status, 409);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'CART_CHANGED');
  await assertNoPlacementWrites(beforeCounts);
  assert.equal((await Cart.findById(cartId).lean().exec())?.version, beforeCart?.version);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean().exec())?.onHand, beforeBalance?.onHand);
  assert.equal(
    (await InventoryBalance.findOne({ variantId }).lean().exec())?.reserved,
    beforeBalance?.reserved,
  );
});

test('changed available stock invalidates the confirmed quote without partial writes', async () => {
  const quote = await currentQuote();
  const beforeCounts = await recordCounts();
  const beforeCart = await Cart.findById(cartId).lean().exec();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean().exec();
  assert.ok(beforeBalance);
  try {
    await InventoryBalance.updateOne({ variantId }, { $set: { onHand: 1n, reserved: 0n } }).exec();
    const response = await checkoutApiRequest(
      '/api/orders',
      'POST',
      placementRequest(quote.quoteFingerprint),
      customerSession,
    );
    assert.equal(response.status, 409);
    assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'INVENTORY_CHANGED');
    await assertNoPlacementWrites(beforeCounts);
    assert.equal((await Cart.findById(cartId).lean().exec())?.version, beforeCart?.version);
    assert.equal((await InventoryBalance.findOne({ variantId }).lean().exec())?.onHand, 1);
    assert.equal((await InventoryBalance.findOne({ variantId }).lean().exec())?.reserved, 0);
  } finally {
    await InventoryBalance.updateOne(
      { variantId },
      {
        $set: {
          onHand: beforeBalance.onHand,
          reserved: beforeBalance.reserved,
          openingStatus: beforeBalance.openingStatus,
        },
      },
    ).exec();
  }
});

test('a shipping rate that becomes unserved after quote is rejected atomically', async () => {
  const quote = await currentQuote();
  const beforeCounts = await recordCounts();
  const beforeCart = await Cart.findById(cartId).lean().exec();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean().exec();
  try {
    await ShippingRate.updateOne({ _id: rateId }, { $set: { isServed: false } }).exec();
    const response = await checkoutApiRequest(
      '/api/orders',
      'POST',
      placementRequest(quote.quoteFingerprint),
      customerSession,
    );
    assert.equal(response.status, 503);
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      'SHIPPING_CONFIGURATION_UNAVAILABLE',
    );
    await assertNoPlacementWrites(beforeCounts);
    assert.equal((await Cart.findById(cartId).lean().exec())?.version, beforeCart?.version);
    assert.equal(
      (await InventoryBalance.findOne({ variantId }).lean().exec())?.onHand,
      beforeBalance?.onHand,
    );
    assert.equal(
      (await InventoryBalance.findOne({ variantId }).lean().exec())?.reserved,
      beforeBalance?.reserved,
    );
  } finally {
    await ShippingRate.updateOne({ _id: rateId }, { $set: { isServed: true } }).exec();
  }
});

test('a missing shipping rate does not create any order, intent, attempt or reservation', async () => {
  const quote = await currentQuote();
  const beforeCounts = await recordCounts();
  const beforeCart = await Cart.findById(cartId).lean().exec();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean().exec();
  const rate = await ShippingRate.findById(rateId).lean().exec();
  assert.ok(rate);
  try {
    await ShippingRate.deleteOne({ _id: rateId }).exec();
    const response = await checkoutApiRequest(
      '/api/orders',
      'POST',
      placementRequest(quote.quoteFingerprint),
      customerSession,
    );
    assert.equal(response.status, 503);
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      'SHIPPING_CONFIGURATION_UNAVAILABLE',
    );
    await assertNoPlacementWrites(beforeCounts);
    assert.equal((await Cart.findById(cartId).lean().exec())?.version, beforeCart?.version);
    assert.equal(
      (await InventoryBalance.findOne({ variantId }).lean().exec())?.onHand,
      beforeBalance?.onHand,
    );
    assert.equal(
      (await InventoryBalance.findOne({ variantId }).lean().exec())?.reserved,
      beforeBalance?.reserved,
    );
  } finally {
    await ShippingRate.create(rate);
  }
});

test('a changed shipping price is not accepted with the earlier confirmed quote', async () => {
  const quote = await currentQuote();
  const beforeCounts = await recordCounts();
  const beforeCart = await Cart.findById(cartId).lean().exec();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean().exec();
  const rate = await ShippingRate.findById(rateId).lean().exec();
  assert.ok(rate);
  const originalBaseFee = BigInt(String(rate.baseFeeVnd));
  try {
    await ShippingRate.updateOne(
      { _id: rateId },
      { $set: { baseFeeVnd: originalBaseFee + 1n, revision: rate.revision + 1 } },
    ).exec();
    const response = await checkoutApiRequest(
      '/api/orders',
      'POST',
      placementRequest(quote.quoteFingerprint),
      customerSession,
    );
    assert.equal(response.status, 409);
    assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'QUOTE_STALE');
    await assertNoPlacementWrites(beforeCounts);
    assert.equal((await Cart.findById(cartId).lean().exec())?.version, beforeCart?.version);
    assert.equal(
      (await InventoryBalance.findOne({ variantId }).lean().exec())?.onHand,
      beforeBalance?.onHand,
    );
    assert.equal(
      (await InventoryBalance.findOne({ variantId }).lean().exec())?.reserved,
      beforeBalance?.reserved,
    );
  } finally {
    await ShippingRate.updateOne(
      { _id: rateId },
      { $set: { baseFeeVnd: originalBaseFee, revision: rate.revision } },
    ).exec();
  }
});

test('replaying an unavailable idempotency key stays unavailable and creates no partial financial or stock records', async () => {
  const quote = await currentQuote();
  const beforeCounts = await recordCounts();
  const beforeCart = await Cart.findById(cartId).lean().exec();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean().exec();
  const payload = {
    ...placementRequest(quote.quoteFingerprint, 'TEST_ONLY-PLACE-REPLAY-001'),
    method: 'VNPAY',
  };
  const first = await checkoutApiRequest('/api/orders', 'POST', payload, customerSession);
  const replay = await checkoutApiRequest('/api/orders', 'POST', payload, customerSession);
  assert.equal(first.status, 503);
  assert.equal(replay.status, 503);
  await assertNoPlacementWrites(beforeCounts);
  assert.equal((await Cart.findById(cartId).lean().exec())?.version, beforeCart?.version);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean().exec())?.onHand, beforeBalance?.onHand);
  assert.equal(
    (await InventoryBalance.findOne({ variantId }).lean().exec())?.reserved,
    beforeBalance?.reserved,
  );
});

test('client-supplied verification or amount fields cannot create a success-shaped placement', async () => {
  const quote = await currentQuote();
  const beforeCounts = await recordCounts();
  const response = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...placementRequest(quote.quoteFingerprint),
      amountDueVnd: '1',
      paymentStatus: 'PAID',
      verified: true,
    },
    customerSession,
  );
  assert.equal(response.status, 400);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'CHECKOUT_INVALID_INPUT');
  await assertNoPlacementWrites(beforeCounts);
});

test('legacy direct payment-state mutations remain unavailable while the planned customer placement path is independently covered', async () => {
  const directMarkPaid = await checkoutApiRequest(
    '/api/orders/test-order/mark-paid',
    'POST',
    { status: 'PAID' },
    customerSession,
  );
  const directPaymentPatch = await checkoutApiRequest(
    '/api/orders/test-order/payment',
    'PATCH',
    { paymentStatus: 'PAID' },
    customerSession,
  );
  assert.equal(directMarkPaid.status, 404);
  assert.equal(directPaymentPatch.status, 404);
});

test('payment-attempt retry stays unavailable without provider evidence and rejects method switching', async () => {
  const quote = await currentQuote();
  const intent = await createOrderWithPaymentIntent(
    customerId,
    quoteRequest(),
    quote.quoteFingerprint,
    'TEST_ONLY_RETRY_BOUNDARY_ORDER_KEY',
    'VNPAY',
  );
  const before = await recordCounts();
  const unavailable = await checkoutApiRequest(
    `/api/orders/${intent.order.id}/payment-attempts`,
    'POST',
    {
      idempotencyKey: 'TEST_ONLY_RETRY_BOUNDARY_KEY',
    },
    customerSession,
  );
  assert.equal(unavailable.status, 503);
  assert.equal(
    ((await unavailable.json()) as { error: { code: string } }).error.code,
    'PAYMENT_CAPABILITY_UNAVAILABLE',
  );
  await assertNoPlacementWrites(before);

  const methodSwitch = await checkoutApiRequest(
    `/api/orders/${intent.order.id}/payment-attempts`,
    'POST',
    {
      idempotencyKey: 'TEST_ONLY_RETRY_BOUNDARY_KEY_2',
      method: 'BANK_TRANSFER',
    },
    customerSession,
  );
  assert.equal(methodSwitch.status, 400);
  assert.equal(
    ((await methodSwitch.json()) as { error: { code: string } }).error.code,
    'CHECKOUT_INVALID_INPUT',
  );
  await assertNoPlacementWrites(before);
});
