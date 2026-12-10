import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Cart from '../../src/models/Cart.js';
import User from '../../src/models/User.js';
import {
  CartTestClient,
  createCartUser,
  createCartVariant,
  startCartApiTest,
  stopCartApiTest,
} from '../helpers/cart-api.js';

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

test('CUSTOMER cart persists across sessions, isolates accounts, and rejects stale context/version writes', async () => {
  const firstDevice = new CartTestClient();
  assert.equal((await firstDevice.login(customerA.email)).response.status, 200);
  const firstRead = await firstDevice.getCart();
  assert.equal(firstRead.status, 200);
  const customerCart = (await firstRead.json()) as {
    owner: string;
    cartId: string;
    version: number;
    items: unknown[];
  };
  assert.equal(customerCart.owner, 'CUSTOMER');
  assert.deepEqual(customerCart.items, []);

  const added = await firstDevice.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: customerCart.cartId,
    expectedVersion: customerCart.version,
    quantity: '3',
  });
  assert.equal(added.status, 200);
  const addedBody = (await added.json()) as {
    cartId: string;
    version: number;
    items: Array<{ quantity: string }>;
  };
  assert.equal(addedBody.items[0]?.quantity, '3');

  const staleSameTarget = await firstDevice.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: customerCart.cartId,
    expectedVersion: customerCart.version,
    quantity: '3',
  });
  assert.equal(staleSameTarget.status, 409);
  const currentA = await Cart.findOne({ ownerType: 'CUSTOMER', userId: customerA.id }).lean().exec();
  assert.equal(currentA?.version, addedBody.version);
  assert.equal(currentA?.expiresAt, undefined);

  const tamperedOwner = await firstDevice.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: customerCart.cartId,
    expectedVersion: addedBody.version,
    quantity: '4',
    userId: customerB.id,
  });
  assert.equal(tamperedOwner.status, 400);
  assert.equal((await Cart.findById(customerCart.cartId).lean().exec())?.version, addedBody.version);

  const secondDevice = new CartTestClient();
  assert.equal((await secondDevice.login(customerA.email)).response.status, 200);
  const persisted = await secondDevice.getCart();
  assert.equal(persisted.status, 200);
  const persistedBody = (await persisted.json()) as { cartId: string; items: Array<{ quantity: string }> };
  assert.equal(persistedBody.cartId, customerCart.cartId);
  assert.equal(persistedBody.items[0]?.quantity, '3');

  const accountBClient = new CartTestClient();
  assert.equal((await accountBClient.login(customerB.email)).response.status, 200);
  const accountBRead = await accountBClient.getCart();
  assert.equal(accountBRead.status, 200);
  const customerBCart = (await accountBRead.json()) as { cartId: string; items: unknown[] };
  assert.notEqual(customerBCart.cartId, customerCart.cartId);
  assert.deepEqual(customerBCart.items, []);

  assert.equal((await firstDevice.login(customerB.email)).response.status, 200);
  const switchedMutation = await firstDevice.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: customerCart.cartId,
    expectedVersion: addedBody.version,
    quantity: '5',
  });
  assert.equal(switchedMutation.status, 409);
  assert.equal((await Cart.findById(customerCart.cartId).lean().exec())?.version, addedBody.version);
  assert.equal((await Cart.findById(customerBCart.cartId).lean().exec())?.items.length, 0);
});

test('STAFF and ADMIN cannot read or mutate cart DTOs; disabled CUSTOMER sessions do not fall back to guest', async () => {
  for (const identity of [staff, admin]) {
    const client = new CartTestClient();
    assert.equal((await client.login(identity.email)).response.status, 200);
    const get = await client.getCart();
    assert.equal(get.status, 403);
    assert.equal(((await get.json()) as { error: { code: string } }).error.code, 'FORBIDDEN');
    const mutation = await client.request(`/api/cart/items/${variantId}`, 'PUT', {
      expectedOwner: 'GUEST',
      expectedCartId: '65b000000000000000000099',
      expectedVersion: 0,
      quantity: '1',
    });
    assert.equal(mutation.status, 403);
    assert.equal(await Cart.countDocuments({ ownerType: 'GUEST' }).exec(), 0);
  }

  const disabledClient = new CartTestClient();
  assert.equal((await disabledClient.login(customerA.email)).response.status, 200);
  await User.updateOne({ _id: customerA.id }, { $set: { isActive: false }, $inc: { authVersion: 1 } }).exec();
  const disabledRead = await disabledClient.getCart();
  assert.equal(disabledRead.status, 401);
  assert.equal(
    await Cart.countDocuments({ ownerType: 'GUEST' }).exec(),
    0,
    'A stale authenticated account must never be shown an anonymous guest cart.',
  );
});
