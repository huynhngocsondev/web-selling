import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config.js';
import AdministrativeLocality from '../../src/models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../../src/models/LocalityCatalogVersion.js';
import User from '../../src/models/User.js';
import { absoluteSessionLifetimeMs } from '../../src/auth/session.js';
import { isSessionExpired } from '../../src/auth/authorization.js';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import { closeSessionStore, initializeSession } from '../../src/auth/session.js';
import { clearTestMongo, connectTestMongo } from '../helpers/mongo.js';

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

async function csrfSession(): Promise<{ cookie: string; csrfToken: string }> {
  const response = await fetch(`${baseUrl}/api/auth/csrf`, {
    headers: { Origin: config.clientOrigin },
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { csrfToken: string };
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return { cookie: cookie.split(';')[0], csrfToken: body.csrfToken };
}

async function post(
  path: string,
  body: unknown,
  session: { cookie: string; csrfToken: string },
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      Origin: config.clientOrigin,
      'Content-Type': 'application/json',
      Cookie: session.cookie,
      'X-CSRF-Token': session.csrfToken,
    },
    body: JSON.stringify(body),
  });
}

async function registerAndLogin(suffix: string): Promise<{
  userId: string;
  cookie: string;
  csrfToken: string;
}> {
  const email = `lifecycle-${suffix}@example.test`;
  const password = 'lifecycle-password-123';
  const registration = await post(
    '/api/auth/register',
    {
      email,
      displayName: 'Lifecycle User',
      password,
    },
    await csrfSession(),
  );
  assert.equal(registration.status, 201);

  const loginInputSession = await csrfSession();
  const login = await post('/api/auth/login', { email, password }, loginInputSession);
  assert.equal(login.status, 200);
  const body = (await login.json()) as { user: { id: string }; csrfToken: string };
  const responseCookie = login.headers.get('set-cookie');
  assert.ok(responseCookie);
  return {
    userId: body.user.id,
    cookie: responseCookie.split(';')[0],
    csrfToken: body.csrfToken,
  };
}

test('current account is safe, non-rolling, and logout destroys the presenting session', async () => {
  const session = await registerAndLogin('logout');
  const first = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: session.cookie },
  });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const body = (await first.json()) as { user: Record<string, unknown> };
  assert.equal(body.user.role, 'CUSTOMER');
  assert.equal('passwordHash' in body.user, false);
  assert.equal('authVersion' in body.user, false);

  for (let request = 0; request < 3; request += 1) {
    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: session.cookie },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('set-cookie'), null);
  }

  const logout = await post('/api/auth/logout', {}, session);
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie') ?? '', /Expires=/);
  const reusedCookie = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: session.cookie },
  });
  assert.equal(reusedCookie.status, 401);
});

test('changing password preserves the current session and revokes other sessions', async () => {
  const currentSession = await registerAndLogin('change-password');
  const oldPassword = 'lifecycle-password-123';
  const newPassword = 'new-lifecycle-password-456';
  const secondaryLogin = await post(
    '/api/auth/login',
    {
      email: 'lifecycle-change-password@example.test',
      password: oldPassword,
    },
    await csrfSession(),
  );
  assert.equal(secondaryLogin.status, 200);
  const secondaryBody = (await secondaryLogin.json()) as { csrfToken: string };
  const secondaryCookie = secondaryLogin.headers.get('set-cookie');
  assert.ok(secondaryCookie);
  const secondarySession = { cookie: secondaryCookie.split(';')[0], csrfToken: secondaryBody.csrfToken };
  const before = await User.findById(currentSession.userId).select('+authVersion').exec();
  assert.ok(before);
  const oldAuthVersion = before.authVersion;

  const missingCsrf = await fetch(`${baseUrl}/api/auth/change-password`, {
    method: 'POST',
    headers: {
      Origin: config.clientOrigin,
      'Content-Type': 'application/json',
      Cookie: currentSession.cookie,
    },
    body: JSON.stringify({ currentPassword: oldPassword, newPassword }),
  });
  assert.equal(missingCsrf.status, 403);

  const wrongPassword = await post(
    '/api/auth/change-password',
    {
      currentPassword: 'incorrect-password',
      newPassword,
    },
    currentSession,
  );
  assert.equal(wrongPassword.status, 401);
  assert.equal(
    ((await wrongPassword.json()) as { error: { code: string } }).error.code,
    'CURRENT_PASSWORD_INVALID',
  );

  const invalidFields = await post(
    '/api/auth/change-password',
    {
      currentPassword: oldPassword,
      newPassword,
      role: 'ADMIN',
    },
    currentSession,
  );
  assert.equal(invalidFields.status, 400);

  const changed = await post(
    '/api/auth/change-password',
    {
      currentPassword: oldPassword,
      newPassword,
    },
    currentSession,
  );
  assert.equal(changed.status, 200);
  assert.equal(changed.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await changed.json(), { changed: true });

  const after = await User.findById(currentSession.userId).select('+authVersion').exec();
  assert.equal(after?.authVersion, oldAuthVersion + 1);
  const currentSessionStillWorks = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: currentSession.cookie },
  });
  assert.equal(currentSessionStillWorks.status, 200);
  const revokedSession = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: secondarySession.cookie },
  });
  assert.equal(revokedSession.status, 401);

  const oldPasswordLogin = await post(
    '/api/auth/login',
    {
      email: 'lifecycle-change-password@example.test',
      password: oldPassword,
    },
    await csrfSession(),
  );
  assert.equal(oldPasswordLogin.status, 401);
  const newPasswordLogin = await post(
    '/api/auth/login',
    {
      email: 'lifecycle-change-password@example.test',
      password: newPassword,
    },
    await csrfSession(),
  );
  assert.equal(newPasswordLogin.status, 200);
});

