import assert from 'node:assert/strict';
import mongoose, { Types } from 'mongoose';
import { connectCheckoutTestMongo } from '../helpers/checkout-mongo.js';
import Cart from '../../src/models/Cart.js';
import User from '../../src/models/User.js';
import Order from '../../src/models/Order.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';

const database = 'webselling_auth_checkout_browser_feature012_test';
const [adminEmail, customerEmail, variantValue, localityValue] = process.argv.slice(2);
if (
  process.env.NODE_ENV !== 'test' ||
  process.env.AUTH_TEST_DATABASE !== database ||
  process.env.MONGODB_TEST_URI !== `mongodb://127.0.0.1:27017/${database}?replicaSet=rs0` ||
  process.env.FEATURE_012_BROWSER_TEST_PORT !== '3101' ||
  process.env.CLIENT_ORIGIN !== 'http://localhost:5174' ||
  !/^checkout-admin-[a-f\d]{16}@example\.test$/.test(adminEmail ?? '') ||
  !/^checkout-customer-[a-f\d]{16}@example\.test$/.test(customerEmail ?? '') ||
  !/^[a-f\d]{24}$/.test(variantValue ?? '') ||
  !/^[a-f\d]{24}$/.test(localityValue ?? '')
) {
  throw new Error('Requires exact disposable browser checkout markers and _test URI.');
}
await connectCheckoutTestMongo();
try {
  const admin = await User.findOne({ email: adminEmail, role: 'ADMIN', isActive: true });
  const customer = await User.findOne({ email: customerEmail, role: 'CUSTOMER', isActive: true });
  assert.ok(admin && customer);
  const variantId = new Types.ObjectId(variantValue);
  const balance = await InventoryBalance.findOne({ variantId });
  assert.equal(balance?.onHand, 10n);
  assert.equal(await Order.countDocuments(), 0, 'Only seed a fresh browser fixture.');
  assert.equal(await Cart.countDocuments({ userId: customer._id }), 0);
  await InventoryCostBalance.create({
    variantId,
    onHandQuantitySnapshot: balance.onHand,
    onHandCostVnd: 1_000_000n,
    costState: 'KNOWN',
    version: 1,
  });
  const cart = await Cart.create({
    ownerType: 'CUSTOMER',
    userId: customer._id,
    state: 'ACTIVE',
    version: 1,
    items: [
      {
        variantId,
        quantity: 2n,
        skuSnapshot: 'TEST_ONLY-SKU',
        productNameSnapshot: 'TEST_ONLY furniture',
        productSlugSnapshot: 'test-only-furniture',
        variantAttributesSnapshot: new Map(),
        priceAtAddVnd: 1n,
        addedAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  });
  const base = 'http://127.0.0.1:3101';
  const origin = 'http://localhost:5174';
  async function login(email: string) {
    const csrf = await fetch(`${base}/api/auth/csrf`, { headers: { Origin: origin } });
    assert.equal(csrf.status, 200);
    const cookie = csrf.headers.get('set-cookie')!.split(';')[0]!;
    const token = ((await csrf.json()) as { csrfToken: string }).csrfToken;
    const response = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: cookie, 'X-CSRF-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Checkout-Test-Only-7391!' }),
    });
    if (response.status !== 200)
      throw new Error(`Fixture login failed: ${response.status}: ${await response.text()}`);
    return {
      cookie: response.headers.get('set-cookie')!.split(';')[0]!,
      token: ((await response.json()) as { csrfToken: string }).csrfToken,
    };
  }
  async function post(
    path: string,
    session: Awaited<ReturnType<typeof login>>,
    payload: unknown,
    method = 'POST',
  ) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        Origin: origin,
        Cookie: session.cookie,
        'X-CSRF-Token': session.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`${path} returned ${response.status}: ${await response.text()}`);
    return response.json() as Promise<Record<string, unknown>>;
  }
  const buyer = await login(customerEmail!);
  const operator = await login(adminEmail!);
  const address = {
    expectedCartId: String(cart._id),
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: localityValue,
    wardCode: '00004',
  };
  const quote = await post('/api/checkout/quote', buyer, address);
  const placed = await post('/api/orders', buyer, {
    ...address,
    quoteFingerprint: quote.quoteFingerprint,
    method: 'COD',
    idempotencyKey: 'TEST_ONLY_BROWSER_012_DECISION_ORDER',
  });
  const orderId = String((placed.order as { id: string }).id);
  for (const [version, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
    [2, 'COMPLETED'],
  ] as const) {
    await post(
      `/api/admin/orders/${orderId}/status`,
      operator,
      { expectedVersion: version, toStatus },
      'PATCH',
    );
  }
  const order = await Order.findById(orderId);
  assert.equal(order?.status, 'COMPLETED');
  console.log(
    `FEATURE012_BROWSER_ORDER_READY id=${orderId} item=${order!.items[0]!._id} code=${order!.orderCode}`,
  );
} finally {
  await mongoose.disconnect();
}
