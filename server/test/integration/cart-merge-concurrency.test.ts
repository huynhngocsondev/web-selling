import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import Cart from '../../src/models/Cart.js';
import {
  CartTestClient,
  createCartUser,
  createCartVariant,
  readCartInventorySnapshot,
  startCartApiTest,
  stopCartApiTest,
} from '../helpers/cart-api.js';

const GUEST_COOKIE = 'cart.guest';
let customerA: Awaited<ReturnType<typeof createCartUser>>;
let customerB: Awaited<ReturnType<typeof createCartUser>>;
let variantId = '';

before(async () => {
  await startCartApiTest();
  [customerA, customerB] = await Promise.all([createCartUser('CUSTOMER'), createCartUser('CUSTOMER')]);
  variantId = (await createCartVariant()).variantId;
});

after(async () => {
  await stopCartApiTest();
});

async function createGuestCart(
  quantity: string,
): Promise<{ client: CartTestClient; token: string; cartId: string; version: number }> {
  const client = new CartTestClient();
  const read = await client.getCart();
  const cart = (await read.json()) as { cartId: string; version: number };
  const added = await client.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: cart.cartId,
    expectedVersion: cart.version,
    quantity,
  });
  assert.equal(added.status, 200);
  const updated = (await added.json()) as { cartId: string; version: number };
  const token = client.getCookie(GUEST_COOKIE);
  assert.ok(token);
  return { client, token, cartId: updated.cartId, version: updated.version };
}

function clientWithGuestToken(token: string): CartTestClient {
  const client = new CartTestClient();
  client.setCookie(GUEST_COOKIE, token);
  return client;
}

test('concurrent retries with the same guest token and CUSTOMER merge exactly once', async () => {
  const guest = await createGuestCart('2');
  const balanceBefore = await readCartInventorySnapshot([variantId]);
  const first = clientWithGuestToken(guest.token);
  const retry = clientWithGuestToken(guest.token);

  const [firstLogin, retriedLogin] = await Promise.all([
    first.login(customerA.email),
    retry.login(customerA.email),
  ]);
  assert.equal(firstLogin.response.status, 200);
  assert.equal(retriedLogin.response.status, 200);
  const [firstCartResponse, retryCartResponse] = await Promise.all([first.getCart(), retry.getCart()]);
  const firstCart = (await firstCartResponse.json()) as {
    cartId: string;
    version: number;
    items: Array<{ variantId: string; quantity: string }>;
  };
  const retryCart = (await retryCartResponse.json()) as {
    cartId: string;
    version: number;
    items: Array<{ variantId: string; quantity: string }>;
  };
  assert.equal(firstCart.cartId, retryCart.cartId);
  assert.equal(firstCart.version, 1);
  assert.deepEqual(
    firstCart.items.map((item) => [item.variantId, item.quantity]),
    [[variantId, '2']],
  );
  assert.deepEqual(
    retryCart.items.map((item) => [item.variantId, item.quantity]),
    [[variantId, '2']],
  );
  const guestCart = await Cart.findById(guest.cartId).lean().exec();
  assert.equal(guestCart?.state, 'MERGED');
  assert.equal(guestCart?.version, guest.version + 1);
  assert.equal(String(guestCart?.mergedToUserId), customerA.id);
  assert.equal((await Cart.find({ ownerType: 'CUSTOMER', userId: customerA.id }).exec()).length, 1);
  assert.deepEqual(await readCartInventorySnapshot([variantId]), balanceBefore);
});

test('concurrent different-CUSTOMER logins consume one guest token without revealing it to the losing account', async () => {
  const guest = await createGuestCart('3');
  const [targetA, targetB] = await Promise.all([createCartUser('CUSTOMER'), createCartUser('CUSTOMER')]);
  const first = clientWithGuestToken(guest.token);
  const competing = clientWithGuestToken(guest.token);
  const [firstLogin, competingLogin] = await Promise.all([
    first.login(targetA.email),
    competing.login(targetB.email),
  ]);
  assert.equal(firstLogin.response.status, 200);
  assert.equal(competingLogin.response.status, 200);

  const [firstCartResponse, competingCartResponse] = await Promise.all([
    first.getCart(),
    competing.getCart(),
  ]);
  const firstCart = (await firstCartResponse.json()) as {
    cartId: string;
    items: Array<{ variantId: string; quantity: string }>;
  };
  const competingCart = (await competingCartResponse.json()) as {
    cartId: string;
    items: Array<{ variantId: string; quantity: string }>;
  };
  const source = await Cart.findById(guest.cartId).lean().exec();
  const recipient = String(source?.mergedToUserId);
  assert.ok(recipient === targetA.id || recipient === targetB.id);
  const winnerCart = recipient === targetA.id ? firstCart : competingCart;
  const otherCart = recipient === targetA.id ? competingCart : firstCart;
  assert.deepEqual(
    winnerCart.items.map((item) => [item.variantId, item.quantity]),
    [[variantId, '3']],
  );
  assert.deepEqual(otherCart.items, []);
  assert.notEqual(firstCart.cartId, competingCart.cartId);
  assert.equal(source?.state, 'MERGED');
  assert.equal(source?.version, guest.version + 1);
  assert.equal(
    await Cart.countDocuments({
      guestTokenHash: createHash('sha256').update(guest.token).digest('hex'),
    }).exec(),
    1,
  );
});