test('customers can save and read their own default shipping address; guests and other roles are forbidden', async () => {
  const session = await registerAndLogin('default-address');
  const catalogVersion = await LocalityCatalogVersion.create({
    sourceUrl: 'TEST_ONLY',
    sourcePublisher: 'TEST_ONLY',
    sourceDocumentId: 'default-address',
    sourceVersion: 'TEST_ONLY',
    effectiveDate: 'TEST_ONLY',
    format: 'TEST_ONLY',
    checksumSha256: 'a'.repeat(64),
    status: 'CURRENT',
    downloadedAt: new Date(),
    importedAt: new Date(),
    importedBy: null,
  });
  const locality = await AdministrativeLocality.create({
    catalogVersionId: catalogVersion._id,
    sourceLocalityCode: '01',
    name: 'TEST_ONLY province',
    level: 'PROVINCE',
  });
  const path = '/api/auth/customer/default-shipping-address';
  const empty = await fetch(`${baseUrl}${path}`, { headers: { Cookie: session.cookie } });
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await empty.json(), { address: null });

  const address = {
    recipientName: 'Nguyễn An',
    phone: '0900000000',
    streetAddress: '12 Đường Mẫu',
    localityId: String(locality._id),
    wardCode: '00004',
  };
  const missingCsrf = await fetch(`${baseUrl}${path}`, {
    method: 'PUT',
    headers: {
      Origin: config.clientOrigin,
      'Content-Type': 'application/json',
      Cookie: session.cookie,
    },
    body: JSON.stringify(address),
  });
  assert.equal(missingCsrf.status, 403);

  const invalid = await fetch(`${baseUrl}${path}`, {
    method: 'PUT',
    headers: {
      Origin: config.clientOrigin,
      'Content-Type': 'application/json',
      Cookie: session.cookie,
      'X-CSRF-Token': session.csrfToken,
    },
    body: JSON.stringify({ ...address, localityId: 'not-an-id' }),
  });
  assert.equal(invalid.status, 400);

  const wrongWard = await fetch(`${baseUrl}${path}`, {
    method: 'PUT',
    headers: {
      Origin: config.clientOrigin,
      'Content-Type': 'application/json',
      Cookie: session.cookie,
      'X-CSRF-Token': session.csrfToken,
    },
    body: JSON.stringify({ ...address, wardCode: '01273' }),
  });
  assert.equal(wrongWard.status, 400);

  const saved = await fetch(`${baseUrl}${path}`, {
    method: 'PUT',
    headers: {
      Origin: config.clientOrigin,
      'Content-Type': 'application/json',
      Cookie: session.cookie,
      'X-CSRF-Token': session.csrfToken,
    },
    body: JSON.stringify(address),
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { address });

  const reloaded = await fetch(`${baseUrl}${path}`, { headers: { Cookie: session.cookie } });
  assert.equal(reloaded.status, 200);
  assert.deepEqual(await reloaded.json(), { address });
  const account = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: session.cookie } });
  const accountBody = (await account.json()) as { user: Record<string, unknown> };
  assert.equal('defaultShippingAddress' in accountBody.user, false);

  const guestRead = await fetch(`${baseUrl}${path}`);
  assert.equal(guestRead.status, 401);
  for (const role of ['STAFF', 'ADMIN'] as const) {
    await User.updateOne({ _id: session.userId }, { $set: { role } }).exec();
    const forbiddenRead = await fetch(`${baseUrl}${path}`, { headers: { Cookie: session.cookie } });
    assert.equal(forbiddenRead.status, 403);
    const forbiddenWrite = await fetch(`${baseUrl}${path}`, {
      method: 'PUT',
      headers: {
        Origin: config.clientOrigin,
        'Content-Type': 'application/json',
        Cookie: session.cookie,
        'X-CSRF-Token': session.csrfToken,
      },
      body: JSON.stringify(address),
    });
    assert.equal(forbiddenWrite.status, 403);
  }
});

test('absolute eight-hour expiry and authVersion revocation survive reactivation', async () => {
  const session = await registerAndLogin('expiry');
  const originalDateNow = Date.now;
  const deadline = originalDateNow() + absoluteSessionLifetimeMs;
  assert.equal(isSessionExpired(deadline, deadline - 1), false);
  assert.equal(isSessionExpired(deadline, deadline), true);
  Date.now = () => deadline + 1;
  try {
    const expired = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: session.cookie },
    });
    assert.equal(expired.status, 401);
  } finally {
    Date.now = originalDateNow;
  }

  const activeSession = await registerAndLogin('status');
  const user = await User.findById(activeSession.userId).select('+authVersion');
  assert.ok(user);
  user.isActive = false;
  user.authVersion += 1;
  await user.save();
  assert.equal(
    (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: activeSession.cookie },
      })
    ).status,
    401,
  );

  user.isActive = true;
  user.authVersion += 1;
  await user.save();
  assert.equal(
    (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: activeSession.cookie },
      })
    ).status,
    401,
  );
});
