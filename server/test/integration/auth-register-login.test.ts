import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../src/app.js';
import { config } from '../../src/config.js';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import { closeSessionStore, initializeSession } from '../../src/auth/session.js';
import { clearTestMongo, connectTestMongo } from '../helpers/mongo.js';

let server: Server;
let baseUrl: string;

test.before(async () => {
  await connectTestMongo();
  assert.equal(await initializeAuthIndexes(), true);
  assert.equal(await initializeSession(), true);
  const app = createApp(config.clientOrigin);
  server = createServer(app);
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

interface CookieSession {
  cookie: string;
  csrfToken: string;
}

async function newCsrfSession(): Promise<CookieSession> {
  const response = await fetch(`${baseUrl}/api/auth/csrf`, {
    headers: { Origin: config.clientOrigin },
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { csrfToken: string };
  const setCookie = response.headers.get('set-cookie');
  assert.ok(setCookie);
  return { cookie: setCookie.split(';')[0], csrfToken: body.csrfToken };
}

async function postJson(
  path: string,
  body: Record<string, unknown>,
  session: CookieSession,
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

test('registration validates inputs, forces CUSTOMER and handles canonical-email races', async () => {
  const malformed = await postJson(
    '/api/auth/register',
    {
      email: 'not-an-email',
      displayName: '',
      password: 'valid-password',
    },
    await newCsrfSession(),
  );
  assert.equal(malformed.status, 400);

  const forgedRole = await postJson(
    '/api/auth/register',
    {
      email: 'forged@example.test',
      displayName: 'Forged Role',
      password: 'valid-password-123',
      role: 'ADMIN',
    },
    await newCsrfSession(),
  );
  if (forgedRole.status === 201) {
    const body = (await forgedRole.json()) as { user: { role: string } };
    assert.equal(body.user.role, 'CUSTOMER');
  } else {
    assert.equal(forgedRole.status, 400);
  }

  const [first, second] = await Promise.all([
    postJson(
      '/api/auth/register',
      {
        email: 'Race@Example.test',
        displayName: 'Race One',
        password: 'valid-password-123',
      },
      await newCsrfSession(),
    ),
    postJson(
      '/api/auth/register',
      {
        email: 'race@example.test',
        displayName: 'Race Two',
        password: 'valid-password-123',
      },
      await newCsrfSession(),
    ),
  ]);

  assert.deepEqual([first.status, second.status].sort(), [201, 409]);
  const created = first.status === 201 ? first : second;
  const body = (await created.json()) as { user: Record<string, unknown> };
  assert.equal(body.user.role, 'CUSTOMER');
  assert.equal(body.user.email, 'race@example.test');
  assert.equal('password' in body.user, false);
  assert.equal('passwordHash' in body.user, false);
});

test('login uses generic failures without authenticating and regenerates on success', async () => {
  const wrongSession = await newCsrfSession();
  const wrong = await postJson(
    '/api/auth/login',
    {
      email: 'race@example.test',
      password: 'incorrect-password',
    },
    wrongSession,
  );
  assert.equal(wrong.status, 401);
  const wrongBody = (await wrong.json()) as { error: { code: string; message: string } };
  assert.equal(wrongBody.error.code, 'INVALID_CREDENTIALS');
  assert.match(wrongBody.error.message, /không đúng/i);
  assert.equal(wrong.headers.get('set-cookie'), null);

  const loginSession = await newCsrfSession();
  const success = await postJson(
    '/api/auth/login',
    {
      email: ' RACE@EXAMPLE.TEST ',
      password: 'valid-password-123',
    },
    loginSession,
  );
  assert.equal(success.status, 200);
  const responseCookie = success.headers.get('set-cookie');
  assert.ok(responseCookie);
  assert.notEqual(responseCookie.split(';')[0], loginSession.cookie);
  const body = (await success.json()) as {
    user: Record<string, unknown>;
    csrfToken: string;
  };
  assert.equal(body.user.email, 'race@example.test');
  assert.equal(body.user.role, 'CUSTOMER');
  assert.equal(typeof body.csrfToken, 'string');
  assert.equal('password' in body, false);
  assert.equal('passwordHash' in body.user, false);
});
