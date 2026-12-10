import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { config } from '../../src/config.js';
import Cart from '../../src/models/Cart.js';
import {
  CartTestClient,
  CartTestClock,
  createCartVariant,
  readCartInventorySnapshot,
  startCartApiTest,
  stopCartApiTest,
} from '../helpers/cart-api.js';

const DAY_MS = 86_400_000;
const GUEST_COOKIE = 'cart.guest';
const clock = new CartTestClock(new Date());
let variantId = '';

before(async () => {
  clock.install();
  await startCartApiTest();
  variantId = (await createCartVariant()).variantId;
});

after(async () => {
  clock.restore();
  await stopCartApiTest();
});

test('guest GET creates a private no-store context and repeated GET does not renew it', async () => {
  assert.equal(config.guestCartInactivityDays, 30);
  const client = new CartTestClient();
  const first = await client.getCart();
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const firstBody = (await first.json()) as Record<string, unknown>;
  assert.equal(firstBody.owner, 'GUEST');
  assert.equal(firstBody.version, 0);
  assert.deepEqual(firstBody.items, []);
  const firstToken = client.getCookie(GUEST_COOKIE);
  assert.ok(firstToken && firstToken.length >= 32);
  const firstDigest = createHash('sha256').update(firstToken).digest('hex');
  const firstDocument = await Cart.findOne({ guestTokenHash: firstDigest }).lean().exec();
  assert.ok(firstDocument);
  const cookieHeader = first.headers.get('set-cookie') ?? '';
  assert.match(cookieHeader, /HttpOnly/i);
  assert.match(cookieHeader, /SameSite=Strict/i);
  assert.match(cookieHeader, /Path=\//i);
  assert.match(cookieHeader, /Max-Age=2592000/i);
  assert.doesNotMatch(cookieHeader, /Domain=/i);

  const repeated = await client.getCart();
  assert.equal(repeated.status, 200);
  assert.equal(client.getCookie(GUEST_COOKIE), firstToken);
  assert.equal(repeated.headers.get('set-cookie'), null);
  assert.equal(((await repeated.json()) as { cartId: string }).cartId, firstBody.cartId);
  const afterRepeatedGet = await Cart.findById(firstDocument._id).lean().exec();
  assert.equal(afterRepeatedGet?.version, 0);
  assert.equal(afterRepeatedGet?.expiresAt?.getTime(), firstDocument.expiresAt?.getTime());

  const allowedPreflight = await client.preflight(`/api/cart/items/${variantId}`, 'PUT');
  assert.equal(allowedPreflight.status, 204);
  assert.match(allowedPreflight.headers.get('access-control-allow-methods') ?? '', /\bPUT\b/);
  assert.match(allowedPreflight.headers.get('access-control-allow-methods') ?? '', /\bDELETE\b/);
  const deniedPreflight = await client.preflight(
    `/api/cart/items/${variantId}`,
    'PUT',
    'https://untrusted.example',
  );
  assert.equal(deniedPreflight.status, 403);
  assert.equal(deniedPreflight.headers.get('access-control-allow-origin'), null);
});

test('guest state-changing PUT renews once; same-value PUT and failed writes do not renew', async () => {
  const client = new CartTestClient();
  const initialResponse = await client.getCart();
  assert.equal(initialResponse.status, 200);
  const initial = (await initialResponse.json()) as { cartId: string; version: number };
  const token = client.getCookie(GUEST_COOKIE);
  assert.ok(token);
  const digest = createHash('sha256').update(token).digest('hex');
  const initialDocument = await Cart.findOne({ guestTokenHash: digest }).lean().exec();
  assert.ok(initialDocument);
  const inventoryBefore = await readCartInventorySnapshot([variantId]);

  const wrongContext = await client.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: '65b000000000000000000099',
    expectedVersion: initial.version,
    quantity: '1',
  });
  assert.equal(wrongContext.status, 409);
  assert.equal((await Cart.findById(initial.cartId).lean().exec())?.version, initial.version);

  const changedAt = clock.advance(1_000);
  const updated = await client.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: initial.cartId,
    expectedVersion: initial.version,
    quantity: '2',
  });
  assert.equal(updated.status, 200, await updated.clone().text());
  assert.equal(updated.headers.get('cache-control'), 'no-store');
  const updatedBody = (await updated.json()) as { version: number; items: Array<{ quantity: string }> };
  assert.equal(updatedBody.version, initial.version + 1);
  assert.equal(updatedBody.items[0]?.quantity, '2');
  const updatedDocument = await Cart.findById(initial.cartId).lean().exec();
  assert.ok(updatedDocument);
  assert.equal(
    updatedDocument.expiresAt?.getTime(),
    changedAt.getTime() + config.guestCartInactivityDays * DAY_MS,
  );
  assert.match(
    updated.headers.get('set-cookie') ?? '',
    new RegExp(`Expires=${new Date(updatedDocument.expiresAt!).toUTCString()}`, 'i'),
  );

  const staleSameTarget = await client.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: initial.cartId,
    expectedVersion: initial.version,
    quantity: '2',
  });
  assert.equal(staleSameTarget.status, 409);
  assert.equal((await Cart.findById(initial.cartId).lean().exec())?.version, updatedBody.version);
  assert.equal(
    (await Cart.findById(initial.cartId).lean().exec())?.expiresAt?.getTime(),
    updatedDocument.expiresAt?.getTime(),
  );

  const sameTarget = await client.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: initial.cartId,
    expectedVersion: updatedBody.version,
    quantity: '2',
  });
  assert.equal(sameTarget.status, 200);
  assert.equal(((await sameTarget.json()) as { version: number }).version, updatedBody.version);
  assert.equal(
    (await Cart.findById(initial.cartId).lean().exec())?.expiresAt?.getTime(),
    updatedDocument.expiresAt?.getTime(),
  );

  const failedCsrfClient = new CartTestClient();
  const failed = await failedCsrfClient.request(
    `/api/cart/items/${variantId}`,
    'PUT',
    {
      expectedOwner: 'GUEST',
      expectedCartId: initial.cartId,
      expectedVersion: updatedBody.version,
      quantity: '3',
    },
    false,
  );
  assert.equal(failed.status, 403);
  const afterFailure = await Cart.findById(initial.cartId).lean().exec();
  assert.equal(afterFailure?.version, updatedBody.version);
  assert.equal(afterFailure?.expiresAt?.getTime(), updatedDocument.expiresAt?.getTime());

  const wrongOrigin = await client.request(
    `/api/cart/items/${variantId}`,
    'PUT',
    {
      expectedOwner: 'GUEST',
      expectedCartId: initial.cartId,
      expectedVersion: updatedBody.version,
      quantity: '3',
    },
    false,
    'https://untrusted.example',
  );
  assert.equal(wrongOrigin.status, 403);
  assert.deepEqual(
    await readCartInventorySnapshot([variantId]),
    inventoryBefore,
    'Cart item writes must not change inventory balances, reservations or movements.',
  );
});

