import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { config } from '../../src/config.js';
import { hashPassword } from '../../src/auth/password.js';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import { closeSessionStore, initializeSession } from '../../src/auth/session.js';
import { getCatalogReadiness, initializeCatalogReadiness } from '../../src/catalog/readiness.js';
import { createCategory, createProduct, createVariant } from '../../src/catalog/catalog-service.js';
import { initializeInventoryReadiness } from '../../src/inventory/readiness.js';
import { initializeCartReadiness } from '../../src/cart/readiness.js';
import { initializeOrderReadiness } from '../../src/orders/readiness.js';
import { initializeShippingReadiness } from '../../src/shipping/readiness.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import User, { type UserRole } from '../../src/models/User.js';
import { createApp } from '../../src/app.js';
import { clearCheckoutTestMongo, connectCheckoutTestMongo } from './checkout-mongo.js';

const fixturePassword = 'Checkout-Test-Only-7391!';
let server: Server | undefined;
let baseUrl = '';

export interface CheckoutTestSession {
  cookie: string;
  csrfToken: string;
}

export function getCheckoutApiTestBaseUrl(): string {
  assert.ok(baseUrl, 'Checkout test API must be started before reading its base URL.');
  return baseUrl;
}

export async function startCheckoutApiTest(): Promise<void> {
  await connectCheckoutTestMongo();
  const database = mongoose.connection.db;
  assert.ok(database, 'Checkout API test must use the guarded checkout database.');
  for (const collection of await database.listCollections().toArray()) {
    assert.equal(
      await database.collection(collection.name).countDocuments(),
      0,
      'Refusing to seed a non-empty checkout _test database.',
    );
  }

  assert.equal(
    await initializeAuthIndexes(),
    true,
    'Auth indexes must initialize before checkout API tests.',
  );
  assert.equal(await initializeSession(), true, 'Session store must initialize before checkout API tests.');
  const catalog = await initializeCatalogReadiness();
  assert.equal(catalog.indexesReady, true);
  assert.equal(catalog.transactionsSupported, true);
  const inventory = await initializeInventoryReadiness();
  assert.equal(inventory.indexesReady, true);
  assert.equal(inventory.transactionsSupported, true);
  const cart = await initializeCartReadiness();
  assert.equal(cart.indexesReady, true);
  assert.equal(cart.transactionsSupported, true);
  const orders = await initializeOrderReadiness();
  assert.equal(orders.indexesReady, true);
  assert.equal(orders.transactionsSupported, true);
  const shipping = await initializeShippingReadiness();
  assert.equal(shipping.indexesReady, true);
  assert.equal(
    shipping.localityCatalogAvailable,
    false,
    'Production code must not fabricate an active locality catalogue.',
  );

  server = createServer(createApp(config.clientOrigin));
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject);
    server!.listen(
      process.env.FEATURE_012_BROWSER_TEST_PORT ? Number(process.env.FEATURE_012_BROWSER_TEST_PORT) : 0,
      '127.0.0.1',
      resolve,
    );
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function stopCheckoutApiTest(): Promise<void> {
  if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
  baseUrl = '';
  await closeSessionStore();
  await clearCheckoutTestMongo();
}

export async function createCheckoutUser(role: UserRole) {
  const suffix = randomBytes(8).toString('hex');
  return User.create({
    email: `checkout-${role.toLowerCase()}-${suffix}@example.test`,
    displayName: `Checkout fixture ${role}`,
    passwordHash: await hashPassword(fixturePassword),
    role,
    isActive: true,
    isInitialAdmin: false,
    authVersion: 0,
  });
}

export async function createCheckoutVariant() {
  assert.equal(
    getCatalogReadiness().indexesReady,
    true,
    'Catalog readiness must remain available while preparing guarded fixtures.',
  );
  const suffix = randomBytes(6).toString('hex');
  const category = await createCategory({ name: `Checkout test category ${suffix}` });
  const product = await createProduct({
    name: `Checkout test product ${suffix}`,
    productCode: `CHECKOUT-${suffix.toUpperCase()}`,
    slug: `checkout-test-${suffix}`,
    categoryId: category.id,
  });
  const variant = await createVariant(product.id, {
    sku: `CHECKOUT-${suffix.toUpperCase()}`,
    priceVnd: '12500000',
    attributes: { material: 'TEST_ONLY' },
  });
  await InventoryBalance.updateOne(
    { variantId: new mongoose.Types.ObjectId(variant.id) },
    { $set: { onHand: 10n, reserved: 2n, openingStatus: 'OPENING_RECORDED' } },
    { upsert: true },
  ).exec();
  return { variantId: variant.id, sku: variant.sku, productName: product.name };
}

export async function addCheckoutCartLine(
  userId: string,
  variantId: string,
): Promise<{ cartId: string; version: number }> {
  const Cart = (await import('../../src/models/Cart.js')).default;
  let cart = await Cart.findOne({
    ownerType: 'CUSTOMER',
    userId: new mongoose.Types.ObjectId(userId),
    state: 'ACTIVE',
  }).exec();
  if (!cart)
    cart = await Cart.create({ ownerType: 'CUSTOMER', userId, state: 'ACTIVE', items: [], version: 0 });
  cart.items.push({
    variantId: new mongoose.Types.ObjectId(variantId),
    quantity: 2n,
    skuSnapshot: 'TEST_ONLY-SKU',
    productNameSnapshot: 'TEST_ONLY cart line',
    productSlugSnapshot: 'test-only-cart-line',
    variantAttributesSnapshot: new Map(),
    priceAtAddVnd: 1n,
    addedAt: new Date(),
    updatedAt: new Date(),
  });
  cart.version += 1;
  await cart.save();
  return { cartId: String(cart._id), version: cart.version };
}

export async function loginCheckoutUser(email: string): Promise<CheckoutTestSession> {
  const csrfResponse = await fetch(`${baseUrl}/api/auth/csrf`, { headers: { Origin: config.clientOrigin } });
  assert.equal(csrfResponse.status, 200);
  const csrfBody = (await csrfResponse.json()) as { csrfToken: string };
  const anonymousCookie = csrfResponse.headers.get('set-cookie')!.split(';')[0];
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      Origin: config.clientOrigin,
      'Content-Type': 'application/json',
      Cookie: anonymousCookie,
      'X-CSRF-Token': csrfBody.csrfToken,
    },
    body: JSON.stringify({ email, password: fixturePassword }),
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { csrfToken: string };
  return { cookie: response.headers.get('set-cookie')!.split(';')[0], csrfToken: body.csrfToken };
}

export function checkoutApiRequest(
  path: string,
  method = 'GET',
  payload?: unknown,
  session?: CheckoutTestSession,
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Origin: config.clientOrigin,
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(session ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrfToken } : {}),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}
