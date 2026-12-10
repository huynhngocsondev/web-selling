import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config.js';
import { hashPassword } from '../../src/auth/password.js';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import { closeSessionStore, initializeSession } from '../../src/auth/session.js';
import User, { type UserRole } from '../../src/models/User.js';
import { listManagedAccounts } from '../../src/auth/admin-account-service.js';
import { clearTestMongo, connectTestMongo } from '../helpers/mongo.js';

const FIXTURE_PASSWORD = 'admin-account-fixture-password';
let server: Server;
let baseUrl: string;

test.before(async () => {
  await connectTestMongo();
  assert.equal(await initializeAuthIndexes(), true);
  assert.equal(await initializeSession(), true);
  server = createServer(createApp(config.clientOrigin));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.after(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeSessionStore();
  await clearTestMongo();
});

async function createFixture(role: UserRole, email: string, initialAdmin = false) {
  return User.create({
    email,
    displayName: `${role} Fixture`,
    passwordHash: await hashPassword(FIXTURE_PASSWORD),
    role,
    isActive: true,
    isInitialAdmin: initialAdmin,
    authVersion: 0,
  });
}

async function login(role: UserRole, email: string): Promise<{ cookie: string; csrfToken: string }> {
  const csrfResponse = await fetch(`${baseUrl}/api/auth/csrf`, {
    headers: { Origin: config.clientOrigin },
  });
  assert.equal(csrfResponse.status, 200);
  const csrfBody = (await csrfResponse.json()) as { csrfToken: string };
  const anonymousCookie = csrfResponse.headers.get('set-cookie')!.split(';')[0];
  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      Origin: config.clientOrigin,
      'Content-Type': 'application/json',
      Cookie: anonymousCookie,
      'X-CSRF-Token': csrfBody.csrfToken,
    },
    body: JSON.stringify({ email, password: FIXTURE_PASSWORD }),
  });
  assert.equal(loginResponse.status, 200, `fixture ${role} login failed`);
  const body = (await loginResponse.json()) as { csrfToken: string };
  return {
    cookie: loginResponse.headers.get('set-cookie')!.split(';')[0],
    csrfToken: body.csrfToken,
  };
}