test('guest expires exactly at its deadline, rotates on GET, and never applies stale mutations to the new cart', async () => {
  const client = new CartTestClient();
  const initialResponse = await client.getCart();
  assert.equal(initialResponse.status, 200);
  const initial = (await initialResponse.json()) as { cartId: string; version: number };
  const oldToken = client.getCookie(GUEST_COOKIE);
  assert.ok(oldToken);
  const digest = createHash('sha256').update(oldToken).digest('hex');
  const oldDocument = await Cart.findOne({ guestTokenHash: digest }).exec();
  assert.ok(oldDocument);

  clock.advance(config.guestCartInactivityDays * DAY_MS);
  const resetResponse = await client.getCart();
  assert.equal(resetResponse.status, 200);
  const resetBody = (await resetResponse.json()) as {
    cartId: string;
    version: number;
    items: unknown[];
    guestContext: unknown;
  };
  assert.notEqual(resetBody.cartId, initial.cartId);
  assert.equal(resetBody.version, 0);
  assert.deepEqual(resetBody.items, []);
  assert.deepEqual(resetBody.guestContext, { state: 'RESET', reason: 'PREVIOUS_CONTEXT_UNAVAILABLE' });
  const newToken = client.getCookie(GUEST_COOKIE);
  assert.ok(newToken && newToken !== oldToken);
  const expiredDocument = await Cart.findById(oldDocument._id).lean().exec();
  assert.equal(expiredDocument?.state, 'EXPIRED');
  assert.equal(expiredDocument?.version, initial.version + 1);
  assert.equal(expiredDocument?.expiresAt?.getTime(), oldDocument.expiresAt?.getTime());

  const staleClient = new CartTestClient();
  const staleMutation = await staleClient.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: initial.cartId,
    expectedVersion: initial.version,
    quantity: '1',
  });
  assert.equal(staleMutation.status, 410, await staleMutation.clone().text());
  assert.equal((await Cart.findById(oldDocument._id).lean().exec())?.version, initial.version + 1);
  const newCart = await Cart.findById(resetBody.cartId).lean().exec();
  assert.ok(newCart);
  assert.equal(newCart.items.length, 0);
  assert.equal(await Cart.countDocuments({}).exec(), 4);
  assert.equal(mongoose.connection.name, process.env.AUTH_TEST_DATABASE);
});
