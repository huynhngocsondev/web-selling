import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Cart from '../../src/models/Cart.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentAttempt from '../../src/models/PaymentAttempt.js';
import { createInternalOrder, setInternalOrderServiceTestHooks } from '../../src/orders/order-service.js';
import {
  addCheckoutCartLine,
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

after(stopCheckoutApiTest);
let adminSession: CheckoutTestSession;
let localityId = '';
let groupId = '';
before(async () => {
  await startCheckoutApiTest();
  const admin = await createCheckoutUser('ADMIN');
  adminSession = await loginCheckoutUser(admin.email);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
  localityId = shipping.localityId;
  groupId = shipping.shippingGroupId;
});

async function fixture() {
  const customer = await createCheckoutUser('CUSTOMER');
  const session = await loginCheckoutUser(customer.email);
  const variants = await Promise.all([createCheckoutVariant(), createCheckoutVariant()]);
  for (const variant of variants) {
    const response = await checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      { shippingGroupId: groupId },
      adminSession,
    );
    assert.equal(response.status, 200);
  }
  await addCheckoutCartLine(String(customer._id), variants[0]!.variantId);
  const cart = await addCheckoutCartLine(String(customer._id), variants[1]!.variantId);
  const input = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'Khách TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'Địa chỉ TEST_ONLY',
    localityId,
    wardCode: '00004',
  };
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', input, session);
  assert.equal(quoteResponse.status, 200);
  const quote = (await quoteResponse.json()) as { quoteFingerprint: string };
  return { customerId: String(customer._id), session, variants, cart, input, quote };
}

test('internal COD transaction creates an allocated unpaid order and replays without online attempts', async () => {
  const f = await fixture();
  const key = 'TEST-COD-INTERNAL-001';
  const order = await createInternalOrder(f.customerId, f.input, f.quote.quoteFingerprint, key, {
    paymentMethod: 'COD',
  });
  assert.equal(order.status, 'CONFIRMED');
  assert.equal(order.deadlinePolicyVersion, 'COD_V1');
  assert.equal(order.paymentDueAt, undefined);
  assert.equal(order.verificationEndsAt, undefined);
  const payment = await Payment.findOne({ orderId: order.id }).lean();
  assert.ok(payment);
  assert.equal(payment.status, 'UNPAID');
  assert.equal(payment.method, 'COD');
  assert.equal(payment.paymentDueAt, undefined);
  assert.equal(payment.verificationEndsAt, undefined);
  assert.equal(await PaymentAttempt.countDocuments({ orderId: order.id }), 0);
  assert.equal(
    await InventoryReservation.countDocuments({
      orderId: order.id,
      status: 'ALLOCATED',
      expiresAt: { $exists: false },
    }),
    2,
  );
  assert.equal(await InventoryMovement.countDocuments({ referenceId: order.id, kind: 'RESERVATION' }), 2);
  assert.equal((await Cart.findById(f.cart.cartId).lean())?.items.length, 0);
  const replay = await createInternalOrder(f.customerId, f.input, f.quote.quoteFingerprint, key, {
    paymentMethod: 'COD',
  });
  assert.equal(replay.id, order.id);
  assert.equal(replay.idempotent, true);
  await assert.rejects(
    createInternalOrder(f.customerId, f.input, f.quote.quoteFingerprint, key, { paymentMethod: 'VNPAY' }),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'IDEMPOTENCY_KEY_REUSED',
  );
});

test('internal COD later-line failure rolls back order, payment, reservations and cart', async () => {
  const f = await fixture();
  const counts = {
    orders: await Order.countDocuments(),
    payments: await Payment.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
  };
  const cart = await Cart.findById(f.cart.cartId).lean();
  const balances = await InventoryBalance.find({ variantId: { $in: f.variants.map((v) => v.variantId) } })
    .sort({ variantId: 1 })
    .lean();
  let reached = false;
  const restore = setInternalOrderServiceTestHooks({
    beforeReserveLine: ({ index }) => {
      if (index === 1) {
        reached = true;
        throw new Error('TEST_ONLY COD later-line failure');
      }
    },
  });
  try {
    await assert.rejects(
      createInternalOrder(f.customerId, f.input, f.quote.quoteFingerprint, 'TEST-COD-INTERNAL-ROLLBACK', {
        paymentMethod: 'COD',
      }),
      /TEST_ONLY COD later-line failure/,
    );
  } finally {
    restore();
  }
  assert.equal(reached, true);
  assert.equal(await Order.countDocuments(), counts.orders);
  assert.equal(await Payment.countDocuments(), counts.payments);
  assert.equal(await InventoryReservation.countDocuments(), counts.reservations);
  assert.equal(await InventoryMovement.countDocuments(), counts.movements);
  assert.deepEqual(await Cart.findById(f.cart.cartId).lean(), cart);
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: f.variants.map((v) => v.variantId) } })
      .sort({ variantId: 1 })
      .lean(),
    balances,
  );
});

