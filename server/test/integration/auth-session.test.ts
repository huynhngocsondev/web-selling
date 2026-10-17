import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config.js';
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
  const body = await response.json() as { csrfToken: string };
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return { cookie: cookie.split(';')[0], csrfToken: body.csrfToken };
}

async function post(path: string, body: unknown, session: { cookie: string; csrfToken: string }): Promise<Response> {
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
  const registration = await post('/api/auth/register', {
    email,
    displayName: 'Lifecycle User',
    password,
  }, await csrfSession());
  assert.equal(registration.status, 201);

  const loginInputSession = await csrfSession();
  const login = await post('/api/auth/login', { email, password }, loginInputSession);
  assert.equal(login.status, 200);
  const body = await login.json() as { user: { id: string }; csrfToken: string };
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
  const body = await first.json() as { user: Record<string, unknown> };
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
  assert.equal((await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: activeSession.cookie },
  })).status, 401);

  user.isActive = true;
  user.authVersion += 1;
  await user.save();
  assert.equal((await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: activeSession.cookie },
  })).status, 401);
});
