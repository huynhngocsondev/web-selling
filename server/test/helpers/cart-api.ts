import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { config } from '../../src/config.js';
import { hashPassword } from '../../src/auth/password.js';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import { closeSessionStore, initializeSession } from '../../src/auth/session.js';
import { createCategory, createProduct, createVariant } from '../../src/catalog/catalog-service.js';
import { initializeCatalogReadiness } from '../../src/catalog/readiness.js';
import { initializeCartReadiness } from '../../src/cart/readiness.js';
import { initializeInventoryReadiness } from '../../src/inventory/readiness.js';
import Cart from '../../src/models/Cart.js';
import Category from '../../src/models/Category.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import Product from '../../src/models/Product.js';
import User, { type UserRole } from '../../src/models/User.js';
import Variant from '../../src/models/Variant.js';
import { clearCartTestMongo, connectCartTestMongo } from './cart-mongo.js';

const CART_TEST_PASSWORD = 'Cart-Test-Only-7391!';
let apiServer: Server | undefined;
let apiBaseUrl = '';

export class CartTestClock {
  private currentMilliseconds: number;
  private originalDateNow: (() => number) | undefined;

  constructor(initialTime: Date) {
    const milliseconds = initialTime.getTime();
    assert.ok(Number.isFinite(milliseconds), 'Cart test clock requires a valid date.');
    this.currentMilliseconds = milliseconds;
  }

  install(): void {
    assert.equal(this.originalDateNow, undefined, 'Cart test clock is already installed.');
    this.originalDateNow = Date.now;
    Date.now = () => this.currentMilliseconds;
  }

  advance(milliseconds: number): Date {
    assert.ok(
      Number.isSafeInteger(milliseconds) && milliseconds >= 0,
      'Cart test clock advances by a non-negative safe integer millisecond duration.',
    );
    this.currentMilliseconds += milliseconds;
    assert.ok(
      Number.isSafeInteger(this.currentMilliseconds),
      'Cart test clock must remain in the safe date range.',
    );
    return this.now();
  }

  now(): Date {
    return new Date(this.currentMilliseconds);
  }

  restore(): void {
    if (this.originalDateNow) Date.now = this.originalDateNow;
    this.originalDateNow = undefined;
  }
}

export interface CartTestIdentity {
  id: string;
  email: string;
  role: UserRole;
}

export interface CartTestVariant {
  categoryId: string;
  productId: string;
  productSlug: string;
  variantId: string;
  sku: string;
}

function setCookiePairs(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = headers.getSetCookie?.();
  if (cookies?.length) return cookies;
  const single = response.headers.get('set-cookie');
  return single ? [single] : [];
}

function cookieParts(setCookie: string): { name: string; value: string; expired: boolean } | undefined {
  const first = setCookie.split(';', 1)[0];
  const delimiter = first.indexOf('=');
  if (delimiter < 1) return undefined;
  const name = first.slice(0, delimiter).trim();
  const value = first.slice(delimiter + 1).trim();
  const expired =
    /(?:^|;)\s*max-age=0(?:;|$)/i.test(setCookie) || /(?:^|;)\s*expires=Thu, 01 Jan 1970/i.test(setCookie);
  return { name, value, expired };
}

export class CartTestClient {
  private readonly cookies = new Map<string, string>();
  csrfToken = '';
  identity: CartTestIdentity | undefined;

  private captureCookies(response: Response): void {
    for (const header of setCookiePairs(response)) {
      const parsed = cookieParts(header);
      if (!parsed) continue;
      if (parsed.expired || parsed.value === '') this.cookies.delete(parsed.name);
      else this.cookies.set(parsed.name, parsed.value);
    }
  }