test('internal concurrent COD replay creates only one order and reservation per line', async () => {
  const f = await fixture();
  const place = () =>
    createInternalOrder(f.customerId, f.input, f.quote.quoteFingerprint, 'TEST-COD-INTERNAL-RACE', {
      paymentMethod: 'COD',
    });
  const [first, second] = await Promise.all([place(), place()]);
  assert.equal(first.id, second.id);
  assert.equal(await Payment.countDocuments({ orderId: first.id }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: first.id, status: 'ALLOCATED' }), 2);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: first.id, kind: 'RESERVATION' }), 2);
});

test('COD capability is independent of unavailable VNPAY Sandbox', async () => {
  const customer = await createCheckoutUser('CUSTOMER');
  const session = await loginCheckoutUser(customer.email);
  const response = await checkoutApiRequest('/api/checkout/payment-capabilities', 'GET', undefined, session);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { methods: Array<{ method: string; available: boolean }> };
  assert.deepEqual(
    body.methods.map((item) => item.method),
    ['COD', 'VNPAY'],
  );
  assert.equal(body.methods.find((item) => item.method === 'COD')?.available, true);
  assert.equal(body.methods.find((item) => item.method === 'VNPAY')?.available, false);
});

test('COD placement commits order, payment, allocated holds and cart clear once; identical retry returns same order', async () => {
  const f = await fixture();
  const before = await InventoryBalance.find({
    variantId: { $in: f.variants.map((v) => v.variantId) },
  }).lean();
  const payload = {
    ...f.input,
    quoteFingerprint: f.quote.quoteFingerprint,
    method: 'COD',
    idempotencyKey: 'TEST-COD-PLACE-001',
  };
  const response = await checkoutApiRequest('/api/orders', 'POST', payload, f.session);
  assert.equal(response.status, 201, await response.clone().text());
  const body = (await response.json()) as {
    order: {
      id: string;
      status: string;
      deadlinePolicyVersion: string;
      paymentDueAt: null;
      verificationEndsAt: null;
    };
    payment: { method: string; status: string };
  };
  assert.equal(body.order.status, 'CONFIRMED');
  assert.equal(body.order.deadlinePolicyVersion, 'COD_V1');
  assert.equal(body.order.paymentDueAt, null);
  assert.equal(body.order.verificationEndsAt, null);
  assert.equal(body.payment.method, 'COD');
  assert.equal(body.payment.status, 'UNPAID');
  const payment = await Payment.findOne({ orderId: body.order.id }).lean();
  assert.ok(payment);
  assert.equal(payment.paymentDueAt, undefined);
  assert.equal(payment.verificationEndsAt, undefined);
  assert.equal(await PaymentAttempt.countDocuments({ orderId: body.order.id }), 0);
  assert.equal(
    await InventoryReservation.countDocuments({
      orderId: body.order.id,
      status: 'ALLOCATED',
      expiresAt: { $exists: false },
    }),
    2,
  );
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: body.order.id, kind: 'RESERVATION' }),
    2,
  );
  assert.equal((await Cart.findById(f.cart.cartId).lean())?.items.length, 0);
  for (const prior of before) {
    const current = await InventoryBalance.findOne({ variantId: prior.variantId }).exec();
    assert.ok(current);
    assert.equal(current.onHand.toString(), String(prior.onHand));
    assert.equal(current.reserved.toString(), (BigInt(String(prior.reserved)) + 2n).toString());
  }
  const replay = await checkoutApiRequest('/api/orders', 'POST', payload, f.session);
  assert.equal(replay.status, 200, await replay.clone().text());
  assert.equal(((await replay.json()) as { order: { id: string } }).order.id, body.order.id);
  const differentMethod = await checkoutApiRequest(
    '/api/orders',
    'POST',
    { ...payload, method: 'VNPAY' },
    f.session,
  );
  assert.equal(differentMethod.status, 409);
  assert.equal(
    ((await differentMethod.json()) as { error: { code: string } }).error.code,
    'IDEMPOTENCY_KEY_REUSED',
  );
  assert.equal(await Order.countDocuments({ _id: body.order.id }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: body.order.id }), 2);
});

