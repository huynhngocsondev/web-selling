import assert from 'node:assert/strict';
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
let customer: Awaited<ReturnType<typeof createCartUser>>;
let variantId = '';

before(async () => {
  await startCartApiTest();
  customer = await createCartUser('CUSTOMER');
  variantId = (await createCartVariant()).variantId;
});

after(async () => {
  await stopCartApiTest();
});

test('a source-cart write failure rolls back an earlier CUSTOMER cart write', async () => {
  const customerClient = new CartTestClient();
  assert.equal((await customerClient.login(customer.email)).response.status, 200);
  const customerRead = await customerClient.getCart();
  const emptyCustomer = (await customerRead.json()) as { cartId: string; version: number };
  const customerAdd = await customerClient.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: emptyCustomer.cartId,
    expectedVersion: emptyCustomer.version,
    quantity: '1',
  });
  assert.equal(customerAdd.status, 200);
  const customerBefore = await Cart.findById(emptyCustomer.cartId).lean().exec();
  assert.ok(customerBefore);

  const guest = new CartTestClient();
  const guestRead = await guest.getCart();
  const emptyGuest = (await guestRead.json()) as { cartId: string; version: number };
  const guestAdd = await guest.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: emptyGuest.cartId,
    expectedVersion: emptyGuest.version,
    quantity: '2',
  });
  assert.equal(guestAdd.status, 200);
  const guestBefore = await Cart.findById(emptyGuest.cartId).lean().exec();
  assert.ok(guestBefore);
  const guestToken = guest.getCookie(GUEST_COOKIE);
  assert.ok(guestToken);

  const originalUpdateOne = Cart.updateOne.bind(Cart);
  let failedSourceWrite = false;
  const mutableCart = Cart as unknown as { updateOne: typeof Cart.updateOne };
  mutableCart.updateOne = ((
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: unknown,
  ) => {
    const setValues = update.$set as Record<string, unknown> | undefined;
    if (!failedSourceWrite && filter.ownerType === 'GUEST' && setValues?.state === 'MERGED') {
      failedSourceWrite = true;
      throw new Error('Injected source transition failure.');
    }
    return originalUpdateOne(filter as never, update as never, options as never);
  }) as typeof Cart.updateOne;
  try {
    const failedMerge = await guest.login(customer.email);
    assert.equal(failedMerge.response.status, 503);
    assert.equal((failedMerge.body as { error?: { code?: string } }).error?.code, 'CART_UNAVAILABLE');
  } finally {
    mutableCart.updateOne = originalUpdateOne;
  }

  assert.equal(failedSourceWrite, true);
  const customerAfter = await Cart.findById(emptyCustomer.cartId).lean().exec();
  const guestAfter = await Cart.findById(emptyGuest.cartId).lean().exec();
  assert.equal(customerAfter?.version, customerBefore.version);
  assert.deepEqual(customerAfter?.items, customerBefore.items);
  assert.equal(guestAfter?.state, 'ACTIVE');
  assert.equal(guestAfter?.version, guestBefore.version);
  assert.deepEqual(guestAfter?.items, guestBefore.items);
  assert.equal(guest.getCookie(GUEST_COOKIE), guestToken);
});
