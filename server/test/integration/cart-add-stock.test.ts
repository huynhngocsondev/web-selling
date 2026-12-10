import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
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

interface CartResponse {
  cartId: string;
  version: number;
  items: Array<{
    variantId: string;
    quantity: string;
    availability: { availableQuantity: string | null; state: string };
  }>;
}

before(startCartApiTest);
after(stopCartApiTest);

test('add/increase stock gate rejects over-limit quantities, but keeps reduce/remove and CAS behavior', async () => {
  const variant = await createCartVariant();
  await setCartInventory(variant.variantId, { onHand: 8n, reserved: 3n });
  const client = new CartTestClient();
  const initial = await client.getCart();
  assert.equal(initial.status, 200);
  const empty = (await initial.json()) as CartResponse;
  const inventoryBefore = await readCartInventorySnapshot([variant.variantId]);

  const added = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: empty.cartId,
    expectedVersion: empty.version,
    quantity: '3',
  });
  assert.equal(added.status, 200);
  const afterAdd = (await added.json()) as CartResponse;
  assert.equal(afterAdd.items.find((line) => line.variantId === variant.variantId)?.quantity, '3');

  const overLimit = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: afterAdd.cartId,
    expectedVersion: afterAdd.version,
    quantity: '6',
  });
  assert.equal(overLimit.status, 409, 'target quantity six exceeds current available quantity five');
  const stockError = (await overLimit.json()) as {
    error?: { code?: string; details?: Record<string, unknown> };
  };
  assert.equal(stockError.error?.code, 'CART_STOCK_LIMIT');
  assert.deepEqual(stockError.error?.details, {
    variantId: variant.variantId,
    currentAvailableQuantity: '5',
    quantityInCart: '3',
    requestedAdditionalQuantity: '3',
    maximumAdditionalQuantity: '2',
  });

  const unchangedResponse = await client.getCart();
  assert.equal(unchangedResponse.status, 200);
  const unchanged = (await unchangedResponse.json()) as CartResponse;
  assert.equal(unchanged.version, afterAdd.version);
  assert.equal(unchanged.items.find((line) => line.variantId === variant.variantId)?.quantity, '3');
  assert.deepEqual(await readCartInventorySnapshot([variant.variantId]), inventoryBefore);

  await setCartInventory(variant.variantId, { onHand: 4n, reserved: 3n });
  const reducedResponse = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: unchanged.cartId,
    expectedVersion: unchanged.version,
    quantity: '2',
  });
  assert.equal(
    reducedResponse.status,
    200,
    'a reduction remains allowed even when it is still above available stock',
  );
  const reduced = (await reducedResponse.json()) as CartResponse;
  assert.equal(reduced.items.find((line) => line.variantId === variant.variantId)?.quantity, '2');
  assert.equal(
    reduced.items.find((line) => line.variantId === variant.variantId)?.availability.state,
    'INSUFFICIENT_STOCK',
  );

  const increaseAfterDrop = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: reduced.cartId,
    expectedVersion: reduced.version,
    quantity: '3',
  });
  assert.equal(increaseAfterDrop.status, 409);
  const remainsReducedResponse = await client.getCart();
  const remainsReduced = (await remainsReducedResponse.json()) as CartResponse;
  assert.equal(remainsReduced.items.find((line) => line.variantId === variant.variantId)?.quantity, '2');

  const noStockVariant = await createCartVariant();
  await setCartInventory(noStockVariant.variantId, { onHand: 5n, reserved: 4n });
  const beforeNewOverLimitResponse = await client.getCart();
  const beforeNewOverLimit = (await beforeNewOverLimitResponse.json()) as CartResponse;
  const noStockInventory = await readCartInventorySnapshot([noStockVariant.variantId]);
  const newOverLimit = await client.request(`/api/cart/items/${noStockVariant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: beforeNewOverLimit.cartId,
    expectedVersion: beforeNewOverLimit.version,
    quantity: '2',
  });
  assert.equal(newOverLimit.status, 409);
  const newOverLimitError = (await newOverLimit.json()) as {
    error?: { code?: string; details?: Record<string, unknown> };
  };
  assert.equal(newOverLimitError.error?.code, 'CART_STOCK_LIMIT');
  assert.equal(newOverLimitError.error?.details?.quantityInCart, '0');
  assert.equal(newOverLimitError.error?.details?.maximumAdditionalQuantity, '1');
  const afterNewOverLimit = (await client.getCart().then((response) => response.json())) as CartResponse;
  assert.equal(afterNewOverLimit.version, beforeNewOverLimit.version);
  assert.equal(
    afterNewOverLimit.items.some((line) => line.variantId === noStockVariant.variantId),
    false,
  );
  assert.deepEqual(await readCartInventorySnapshot([noStockVariant.variantId]), noStockInventory);

  await setCartInventory(variant.variantId, { onHand: 8n, reserved: 3n });
  const concurrent = await Promise.all(
    ['4', '4'].map((quantity) =>
      client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
        expectedOwner: 'GUEST',
        expectedCartId: remainsReduced.cartId,
        expectedVersion: remainsReduced.version,
        quantity,
      }),
    ),
  );
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 409]);
  const finalResponse = await client.getCart();
  const finalCart = (await finalResponse.json()) as CartResponse;
  assert.equal(finalCart.items.find((line) => line.variantId === variant.variantId)?.quantity, '4');

  const pendingVariant = await createCartVariant();
  await setCartInventory(pendingVariant.variantId, {
    onHand: 0n,
    reserved: 0n,
    openingStatus: 'OPENING_PENDING',
  });
  const beforePending = (await client.getCart().then((response) => response.json())) as CartResponse;
  const pendingWrite = await client.request(`/api/cart/items/${pendingVariant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: beforePending.cartId,
    expectedVersion: beforePending.version,
    quantity: '1',
  });
  assert.equal(pendingWrite.status, 409);
  const pendingError = (await pendingWrite.json()) as {
    error?: { code?: string; details?: Record<string, unknown> };
  };
  assert.equal(pendingError.error?.code, 'CART_STOCK_UNAVAILABLE');
  assert.equal(pendingError.error?.details?.currentAvailableQuantity, null);
  assert.equal(pendingError.error?.details?.maximumAdditionalQuantity, null);

  await Variant.updateOne({ _id: variant.variantId }, { $set: { isActive: false } }).exec();
  const decreaseUnavailable = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: finalCart.cartId,
    expectedVersion: finalCart.version,
    quantity: '3',
  });
  assert.equal(
    decreaseUnavailable.status,
    200,
    'decreasing an existing line remains possible after catalog deactivation',
  );
  const decreasedUnavailable = (await decreaseUnavailable.json()) as CartResponse;
  const blockedUnavailableIncrease = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'GUEST',
    expectedCartId: decreasedUnavailable.cartId,
    expectedVersion: decreasedUnavailable.version,
    quantity: '4',
  });
  assert.equal(blockedUnavailableIncrease.status, 409);
  const afterBlockedUnavailableIncrease = (await client
    .getCart()
    .then((response) => response.json())) as CartResponse;
  assert.equal(
    afterBlockedUnavailableIncrease.items.find((line) => line.variantId === variant.variantId)?.quantity,
    '3',
  );
  const removeUnavailable = await client.request(
    `/api/cart/items/${variant.variantId}`,
    'DELETE',
    {
      expectedOwner: 'GUEST',
      expectedCartId: afterBlockedUnavailableIncrease.cartId,
      expectedVersion: afterBlockedUnavailableIncrease.version,
    },
    true,
  );
  assert.equal(removeUnavailable.status, 200, 'removal remains available after catalog deactivation');
});

test('CUSTOMER add/increase uses the same current availability rule and rejects stale same-version writes', async () => {
  const variant = await createCartVariant();
  await setCartInventory(variant.variantId, { onHand: 6n, reserved: 2n });
  const customer = await createCartUser('CUSTOMER');
  const client = new CartTestClient();
  const login = await client.login(customer.email);
  assert.equal(login.response.status, 200);
  const empty = (await client.getCart().then((response) => response.json())) as CartResponse;
  const add = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: empty.cartId,
    expectedVersion: empty.version,
    quantity: '3',
  });
  assert.equal(add.status, 200);
  const added = (await add.json()) as CartResponse;
  const over = await client.request(`/api/cart/items/${variant.variantId}`, 'PUT', {
    expectedOwner: 'CUSTOMER',
    expectedCartId: added.cartId,
    expectedVersion: added.version,
    quantity: '5',
  });
  assert.equal(over.status, 409);
  const unchanged = (await client.getCart().then((response) => response.json())) as CartResponse;
  assert.equal(unchanged.version, added.version);
  assert.equal(unchanged.items.find((line) => line.variantId === variant.variantId)?.quantity, '3');
});
