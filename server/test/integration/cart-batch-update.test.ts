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
import Cart from '../../src/models/Cart.ts';

interface CartResponse {
  owner: 'GUEST' | 'CUSTOMER';
  cartId: string;
  version: number;
  items: Array<{ variantId: string; quantity: string }>;
}

before(startCartApiTest);
after(stopCartApiTest);

test('cart batch PUT updates all existing lines once or changes none', async () => {
  const firstVariant = await createCartVariant();
  const secondVariant = await createCartVariant();
  await setCartInventory(firstVariant.variantId, { onHand: 10n });
  await setCartInventory(secondVariant.variantId, { onHand: 10n });

  const client = new CartTestClient();
  const empty = (await client.getCart().then((response) => response.json())) as CartResponse;
  const firstAdd = await client.request(`/api/cart/items/${firstVariant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: empty.cartId,
    expectedVersion: empty.version,
    quantity: '2',
  });
  assert.equal(firstAdd.status, 200);
  const firstCart = (await firstAdd.json()) as CartResponse;
  const secondAdd = await client.request(`/api/cart/items/${secondVariant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: firstCart.cartId,
    expectedVersion: firstCart.version,
    quantity: '1',
  });
  assert.equal(secondAdd.status, 200);
  const saved = (await secondAdd.json()) as CartResponse;
  const savedInventory = await readCartInventorySnapshot([firstVariant.variantId, secondVariant.variantId]);

  const update = () =>
    client.request('/api/cart/items', 'PUT', {
      expectedOwner: 'GUEST',
      expectedCartId: saved.cartId,
      expectedVersion: saved.version,
      items: [
        { variantId: firstVariant.variantId, quantity: '3' },
        { variantId: secondVariant.variantId, quantity: '2' },
      ],
    });
  const batch = await update();
  assert.equal(batch.status, 200, 'The batch endpoint must exist and accept the complete valid update.');
  const updated = (await batch.json()) as CartResponse;
  assert.equal(updated.version, saved.version + 1, 'A changed batch increments version once.');
  assert.deepEqual(
    new Map(updated.items.map((line) => [line.variantId, line.quantity])),
    new Map([
      [firstVariant.variantId, '3'],
      [secondVariant.variantId, '2'],
    ]),
  );
  assert.deepEqual(
    await readCartInventorySnapshot([firstVariant.variantId, secondVariant.variantId]),
    savedInventory,
  );

  const savedGuestDocument = await Cart.findById(updated.cartId).select('expiresAt').lean().exec();
  const noOp = await client.request('/api/cart/items', 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: updated.cartId,
    expectedVersion: updated.version,
    items: updated.items.map(({ variantId, quantity }) => ({ variantId, quantity })),
  });
  assert.equal(noOp.status, 200);
  const noOpCart = (await noOp.json()) as CartResponse;
  assert.equal(noOpCart.version, updated.version, 'An unchanged batch does not increment the cart version.');
  assert.equal(
    (await Cart.findById(updated.cartId).select('expiresAt').lean().exec())?.expiresAt?.getTime(),
    savedGuestDocument?.expiresAt?.getTime(),
    'An unchanged guest batch does not renew inactivity expiry.',
  );

  const staleVersion = await client.request('/api/cart/items', 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: updated.cartId,
    expectedVersion: saved.version,
    items: updated.items.map(({ variantId, quantity }) => ({ variantId, quantity })),
  });
  assert.equal(
    staleVersion.status,
    409,
    'A batch with a stale version conflicts even when values match current state.',
  );
  const staleContext = await client.request('/api/cart/items', 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: '65b000000000000000000099',
    expectedVersion: updated.version,
    items: [{ variantId: firstVariant.variantId, quantity: '4' }],
  });
  assert.equal(staleContext.status, 409, 'A batch with a different cart context is rejected.');
  const contextError = (await staleContext.json()) as { error?: { code?: string } };
  assert.equal(contextError.error?.code, 'CART_CONTEXT_CHANGED');
  const afterStale = (await client.getCart().then((response) => response.json())) as CartResponse;
  assert.equal(
    afterStale.version,
    updated.version,
    'Stale version/context failures preserve the winning cart version.',
  );
  assert.deepEqual(
    new Map(afterStale.items.map((line) => [line.variantId, line.quantity])),
    new Map([
      [firstVariant.variantId, '3'],
      [secondVariant.variantId, '2'],
    ]),
  );

  await setCartInventory(secondVariant.variantId, { onHand: 3n, reserved: 2n });
  const inventoryAtFailure = await readCartInventorySnapshot([
    firstVariant.variantId,
    secondVariant.variantId,
  ]);
  const invalidStockBatch = await client.request('/api/cart/items', 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: updated.cartId,
    expectedVersion: updated.version,
    items: [
      { variantId: firstVariant.variantId, quantity: '1' },
      { variantId: secondVariant.variantId, quantity: '3' },
    ],
  });
  assert.equal(invalidStockBatch.status, 409);
  const stockError = (await invalidStockBatch.json()) as {
    error?: { code?: string; details?: Record<string, unknown> };
  };
  assert.equal(stockError.error?.code, 'CART_STOCK_LIMIT');
  assert.equal(stockError.error?.details?.variantId, secondVariant.variantId);
  const afterStockError = (await client.getCart().then((response) => response.json())) as CartResponse;
  assert.equal(afterStockError.version, updated.version);
  assert.deepEqual(
    new Map(afterStockError.items.map((line) => [line.variantId, line.quantity])),
    new Map([
      [firstVariant.variantId, '3'],
      [secondVariant.variantId, '2'],
    ]),
    'A valid earlier row in a failed batch is not partially saved.',
  );
  assert.deepEqual(
    await readCartInventorySnapshot([firstVariant.variantId, secondVariant.variantId]),
    inventoryAtFailure,
  );

  const invalidInputBatch = await client.request('/api/cart/items', 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: afterStockError.cartId,
    expectedVersion: afterStockError.version,
    items: [
      { variantId: firstVariant.variantId, quantity: '1' },
      { variantId: secondVariant.variantId, quantity: '0' },
    ],
  });
  assert.equal(invalidInputBatch.status, 400);
  const afterInputError = (await client.getCart().then((response) => response.json())) as CartResponse;
  assert.equal(afterInputError.version, updated.version);
  assert.deepEqual(
    new Map(afterInputError.items.map((line) => [line.variantId, line.quantity])),
    new Map([
      [firstVariant.variantId, '3'],
      [secondVariant.variantId, '2'],
    ]),
  );

  await setCartInventory(secondVariant.variantId, { onHand: 10n });
  const racedUpdates = await Promise.all([
    client.request('/api/cart/items', 'PUT', {
      expectedOwner: 'GUEST',
      expectedCartId: afterInputError.cartId,
      expectedVersion: afterInputError.version,
      items: [
        { variantId: firstVariant.variantId, quantity: '4' },
        { variantId: secondVariant.variantId, quantity: '3' },
      ],
    }),
    client.request('/api/cart/items', 'PUT', {
      expectedOwner: 'GUEST',
      expectedCartId: afterInputError.cartId,
      expectedVersion: afterInputError.version,
      items: [
        { variantId: firstVariant.variantId, quantity: '5' },
        { variantId: secondVariant.variantId, quantity: '4' },
      ],
    }),
  ]);
  assert.deepEqual(racedUpdates.map((response) => response.status).sort(), [200, 409]);
  const raceWinner = (await client.getCart().then((response) => response.json())) as CartResponse;
  assert.equal(
    raceWinner.version,
    updated.version + 1,
    'One concurrent batch commits as one version transition.',
  );
  const winnerLines = new Map(raceWinner.items.map((line) => [line.variantId, line.quantity]));
  assert.ok(
    (winnerLines.get(firstVariant.variantId) === '4' && winnerLines.get(secondVariant.variantId) === '3') ||
      (winnerLines.get(firstVariant.variantId) === '5' && winnerLines.get(secondVariant.variantId) === '4'),
    'Both lines come from exactly one complete racing batch.',
  );
});

test('CUSTOMER batch writes resolve only the authenticated account cart', async () => {
  const variant = await createCartVariant();
  await setCartInventory(variant.variantId, { onHand: 10n });
  const customer = await createCartUser('CUSTOMER');
  const client = new CartTestClient();
  assert.equal((await client.login(customer.email)).response.status, 200);
  const empty = (await client.getCart().then((response) => response.json())) as CartResponse;
  const add = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: empty.cartId,
    expectedVersion: empty.version,
    quantity: '1',
  });
  assert.equal(add.status, 200);
  const saved = (await add.json()) as CartResponse;
  const batch = await client.request('/api/cart/items', 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: saved.cartId,
    expectedVersion: saved.version,
    items: [{ variantId: variant.variantId, quantity: '3' }],
  });
  assert.equal(batch.status, 200, 'CUSTOMER uses the same guarded batch route.');
  const updated = (await batch.json()) as CartResponse;
  assert.equal(updated.owner, 'CUSTOMER');
  assert.equal(updated.items.find((line) => line.variantId === variant.variantId)?.quantity, '3');
});
