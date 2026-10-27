import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Cart from '../../src/models/Cart.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import { cartWriteUnavailable, getCartReadiness } from '../../src/cart/readiness.js';
import { getInventoryReadiness } from '../../src/inventory/readiness.js';
import { startCartApiTest, stopCartApiTest } from '../helpers/cart-api.js';

before(async () => {
  await startCartApiTest();
});

after(async () => {
  await stopCartApiTest();
});

test('cart and inventory readiness initializes indexes without creating cart or stock records', async () => {
  assert.deepEqual(getCartReadiness(), { indexesReady: true, transactionsSupported: true });
  assert.deepEqual(getInventoryReadiness(), { indexesReady: true, transactionsSupported: true });
  assert.equal(cartWriteUnavailable(false), false);
  assert.equal(cartWriteUnavailable(true), false);
  assert.equal(await Cart.countDocuments({}).exec(), 0);
  assert.equal(await InventoryBalance.countDocuments({}).exec(), 0);
  assert.equal(await InventoryMovement.countDocuments({}).exec(), 0);
});