  private cookieHeader(): string | undefined {
    if (!this.cookies.size) return undefined;
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  getCookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  setCookie(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  async request(
    path: string,
    method = 'GET',
    payload?: unknown,
    includeCsrf = true,
    origin = config.clientOrigin,
  ): Promise<Response> {
    const mutating = method !== 'GET' && method !== 'HEAD';
    if (mutating && includeCsrf && !this.csrfToken) await this.refreshCsrf();
    const response = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers: {
        Origin: origin,
        ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(this.cookieHeader() ? { Cookie: this.cookieHeader()! } : {}),
        ...(mutating && includeCsrf ? { 'X-CSRF-Token': this.csrfToken } : {}),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    this.captureCookies(response);
    return response;
  }

  preflight(path: string, requestedMethod: string, origin = config.clientOrigin): Promise<Response> {
    return fetch(`${apiBaseUrl}${path}`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': requestedMethod },
    });
  }

  async refreshCsrf(): Promise<void> {
    const response = await this.request('/api/auth/csrf');
    assert.equal(
      response.status,
      200,
      'Guarded cart API should issue an anonymous/authenticated CSRF token.',
    );
    const body = (await response.json()) as { csrfToken?: unknown };
    assert.equal(typeof body.csrfToken, 'string');
    this.csrfToken = body.csrfToken as string;
  }

  async getCart(): Promise<Response> {
    return this.request('/api/cart');
  }

  async login(
    email: string,
    password = CART_TEST_PASSWORD,
  ): Promise<{ response: Response; body: { user?: unknown; csrfToken?: unknown } }> {
    if (!this.csrfToken) await this.refreshCsrf();
    const response = await this.request('/api/auth/login', 'POST', { email, password });
    const body = (await response.json()) as { user?: unknown; csrfToken?: unknown };
    if (typeof body.csrfToken === 'string') this.csrfToken = body.csrfToken;
    if (
      typeof body.user === 'object' &&
      body.user !== null &&
      typeof (body.user as { id?: unknown }).id === 'string' &&
      ((body.user as { role?: unknown }).role === 'CUSTOMER' ||
        (body.user as { role?: unknown }).role === 'STAFF' ||
        (body.user as { role?: unknown }).role === 'ADMIN')
    ) {
      this.identity = {
        id: (body.user as { id: string }).id,
        email,
        role: (body.user as { role: UserRole }).role,
      };
    }
    return { response, body };
  }

  async logout(): Promise<Response> {
    if (!this.csrfToken) await this.refreshCsrf();
    const response = await this.request('/api/auth/logout', 'POST', {});
    if (response.ok) {
      this.identity = undefined;
      this.csrfToken = '';
    }
    return response;
  }
}

export async function startCartApiTest(): Promise<void> {
  await connectCartTestMongo();
  const database = mongoose.connection.db;
  assert.ok(database, 'Guarded cart test database must be connected.');
  for (const collection of await database.listCollections().toArray()) {
    assert.equal(
      await database.collection(collection.name).countDocuments(),
      0,
      'Refusing to seed a non-empty cart _test database.',
    );
  }

  assert.equal(
    await initializeAuthIndexes(),
    true,
    'Auth indexes must initialize before cart integration tests.',
  );
  assert.equal(
    await initializeSession(),
    true,
    'Session store must initialize before cart integration tests.',
  );
  const catalog = await initializeCatalogReadiness();
  assert.equal(catalog.indexesReady, true, 'Catalog indexes must initialize before cart fixtures.');
  assert.equal(catalog.transactionsSupported, true, 'Cart tests require a transaction-capable replica set.');
  const inventory = await initializeInventoryReadiness();
  assert.equal(inventory.indexesReady, true, 'Inventory indexes must initialize before cart fixtures.');
  assert.equal(
    inventory.transactionsSupported,
    true,
    'Cart tests require a transaction-capable inventory fixture.',
  );
  const cart = await initializeCartReadiness();
  assert.equal(cart.indexesReady, true, 'Cart indexes must initialize before cart API tests.');
  assert.equal(cart.transactionsSupported, true, 'Cart merge tests require transaction support.');
  assert.equal(await Cart.countDocuments({}).exec(), 0, 'Cart readiness must not create cart fixtures.');
  assert.equal(
    await InventoryBalance.countDocuments({}).exec(),
    0,
    'Cart readiness must not seed inventory balances.',
  );
  assert.equal(
    await InventoryMovement.countDocuments({}).exec(),
    0,
    'Cart readiness must not write inventory movements.',
  );

  apiServer = createServer((await import('../../src/app.js')).createApp(config.clientOrigin));
  await new Promise<void>((resolve, reject) => {
    apiServer!.once('error', reject);
    apiServer!.listen(0, '127.0.0.1', resolve);
  });
  apiBaseUrl = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;
}

export async function stopCartApiTest(): Promise<void> {
  if (apiServer?.listening) await new Promise<void>((resolve) => apiServer!.close(() => resolve()));
  apiServer = undefined;
  apiBaseUrl = '';
  await closeSessionStore();
  await clearCartTestMongo();
}

export async function createCartUser(role: UserRole): Promise<CartTestIdentity> {
  const email = `cart-${role.toLowerCase()}-${randomBytes(8).toString('hex')}@example.test`;
  const user = await User.create({
    email,
    displayName: `Khách kiểm thử giỏ ${role}`,
    passwordHash: await hashPassword(CART_TEST_PASSWORD),
    role,
    isActive: true,
    isInitialAdmin: false,
    authVersion: 0,
  });
  return { id: String(user._id), email, role };
}

export async function createCartVariant(
  input: { priceVnd?: string; isActive?: boolean } = {},
): Promise<CartTestVariant> {
  const suffix = randomBytes(6).toString('hex');
  const sku = `CART-${suffix.toUpperCase()}`;
  const productSlug = `cart-test-${suffix}`;
  const category = await createCategory({ name: `Danh mục test giỏ ${suffix}` });
  const product = await createProduct({
    name: `Sản phẩm test giỏ ${suffix}`,
    productCode: `CART-PRODUCT-${suffix.toUpperCase()}`,
    slug: productSlug,
    categoryId: category.id,
  });
  const variant = await createVariant(product.id, {
    sku,
    priceVnd: input.priceVnd ?? '12500000',
    isActive: input.isActive ?? true,
    attributes: { material: 'Gỗ sồi', size: '2 chỗ' },
  });
  await setCartInventory(variant.id, { onHand: 100n, reserved: 0n });
  return {
    categoryId: category.id,
    productId: product.id,
    productSlug,
    variantId: variant.id,
    sku,
  };
}

export async function setCartInventory(
  variantId: string,
  values: { onHand: bigint; reserved?: bigint; openingStatus?: 'OPENING_PENDING' | 'OPENING_RECORDED' },
): Promise<void> {
  await InventoryBalance.updateOne(
    { variantId: new mongoose.Types.ObjectId(variantId) },
    {
      $set: {
        onHand: values.onHand,
        reserved: values.reserved ?? 0n,
        openingStatus: values.openingStatus ?? 'OPENING_RECORDED',
      },
    },
  ).exec();
}

export async function readCartInventorySnapshot(variantIds: string[]) {
  const objectIds = variantIds.map((id) => new mongoose.Types.ObjectId(id));
  const [balances, movements] = await Promise.all([
    InventoryBalance.find({ variantId: { $in: objectIds } })
      .sort({ variantId: 1 })
      .lean()
      .exec(),
    InventoryMovement.find({ variantId: { $in: objectIds } })
      .sort({ variantId: 1, createdAt: 1 })
      .lean()
      .exec(),
  ]);
  return { balances, movements };
}

export async function assertCartTestDatabaseEmpty(): Promise<void> {
  const database = mongoose.connection.db;
  assert.ok(database, 'Guarded cart test database must be connected.');
  for (const collection of await database.listCollections().toArray()) {
    assert.equal(
      await database.collection(collection.name).countDocuments(),
      0,
      'Refusing to seed a non-empty cart _test database.',
    );
  }
}

export async function countCartDocuments(): Promise<number> {
  return Cart.countDocuments({}).exec();
}

export async function countCatalogDocuments(): Promise<{
  categories: number;
  products: number;
  variants: number;
}> {
  const [categories, products, variants] = await Promise.all([
    Category.countDocuments({}).exec(),
    Product.countDocuments({}).exec(),
    Variant.countDocuments({}).exec(),
  ]);
  return { categories, products, variants };
}
