import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  CartTestClient,
  createCartUser,
  createCartVariant,
  readCartInventorySnapshot,
  setCartInventory,
  startCartApiTest,
  stopCartApiTest,
} from '../helpers/cart-api.js';

const GUEST_COOKIE = 'cart.guest';
let customer: Awaited<ReturnType<typeof createCartUser>>;
let variantIds: string[] = [];

before(async () => {
  await startCartApiTest();
  customer = await createCartUser('CUSTOMER');
  variantIds = [
    (await createCartVariant({ priceVnd: '12500000' })).variantId,
    (await createCartVariant({ priceVnd: '8500000' })).variantId,
  ];
  for (const variantId of variantIds) {
    await setCartInventory(variantId, { onHand: 12n, reserved: 2n, openingStatus: 'OPENING_RECORDED' });
  }
});

after(async () => {
  await stopCartApiTest();
});

test('guest/CUSTOMER item writes, merge, replay and removal never mutate inventory ledgers', async () => {
  const inventoryBefore = await readCartInventorySnapshot(variantIds);
  const [sofaVariant, chairVariant] = variantIds;
  assert.ok(sofaVariant && chairVariant);

  const customerClient = new CartTestClient();
  assert.equal((await customerClient.login(customer.email)).response.status, 200);
  const customerResponse = await customerClient.getCart();
  let customerCart = (await customerResponse.json()) as { cartId: string; version: number };
  const customerSofa = await customerClient.request(`/api/cart/items/${sofaVariant}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: customerCart.cartId,
    expectedVersion: customerCart.version,
    quantity: '1',
  });
  assert.equal(customerSofa.status, 200);
  customerCart = (await customerSofa.json()) as { cartId: string; version: number };
  const customerChair = await customerClient.request(`/api/cart/items/${chairVariant}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: customerCart.cartId,
    expectedVersion: customerCart.version,
    quantity: '2',
  });
  assert.equal(customerChair.status, 200);

  const guest = new CartTestClient();
  const guestResponse = await guest.getCart();
  let guestCart = (await guestResponse.json()) as { cartId: string; version: number };
  const oldGuestToken = guest.getCookie(GUEST_COOKIE);
  assert.ok(oldGuestToken);
  const guestSofa = await guest.request(`/api/cart/items/${sofaVariant}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: guestCart.cartId,
    expectedVersion: guestCart.version,
    quantity: '2',
  });
  assert.equal(guestSofa.status, 200);
  guestCart = (await guestSofa.json()) as { cartId: string; version: number };
  const guestChair = await guest.request(`/api/cart/items/${chairVariant}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: guestCart.cartId,
    expectedVersion: guestCart.version,
    quantity: '7',
  });
  assert.equal(guestChair.status, 200);
  guestCart = (await guestChair.json()) as { cartId: string; version: number };
  const guestChairDelete = await guest.request(`/api/cart/items/${chairVariant}`, 'DELETE', {
    expectedOwner: 'GUEST',
    expectedCartId: guestCart.cartId,
    expectedVersion: guestCart.version,
  });
  assert.equal(guestChairDelete.status, 200);

  const mergeLogin = await guest.login(customer.email);
  assert.equal(mergeLogin.response.status, 200);
  const mergedResponse = await guest.getCart();
  const merged = (await mergedResponse.json()) as {
    cartId: string;
    version: number;
    items: Array<{ variantId: string; quantity: string }>;
  };
  assert.deepEqual(
    new Map(merged.items.map((item) => [item.variantId, item.quantity])),
    new Map([
      [sofaVariant, '3'],
      [chairVariant, '2'],
    ]),
  );

  const replay = new CartTestClient();
  replay.setCookie(GUEST_COOKIE, oldGuestToken);
  assert.equal((await replay.login(customer.email)).response.status, 200);
  const replayRead = await replay.getCart();
  const replayed = (await replayRead.json()) as {
    cartId: string;
    version: number;
    items: Array<{ variantId: string; quantity: string }>;
  };
  assert.equal(replayed.cartId, merged.cartId);
  assert.equal(replayed.version, merged.version);
  assert.deepEqual(
    new Map(replayed.items.map((item) => [item.variantId, item.quantity])),
    new Map([
      [sofaVariant, '3'],
      [chairVariant, '2'],
    ]),
  );

  const updatedSofa = await guest.request(`/api/cart/items/${sofaVariant}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: merged.cartId,
    expectedVersion: merged.version,
    quantity: '4',
  });
  assert.equal(updatedSofa.status, 200);
  const updatedCart = (await updatedSofa.json()) as { cartId: string; version: number };
  const removedChair = await guest.request(`/api/cart/items/${chairVariant}`, 'DELETE', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: updatedCart.cartId,
    expectedVersion: updatedCart.version,
  });
  assert.equal(removedChair.status, 200);

  const inventoryAfter = await readCartInventorySnapshot(variantIds);
  assert.deepEqual(
    inventoryAfter,
    inventoryBefore,
    'Cart add/update/delete/merge/replay must leave onHand/reserved and movement history unchanged.',
  );
});
