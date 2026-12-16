import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import Cart from '../../src/models/Cart.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import Variant from '../../src/models/Variant.js';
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
const MAX_INT64 = '9223372036854775807';
let customerA: Awaited<ReturnType<typeof createCartUser>>;
let customerB: Awaited<ReturnType<typeof createCartUser>>;
let variants: string[] = [];

before(async () => {
  await startCartApiTest();
  [customerA, customerB] = await Promise.all([createCartUser('CUSTOMER'), createCartUser('CUSTOMER')]);
  variants = [
    (await createCartVariant({ priceVnd: '12500000' })).variantId,
    (await createCartVariant({ priceVnd: '0' })).variantId,
    (await createCartVariant({ priceVnd: '850000' })).variantId,
  ];
});

after(async () => {
  await stopCartApiTest();
});

async function addItem(
  client: CartTestClient,
  cart: { cartId: string; version: number },
  variantId: string,
  quantity: string,
) {
  return client.request(`/api/cart/items/${variantId}`, 'PUT', {
    expectedOwner: cart.cartId && client.identity ? 'CUSTOMER' : 'GUEST',
    expectedCartId: cart.cartId,
    expectedVersion: cart.version,
    quantity,
  });
}

test('guest login merges duplicate/distinct rows once and preserves a newly unavailable line', async () => {
  const [duplicateVariant, guestOnlyVariant, unavailableVariant] = variants;
  assert.ok(duplicateVariant && guestOnlyVariant && unavailableVariant);
  const account = new CartTestClient();
  assert.equal((await account.login(customerA.email)).response.status, 200);
  let customerCartResponse = await account.getCart();
  assert.equal(customerCartResponse.status, 200);
  const customerCart = (await customerCartResponse.json()) as { cartId: string; version: number };
  const customerLine = await addItem(account, customerCart, duplicateVariant, '3');
  assert.equal(customerLine.status, 200);
  const customerAfterAdd = (await customerLine.json()) as { cartId: string; version: number };

  const guest = new CartTestClient();
  const guestRead = await guest.getCart();
  const guestCart = (await guestRead.json()) as { cartId: string; version: number };
  const rawGuestToken = guest.getCookie(GUEST_COOKIE);
  assert.ok(rawGuestToken);
  const guestDuplicate = await addItem(guest, guestCart, duplicateVariant, '2');
  assert.equal(guestDuplicate.status, 200);
  const guestAfterDuplicate = (await guestDuplicate.json()) as { cartId: string; version: number };
  const guestOnly = await addItem(guest, guestAfterDuplicate, guestOnlyVariant, '4');
  assert.equal(guestOnly.status, 200);
  const guestAfterUnique = (await guestOnly.json()) as { cartId: string; version: number };
  const unavailable = await addItem(guest, guestAfterUnique, unavailableVariant, '1');
  assert.equal(unavailable.status, 200);
  const guestReadyToMerge = (await unavailable.json()) as { cartId: string; version: number };
  await Variant.updateOne({ _id: unavailableVariant }, { $set: { isActive: false } }).exec();
  await setCartInventory(guestOnlyVariant, { onHand: 1n, reserved: 0n, openingStatus: 'OPENING_RECORDED' });

  const balanceBefore = await readCartInventorySnapshot(variants);
  const login = await guest.login(customerA.email);
  assert.equal(login.response.status, 200);
  assert.equal(guest.getCookie(GUEST_COOKIE), undefined, 'Committed merge clears the consumed guest cookie.');

  customerCartResponse = await guest.getCart();
  assert.equal(customerCartResponse.status, 200);
  const merged = (await customerCartResponse.json()) as {
    owner: string;
    cartId: string;
    version: number;
    items: Array<{
      variantId: string;
      quantity: string;
      availability: { state: string; availableQuantity?: string };
    }>;
  };
  assert.equal(merged.owner, 'CUSTOMER');
  assert.equal(merged.cartId, customerAfterAdd.cartId);
  assert.equal(merged.version, customerAfterAdd.version + 1);
  assert.deepEqual(
    new Map(merged.items.map((item) => [item.variantId, item.quantity])),
    new Map([
      [duplicateVariant, '5'],
      [guestOnlyVariant, '4'],
      [unavailableVariant, '1'],
    ]),
  );
  const overStockLine = merged.items.find((item) => item.variantId === guestOnlyVariant);
  assert.equal(overStockLine?.availability.state, 'INSUFFICIENT_STOCK');
  assert.equal(overStockLine?.availability.availableQuantity, '1');
  assert.equal(
    merged.items.find((item) => item.variantId === unavailableVariant)?.availability.state,
    'VARIANT_INACTIVE',
  );

  const source = await Cart.findById(guestReadyToMerge.cartId).lean().exec();
  assert.equal(source?.state, 'MERGED');
  assert.equal(source?.version, guestReadyToMerge.version + 1);
  assert.equal(String(source?.mergedToUserId), customerA.id);
  assert.deepEqual(await readCartInventorySnapshot(variants), balanceBefore);

  const replay = new CartTestClient();
  replay.setCookie(GUEST_COOKIE, rawGuestToken);
  assert.equal((await replay.login(customerA.email)).response.status, 200);
  const replayRead = await replay.getCart();
  const replayedCart = (await replayRead.json()) as {
    version: number;
    items: Array<{ variantId: string; quantity: string }>;
  };
  assert.equal(replayedCart.version, merged.version);
  assert.deepEqual(
    new Map(replayedCart.items.map((item) => [item.variantId, item.quantity])),
    new Map([
      [duplicateVariant, '5'],
      [guestOnlyVariant, '4'],
      [unavailableVariant, '1'],
    ]),
  );

  const differentTarget = new CartTestClient();
  differentTarget.setCookie(GUEST_COOKIE, rawGuestToken);
  assert.equal((await differentTarget.login(customerB.email)).response.status, 200);
  const otherAccountRead = await differentTarget.getCart();
  const otherAccountCart = (await otherAccountRead.json()) as { cartId: string; items: unknown[] };
  assert.notEqual(otherAccountCart.cartId, merged.cartId);
  assert.deepEqual(otherAccountCart.items, []);

  await Cart.deleteOne({ _id: guestReadyToMerge.cartId }).exec();
  const staleGet = new CartTestClient();
  staleGet.setCookie(GUEST_COOKIE, rawGuestToken);
  const resetResponse = await staleGet.getCart();
  assert.equal(resetResponse.status, 200);
  const resetCart = (await resetResponse.json()) as {
    cartId: string;
    owner: string;
    items: unknown[];
    guestContext: unknown;
  };
  assert.equal(resetCart.owner, 'GUEST');
  assert.notEqual(resetCart.cartId, guestReadyToMerge.cartId);
  assert.deepEqual(resetCart.items, []);
  assert.deepEqual(resetCart.guestContext, { state: 'RESET', reason: 'PREVIOUS_CONTEXT_UNAVAILABLE' });
  assert.notEqual(staleGet.getCookie(GUEST_COOKIE), rawGuestToken);

  const staleMutation = new CartTestClient();
  staleMutation.setCookie(GUEST_COOKIE, rawGuestToken);
  const oldTokenWrite = await staleMutation.request(`/api/cart/items/${guestOnlyVariant}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: guestReadyToMerge.cartId,
    expectedVersion: guestReadyToMerge.version,
    quantity: '9',
  });
  assert.equal(oldTokenWrite.status, 410);

  const lateLoginA = new CartTestClient();
  lateLoginA.setCookie(GUEST_COOKIE, rawGuestToken);
  assert.equal((await lateLoginA.login(customerA.email)).response.status, 200);
  const aAfterOldToken = await lateLoginA.getCart();
  assert.equal(((await aAfterOldToken.json()) as { version: number }).version, merged.version);
  const lateLoginB = new CartTestClient();
  lateLoginB.setCookie(GUEST_COOKIE, rawGuestToken);
  assert.equal((await lateLoginB.login(customerB.email)).response.status, 200);
  const bAfterOldToken = await lateLoginB.getCart();
  assert.deepEqual(((await bAfterOldToken.json()) as { items: unknown[] }).items, []);
});

test('failed login retains guest context and int64 overflow aborts both cart writes', async () => {
  const [duplicateVariant] = variants;
  assert.ok(duplicateVariant);
  await setCartInventory(duplicateVariant, { onHand: BigInt(MAX_INT64), reserved: 0n });

  const failedLoginGuest = new CartTestClient();
  const guestRead = await failedLoginGuest.getCart();
  const guestCart = (await guestRead.json()) as { cartId: string; version: number };
  const token = failedLoginGuest.getCookie(GUEST_COOKIE);
  assert.ok(token);
  const added = await addItem(failedLoginGuest, guestCart, duplicateVariant, '2');
  assert.equal(added.status, 200);
  const beforeFailedLogin = (await added.json()) as {
    cartId: string;
    version: number;
    items: Array<{ quantity: string }>;
  };
  const badLogin = await failedLoginGuest.login(customerA.email, 'incorrect cart test password');
  assert.equal(badLogin.response.status, 401);
  assert.equal(failedLoginGuest.getCookie(GUEST_COOKIE), token);
  const retained = await failedLoginGuest.getCart();
  assert.equal(((await retained.json()) as { cartId: string }).cartId, beforeFailedLogin.cartId);
  assert.equal(
    (await Cart.findById(beforeFailedLogin.cartId).lean().exec())?.version,
    beforeFailedLogin.version,
  );

  const overflowCustomer = await createCartUser('CUSTOMER');
  const customer = new CartTestClient();
  assert.equal((await customer.login(overflowCustomer.email)).response.status, 200);
  const customerRead = await customer.getCart();
  const emptyCustomerCart = (await customerRead.json()) as { cartId: string; version: number };
  const customerLine = await addItem(customer, emptyCustomerCart, duplicateVariant, '1');
  assert.equal(customerLine.status, 200);
  const customerBefore = (await customerLine.json()) as { cartId: string; version: number };

  const overflowGuest = new CartTestClient();
  const overflowGuestRead = await overflowGuest.getCart();
  const overflowGuestCart = (await overflowGuestRead.json()) as { cartId: string; version: number };
  const maxLine = await addItem(overflowGuest, overflowGuestCart, duplicateVariant, MAX_INT64);
  assert.equal(maxLine.status, 200, JSON.stringify(await maxLine.clone().json()));
  const overflowBefore = (await maxLine.json()) as { cartId: string; version: number };
  const rawToken = overflowGuest.getCookie(GUEST_COOKIE);
  assert.ok(rawToken);

  const overflowLogin = await overflowGuest.login(overflowCustomer.email);
  assert.equal(overflowLogin.response.status, 409);
  assert.equal(overflowLogin.body.user, undefined);
  const guestSource = await Cart.findById(overflowBefore.cartId).lean().exec();
  const customerUnchanged = await Cart.findById(customerBefore.cartId).lean().exec();
  assert.equal(guestSource?.state, 'ACTIVE');
  assert.equal(guestSource?.version, overflowBefore.version);
  assert.equal(BigInt(String(guestSource?.items[0]?.quantity)), BigInt(MAX_INT64));
  assert.equal(customerUnchanged?.version, customerBefore.version);
  assert.equal(BigInt(String(customerUnchanged?.items[0]?.quantity)), 1n);
  assert.equal(overflowGuest.getCookie(GUEST_COOKIE), rawToken);
  assert.deepEqual(
    await InventoryBalance.countDocuments({ variantId: { $in: variants } }).exec(),
    variants.length,
  );
  assert.equal(await InventoryMovement.countDocuments({ variantId: { $in: variants } }).exec(), 0);
  assert.equal(createHash('sha256').update(rawToken).digest('hex').length, 64);
});
