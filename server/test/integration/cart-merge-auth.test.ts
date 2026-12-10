import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import Cart from '../../src/models/Cart.js';
import {
  CartTestClient,
  createCartUser,
  createCartVariant,
  startCartApiTest,
  stopCartApiTest,
} from '../helpers/cart-api.js';

const GUEST_COOKIE = 'cart.guest';
let customerA: Awaited<ReturnType<typeof createCartUser>>;
let customerB: Awaited<ReturnType<typeof createCartUser>>;
let staff: Awaited<ReturnType<typeof createCartUser>>;
let admin: Awaited<ReturnType<typeof createCartUser>>;
let variantId = '';

before(async () => {
  await startCartApiTest();
  [customerA, customerB, staff, admin] = await Promise.all([
    createCartUser('CUSTOMER'),
    createCartUser('CUSTOMER'),
    createCartUser('STAFF'),
    createCartUser('ADMIN'),
  ]);
  variantId = (await createCartVariant()).variantId;
});

after(async () => {
  await stopCartApiTest();
});

async function createGuestLine() {
  const client = new CartTestClient();
  const response = await client.getCart();
  const cart = (await response.json()) as { cartId: string; version: number };
  const added = await client.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: cart.cartId,
    expectedVersion: cart.version,
    quantity: '2',
  });
  assert.equal(added.status, 200);
  const updated = (await added.json()) as { cartId: string; version: number };
  const token = client.getCookie(GUEST_COOKIE);
  assert.ok(token);
  return { client, token, cartId: updated.cartId, version: updated.version };
}

test('direct account switch does not merge the outstanding guest context into the new CUSTOMER', async () => {
  const authenticated = new CartTestClient();
  assert.equal((await authenticated.login(customerA.email)).response.status, 200);
  const guest = await createGuestLine();
  authenticated.setCookie(GUEST_COOKIE, guest.token);

  const switched = await authenticated.login(customerB.email);
  assert.equal(switched.response.status, 200);
  assert.equal(authenticated.getCookie(GUEST_COOKIE), undefined);
  const guestSource = await Cart.findById(guest.cartId).lean().exec();
  assert.equal(guestSource?.state, 'ACTIVE');
  assert.equal(guestSource?.version, guest.version);

  const bRead = await authenticated.getCart();
  assert.equal(bRead.status, 200);
  const bCart = (await bRead.json()) as { items: unknown[] };
  assert.deepEqual(bCart.items, []);
  assert.equal(
    await Cart.countDocuments({ ownerType: 'CUSTOMER', userId: customerB.id, state: 'ACTIVE' }).exec(),
    1,
  );
});

test('STAFF and ADMIN successful login clear guest cookie without merging or consuming guest data', async () => {
  for (const identity of [staff, admin]) {
    const guest = await createGuestLine();
    const before = await Cart.findById(guest.cartId).lean().exec();
    assert.ok(before);
    const login = await guest.client.login(identity.email);
    assert.equal(login.response.status, 200);
    assert.equal(guest.client.getCookie(GUEST_COOKIE), undefined);
    const afterLogin = await Cart.findById(guest.cartId).lean().exec();
    assert.equal(afterLogin?.state, 'ACTIVE');
    assert.equal(afterLogin?.version, before.version);
    assert.equal(afterLogin?.items[0]?.quantity.toString(), '2');
    assert.equal(await Cart.countDocuments({ ownerType: 'CUSTOMER', userId: identity.id }).exec(), 0);

    const retainedGuest = new CartTestClient();
    retainedGuest.setCookie(GUEST_COOKIE, guest.token);
    const read = await retainedGuest.getCart();
    assert.equal(read.status, 200);
    assert.equal(((await read.json()) as { items: Array<{ quantity: string }> }).items[0]?.quantity, '2');
  }
});

test('guest token digest remains opaque and unique across unrelated guest contexts', async () => {
  const first = await createGuestLine();
  const second = await createGuestLine();
  assert.notEqual(first.token, second.token);
  const digest = createHash('sha256').update(first.token).digest('hex');
  assert.equal(digest.length, 64);
  assert.equal(await Cart.countDocuments({ guestTokenHash: digest }).exec(), 1);
  assert.equal(await Cart.exists({ guestTokenHash: first.token }), null);
});
