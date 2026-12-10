import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { config } from '../../src/config.js';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import { hashPassword } from '../../src/auth/password.js';
import { closeSessionStore, initializeSession } from '../../src/auth/session.js';
import { initializeCatalogReadiness } from '../../src/catalog/readiness.js';
import { createCategory, createProduct, createVariant } from '../../src/catalog/catalog-service.js';
import { initializeInventoryReadiness } from '../../src/inventory/readiness.js';
import InventoryAdjustment from '../../src/models/InventoryAdjustment.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import { clearInventoryTestMongo, connectInventoryTestMongo } from './inventory-mongo.js';
import User, { type UserRole } from '../../src/models/User.js';

const fixturePassword = 'Inventory-Test-Only-7391!';
let server: Server | undefined;
let baseUrl = '';

export interface InventoryTestSession {
  cookie: string;
  csrfToken: string;
}

export async function startInventoryApiTest(): Promise<void> {
  await connectInventoryTestMongo();
  const database = mongoose.connection.db;
  assert.ok(database, 'Guarded inventory test database must be connected.');
  for (const collection of await database.listCollections().toArray()) {
    assert.equal(
      await database.collection(collection.name).countDocuments(),
      0,
      'Refusing to seed a non-empty inventory _test database.',
    );
  }

  assert.equal(
    await initializeAuthIndexes(),
    true,
    'Auth indexes must initialize before inventory API tests.',
  );
  assert.equal(await initializeSession(), true, 'Session store must initialize before inventory API tests.');
  const catalog = await initializeCatalogReadiness();
  assert.equal(catalog.indexesReady, true);
  assert.equal(catalog.transactionsSupported, true);
  const inventory = await initializeInventoryReadiness();
  assert.equal(inventory.indexesReady, true);
  assert.equal(inventory.transactionsSupported, true);

  server = createServer((await import('../../src/app.js')).createApp(config.clientOrigin));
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

export async function stopInventoryApiTest(): Promise<void> {
  if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
  await closeSessionStore();
  await clearInventoryTestMongo();
}

export async function createInventoryUser(role: UserRole) {
  const suffix = randomBytes(8).toString('hex');
  return User.create({
    email: `inventory-${role.toLowerCase()}-${suffix}@example.test`,
    displayName: `Nhân viên kho ${role}`,
    passwordHash: await hashPassword(fixturePassword),
    role,
    isActive: true,
    isInitialAdmin: false,
    authVersion: 0,
  });
}

export async function createInventoryVariant(input: {
  sku: string;
  priceVnd?: string;
  productCode?: string;
}) {
  const category = await createCategory({ name: `Danh mục ${input.sku}` });
  const product = await createProduct({
    name: `Sản phẩm ${input.sku}`,
    productCode: input.productCode ?? `PRODUCT-${input.sku}`,
    slug: `product-${input.sku.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    categoryId: category.id,
  });
  return createVariant(product.id, {
    sku: input.sku,
    priceVnd: input.priceVnd ?? '1000000',
    attributes: { material: 'Gỗ', color: 'Tự nhiên' },
  });
}

export async function loginInventoryUser(email: string): Promise<InventoryTestSession> {
  const csrfResponse = await fetch(`${baseUrl}/api/auth/csrf`, {
    headers: { Origin: config.clientOrigin },
  });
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

export async function inventoryApiRequest(
  path: string,
  method = 'GET',
  payload?: unknown,
  session?: InventoryTestSession,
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

export interface CoordinatedRaceGate {
  waitUntilPaused(): Promise<void>;
  resume(): void;
  restore(): void;
}

function createRaceGate(): { pause(): Promise<void>; gate: Omit<CoordinatedRaceGate, 'restore'> } {
  let notifyPaused!: () => void;
  let resume!: () => void;
  let paused = false;
  const pausedPromise = new Promise<void>((resolve) => {
    notifyPaused = resolve;
  });
  const resumedPromise = new Promise<void>((resolve) => {
    resume = resolve;
  });

  return {
    async pause() {
      if (!paused) {
        paused = true;
        notifyPaused();
      }
      await resumedPromise;
    },
    gate: {
      waitUntilPaused: () =>
        Promise.race([
          pausedPromise,
          new Promise<never>((_resolve, reject) => {
            const timeout = setTimeout(
              () => reject(new Error('Timed out waiting for a coordinated inventory race gate.')),
              10_000,
            );
            timeout.unref();
          }),
        ]),
      resume: () => resume(),
    },
  };
}

function hasVariant(value: unknown, variantId: string): boolean {
  const values = Array.isArray(value) ? value : [value];
  return values.some(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      'variantId' in item &&
      String(item.variantId) === variantId,
  );
}

export function pauseNextInventoryMovement(variantId: string): CoordinatedRaceGate {
  const { pause, gate } = createRaceGate();
  const model = InventoryMovement as unknown as { create: (...args: any[]) => any };
  const original = model.create;
  let claimed = false;
  model.create = async function (...args: any[]) {
    if (!claimed && hasVariant(args[0], variantId)) {
      claimed = true;
      await pause();
    }
    return original.apply(this, args);
  };
  return {
    ...gate,
    restore: () => {
      model.create = original;
    },
  };
}

export function pauseNextVoucherCancellationSave(
  modelName: 'receipt' | 'opening' | 'issue' | 'adjustment',
  voucherId: string,
): CoordinatedRaceGate {
  const { pause, gate } = createRaceGate();
  const model =
    modelName === 'receipt' || modelName === 'opening'
      ? InventoryReceipt
      : modelName === 'issue'
        ? InventoryIssue
        : InventoryAdjustment;
  const prototype = (model as unknown as { prototype: { save: (...args: any[]) => any } }).prototype;
  const original = prototype.save;
  let claimed = false;
  prototype.save = async function (this: { _id?: unknown; status?: unknown }, ...args: any[]) {
    if (!claimed && String(this._id) === voucherId && this.status === 'CANCELLED') {
      claimed = true;
      await pause();
    }
    return original.apply(this, args);
  };
  return {
    ...gate,
    restore: () => {
      prototype.save = original;
    },
  };
}
