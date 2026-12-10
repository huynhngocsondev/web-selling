import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { config } from '../../src/config.js';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import { hashPassword } from '../../src/auth/password.js';
import { closeSessionStore, initializeSession } from '../../src/auth/session.js';
import { initializeCatalogReadiness } from '../../src/catalog/readiness.js';
import { initializeInventoryReadiness } from '../../src/inventory/readiness.js';
import { createApp } from '../../src/app.js';
import User, { type UserRole } from '../../src/models/User.js';
import { clearCatalogTestMongo, connectCatalogTestMongo } from './catalog-mongo.js';

const FIXTURE_PASSWORD = 'catalog-test-fixture-password';
let server: Server | undefined;
let baseUrl = '';

export interface CatalogTestSession {
  cookie: string;
  csrfToken: string;
}

export async function startCatalogApiTest(): Promise<void> {
  await connectCatalogTestMongo({ transactions: true });
  assert.equal(await initializeAuthIndexes(), true);
  assert.equal(await initializeSession(), true);
  const readiness = await initializeCatalogReadiness();
  assert.equal(readiness.indexesReady, true);
  assert.equal(readiness.transactionsSupported, true);
  const inventoryReadiness = await initializeInventoryReadiness();
  assert.equal(inventoryReadiness.indexesReady, true);
  assert.equal(inventoryReadiness.transactionsSupported, true);
  server = createServer(createApp(config.clientOrigin));
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject);
    server!.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function stopCatalogApiTest(): Promise<void> {
  if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
  await closeSessionStore();
  await clearCatalogTestMongo();
}

export async function createCatalogUser(role: UserRole, email: string) {
  return User.create({
    email,
    displayName: `Catalog ${role}`,
    passwordHash: await hashPassword(FIXTURE_PASSWORD),
    role,
    isActive: true,
    isInitialAdmin: false,
    authVersion: 0,
  });
}

export async function loginCatalogUser(email: string): Promise<CatalogTestSession> {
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
    body: JSON.stringify({ email, password: FIXTURE_PASSWORD }),
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { csrfToken: string };
  return { cookie: response.headers.get('set-cookie')!.split(';')[0], csrfToken: body.csrfToken };
}

export async function catalogApiRequest(
  path: string,
  method = 'GET',
  payload?: unknown,
  session?: CatalogTestSession,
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

export async function catalogImageUploadRequest(
  path: string,
  bytes: Uint8Array,
  mime: string,
  session?: CatalogTestSession,
  includeCsrf = true,
): Promise<Response> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mime }), 'test-upload');
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      Origin: config.clientOrigin,
      ...(session
        ? { Cookie: session.cookie, ...(includeCsrf ? { 'X-CSRF-Token': session.csrfToken } : {}) }
        : {}),
    },
    body: form,
  });
}