test('COD placement rolls back all lines, payment and cart if a later reservation fails', async () => {
  const f = await fixture();
  const before = {
    orders: await Order.countDocuments(),
    payments: await Payment.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
    cart: await Cart.findById(f.cart.cartId).lean(),
    balances: await InventoryBalance.find({ variantId: { $in: f.variants.map((v) => v.variantId) } })
      .sort({ variantId: 1 })
      .lean(),
  };
  let reachedLaterLine = false;
  const restore = setInternalOrderServiceTestHooks({
    beforeReserveLine: ({ index }) => {
      if (index === 1) {
        reachedLaterLine = true;
        throw new Error('TEST_ONLY COD later-line failure');
      }
    },
  });
  try {
    const response = await checkoutApiRequest(
      '/api/orders',
      'POST',
      {
        ...f.input,
        quoteFingerprint: f.quote.quoteFingerprint,
        method: 'COD',
        idempotencyKey: 'TEST-COD-ROLLBACK-001',
      },
      f.session,
    );
    assert.notEqual(response.status, 201);
  } finally {
    restore();
  }
  assert.equal(
    reachedLaterLine,
    true,
    'The injected failure must be reached, not masked by earlier rejection.',
  );
  assert.equal(await Order.countDocuments(), before.orders);
  assert.equal(await Payment.countDocuments(), before.payments);
  assert.equal(await InventoryReservation.countDocuments(), before.reservations);
  assert.equal(await InventoryMovement.countDocuments(), before.movements);
  assert.deepEqual(await Cart.findById(f.cart.cartId).lean(), before.cart);
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: f.variants.map((v) => v.variantId) } })
      .sort({ variantId: 1 })
      .lean(),
    before.balances,
  );
});

test('COD rejects stale quote and insufficient stock without partial writes', async () => {
  const f = await fixture();
  const payload = {
    ...f.input,
    quoteFingerprint: f.quote.quoteFingerprint,
    method: 'COD',
    idempotencyKey: 'TEST-COD-STALE-001',
  };
  const before = {
    orders: await Order.countDocuments(),
    payments: await Payment.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
    cart: await Cart.findById(f.cart.cartId).lean(),
  };
  const stale = await checkoutApiRequest(
    '/api/orders',
    'POST',
    { ...payload, expectedCartVersion: f.cart.version + 1 },
    f.session,
  );
  assert.equal(stale.status, 409);
  assert.equal(((await stale.json()) as { error: { code: string } }).error.code, 'CART_CHANGED');
  await InventoryBalance.updateOne(
    { variantId: f.variants[1]!.variantId },
    { $set: { onHand: 2n, reserved: 2n } },
  );
  const balances = await InventoryBalance.find({ variantId: { $in: f.variants.map((v) => v.variantId) } })
    .sort({ variantId: 1 })
    .lean();
  const insufficient = await checkoutApiRequest('/api/orders', 'POST', payload, f.session);
  assert.equal(insufficient.status, 409);
  assert.equal(((await insufficient.json()) as { error: { code: string } }).error.code, 'INVENTORY_CHANGED');
  assert.equal(await Order.countDocuments(), before.orders);
  assert.equal(await Payment.countDocuments(), before.payments);
  assert.equal(await InventoryReservation.countDocuments(), before.reservations);
  assert.equal(await InventoryMovement.countDocuments(), before.movements);
  assert.deepEqual(await Cart.findById(f.cart.cartId).lean(), before.cart);
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: f.variants.map((v) => v.variantId) } })
      .sort({ variantId: 1 })
      .lean(),
    balances,
  );
});

test('concurrent COD placement with the same key reserves each line once', async () => {
  const f = await fixture();
  const payload = {
    ...f.input,
    quoteFingerprint: f.quote.quoteFingerprint,
    method: 'COD',
    idempotencyKey: 'TEST-COD-RACE-001',
  };
  const responses = await Promise.all([
    checkoutApiRequest('/api/orders', 'POST', payload, f.session),
    checkoutApiRequest('/api/orders', 'POST', payload, f.session),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
  const bodies = await Promise.all(
    responses.map(async (response) => (await response.json()) as { order: { id: string } }),
  );
  assert.equal(bodies[0]!.order.id, bodies[1]!.order.id);
  const orderId = bodies[0]!.order.id;
  assert.equal(await Order.countDocuments({ _id: orderId }), 1);
  assert.equal(await Payment.countDocuments({ orderId }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId, status: 'ALLOCATED' }), 2);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: orderId, kind: 'RESERVATION' }), 2);
});