async function request(
  path: string,
  method: string,
  body?: unknown,
  session?: { cookie: string; csrfToken: string },
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Origin: config.clientOrigin,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(session
        ? {
            Cookie: session.cookie,
            'X-CSRF-Token': session.csrfToken,
          }
        : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('ADMIN alone provisions STAFF and manages CUSTOMER/STAFF active status safely', async () => {
  const customer = await createFixture('CUSTOMER', 'fixture-customer@example.test');
  const staff = await createFixture('STAFF', 'fixture-staff@example.test');
  const admin = await createFixture('ADMIN', 'fixture-admin@example.test', true);

  const anonymousStaff = await request('/api/auth/admin/staff', 'POST', {
    email: 'anonymous-staff@example.test',
    displayName: 'Anonymous',
    password: FIXTURE_PASSWORD,
  });
  assert.equal(anonymousStaff.status, 401);
  assert.equal((await request('/api/auth/admin/accounts', 'GET')).status, 401);

  const customerSession = await login('CUSTOMER', customer.email);
  const staffSession = await login('STAFF', staff.email);
  for (const session of [customerSession, staffSession]) {
    assert.equal(
      (
        await request(
          '/api/auth/admin/staff',
          'POST',
          {
            email: `blocked-${Math.random()}@example.test`,
            displayName: 'Blocked',
            password: FIXTURE_PASSWORD,
          },
          session,
        )
      ).status,
      403,
    );
    assert.equal((await request('/api/auth/admin/accounts', 'GET', undefined, session)).status, 403);
    assert.equal(
      (await request(`/api/auth/admin/accounts/${customer.id}/status`, 'PATCH', { isActive: false }, session))
        .status,
      403,
    );
  }

  const adminSession = await login('ADMIN', admin.email);
  const createdResponse = await request(
    '/api/auth/admin/staff',
    'POST',
    {
      email: 'new-staff@example.test',
      displayName: 'New Staff',
      password: 'initial-staff-password-123',
      role: 'ADMIN',
    },
    adminSession,
  );
  assert.equal(createdResponse.status, 201);
  const createdBody = (await createdResponse.json()) as { user: Record<string, unknown> };
  assert.equal(createdBody.user.role, 'STAFF');
  assert.equal(createdBody.user.email, 'new-staff@example.test');
  assert.equal('password' in createdBody.user, false);
  assert.equal('passwordHash' in createdBody.user, false);
  assert.equal('authVersion' in createdBody.user, false);
  assert.equal('isInitialAdmin' in createdBody.user, false);

  const duplicate = await request(
    '/api/auth/admin/staff',
    'POST',
    {
      email: ' NEW-STAFF@example.test ',
      displayName: 'Duplicate Staff',
      password: FIXTURE_PASSWORD,
    },
    adminSession,
  );
  assert.equal(duplicate.status, 409);

  const allAccounts = await request('/api/auth/admin/accounts', 'GET', undefined, adminSession);
  assert.equal(allAccounts.status, 200);
  const listBody = (await allAccounts.json()) as { accounts: Array<Record<string, unknown>> };
  assert.ok(listBody.accounts.length >= 3);
  assert.equal(
    listBody.accounts.some((account) => account.role === 'ADMIN'),
    false,
  );
  for (const account of listBody.accounts) {
    assert.equal('passwordHash' in account, false);
    assert.equal('authVersion' in account, false);
    assert.equal('isInitialAdmin' in account, false);
  }

  const staffOnly = await request(
    '/api/auth/admin/accounts?role=STAFF&isActive=true',
    'GET',
    undefined,
    adminSession,
  );
  const staffList = (await staffOnly.json()) as { accounts: Array<{ role: string }> };
  assert.equal(staffList.accounts.length, 2);
  assert.ok(staffList.accounts.every((account) => account.role === 'STAFF'));

  const directSearched = await listManagedAccounts({
    q: 'new stáff',
    role: 'STAFF',
    isActive: 'true',
    page: '99',
    limit: '1',
  });
  assert.equal(directSearched.totalItems, 1);
  assert.equal(directSearched.accounts[0]?.displayName, 'New Staff');
  const searchedPage = await request(
    '/api/auth/admin/accounts?q=new+st%C3%A1ff&role=STAFF&isActive=true&page=99&limit=1',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(searchedPage.status, 200, await searchedPage.clone().text());
  const searchedBody = (await searchedPage.json()) as {
    accounts: Array<{ displayName: string; role: string }>;
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
  assert.equal(searchedBody.totalItems, 1);
  assert.equal(searchedBody.totalPages, 1);
  assert.equal(searchedBody.page, 1, 'A stale page clamps to the last valid page.');
  assert.equal(searchedBody.limit, 1);
  assert.equal(searchedBody.accounts[0]?.displayName, 'New Staff');
  assert.equal(
    (await request('/api/auth/admin/accounts?limit=101', 'GET', undefined, adminSession)).status,
    400,
  );

  const beforeStatus = await User.findById(customer._id).select('+authVersion');
  assert.ok(beforeStatus);
  const changed = await request(
    `/api/auth/admin/accounts/${customer.id}/status`,
    'PATCH',
    { isActive: false },
    adminSession,
  );
  assert.equal(changed.status, 200);
  const changedBody = (await changed.json()) as { account: { isActive: boolean } };
  assert.equal(changedBody.account.isActive, false);
  const afterStatus = await User.findById(customer._id).select('+authVersion');
  assert.ok(afterStatus);
  assert.equal(afterStatus.authVersion, beforeStatus.authVersion + 1);

  assert.equal(
    (
      await request(
        `/api/auth/admin/accounts/${customer.id}/status`,
        'PATCH',
        { isActive: false },
        adminSession,
      )
    ).status,
    200,
  );
  const afterIdempotent = await User.findById(customer._id).select('+authVersion');
  assert.equal(afterIdempotent?.authVersion, afterStatus.authVersion);

  const adminTarget = await request(
    `/api/auth/admin/accounts/${admin.id}/status`,
    'PATCH',
    { isActive: false },
    adminSession,
  );
  assert.equal(adminTarget.status, 403);
  const forgedStatus = await request(
    `/api/auth/admin/accounts/${customer.id}/status`,
    'PATCH',
    {
      isActive: true,
      role: 'ADMIN',
    },
    adminSession,
  );
  assert.ok(forgedStatus.status === 200 || forgedStatus.status === 400);
  const targetAfterForgery = await User.findById(customer._id);
  assert.equal(targetAfterForgery?.role, 'CUSTOMER');
});
