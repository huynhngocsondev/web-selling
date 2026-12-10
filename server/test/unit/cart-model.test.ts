import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import Cart from '../../src/models/Cart.js';

const userId = new Types.ObjectId();
const variantId = new Types.ObjectId();
const guestItem = {
  variantId,
  quantity: 2n,
  skuSnapshot: 'SOFA-OAK-2S',
  productNameSnapshot: 'Sofa gỗ sồi',
  productSlugSnapshot: 'sofa-go-soi',
  variantAttributesSnapshot: { material: 'Gỗ sồi' },
  priceAtAddVnd: 0n,
};

test('cart model accepts valid guest, customer and merged guest ownership states', async () => {
  await assert.doesNotReject(() =>
    new Cart({
      ownerType: 'GUEST',
      guestTokenHash: 'a'.repeat(64),
      state: 'ACTIVE',
      expiresAt: new Date(Date.now() + 60_000),
      version: 0,
      items: [guestItem],
    }).validate(),
  );

  await assert.doesNotReject(() =>
    new Cart({
      ownerType: 'CUSTOMER',
      userId,
      state: 'ACTIVE',
      version: 0,
      items: [],
    }).validate(),
  );

  await assert.doesNotReject(() =>
    new Cart({
      ownerType: 'GUEST',
      guestTokenHash: 'b'.repeat(64),
      state: 'MERGED',
      expiresAt: new Date(Date.now() + 60_000),
      mergedToUserId: userId,
      mergedAt: new Date(),
      version: 1,
      items: [],
    }).validate(),
  );
});

test('cart model enforces exclusive owner fields and merge metadata', async () => {
  const invalid = [
    new Cart({ ownerType: 'GUEST', state: 'ACTIVE', expiresAt: new Date(), items: [] }),
    new Cart({
      ownerType: 'GUEST',
      userId,
      guestTokenHash: 'c'.repeat(64),
      state: 'ACTIVE',
      expiresAt: new Date(),
      items: [],
    }),
    new Cart({ ownerType: 'CUSTOMER', userId, guestTokenHash: 'd'.repeat(64), state: 'ACTIVE', items: [] }),
    new Cart({ ownerType: 'CUSTOMER', userId, state: 'EXPIRED', items: [] }),
    new Cart({
      ownerType: 'GUEST',
      guestTokenHash: 'e'.repeat(64),
      state: 'MERGED',
      expiresAt: new Date(),
      items: [],
    }),
  ];
  for (const cart of invalid) await assert.rejects(cart.validate());
});

test('cart model rejects duplicate variant lines and more than 100 distinct lines', async () => {
  const duplicate = new Cart({
    ownerType: 'CUSTOMER',
    userId,
    state: 'ACTIVE',
    items: [guestItem, guestItem],
  });
  await assert.rejects(duplicate.validate());

  const overLimit = new Cart({
    ownerType: 'CUSTOMER',
    userId,
    state: 'ACTIVE',
    items: Array.from({ length: 101 }, (_, index) => ({
      ...guestItem,
      variantId: new Types.ObjectId(index.toString(16).padStart(24, '0')),
    })),
  });
  await assert.rejects(overLimit.validate());
});

test('cart model enforces the guest/customer owner indexes and guest-only TTL index', () => {
  const indexes = Cart.schema.indexes();
  assert.ok(
    indexes.some(
      ([keys, options]) =>
        keys.userId === 1 &&
        options.unique === true &&
        options.name === 'uniq_customer_cart_owner' &&
        JSON.stringify(options.partialFilterExpression) ===
          JSON.stringify({ ownerType: 'CUSTOMER', state: 'ACTIVE' }),
    ),
  );
  assert.ok(
    indexes.some(
      ([keys, options]) =>
        keys.guestTokenHash === 1 &&
        options.unique === true &&
        options.name === 'uniq_guest_cart_token_hash' &&
        JSON.stringify(options.partialFilterExpression) === JSON.stringify({ ownerType: 'GUEST' }),
    ),
  );
  assert.ok(indexes.some(([keys, options]) => keys.expiresAt === 1 && options.expireAfterSeconds === 0));
});
