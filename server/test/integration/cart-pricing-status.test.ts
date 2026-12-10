import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Category from '../../src/models/Category.js';
import Product from '../../src/models/Product.js';
import Variant from '../../src/models/Variant.js';
import {
  CartTestClient,
  createCartVariant,
  readCartInventorySnapshot,
  setCartInventory,
  startCartApiTest,
  stopCartApiTest,
} from '../helpers/cart-api.js';

let fixtureVariants: Array<{ productId: string; categoryId: string; variantId: string }> = [];

before(async () => {
  await startCartApiTest();
  fixtureVariants = await Promise.all([
    createCartVariant({ priceVnd: '100' }),
    createCartVariant({ priceVnd: '0' }),
    createCartVariant({ priceVnd: '50' }),
    createCartVariant({ priceVnd: '1000' }),
    createCartVariant({ priceVnd: '70' }),
    createCartVariant({ priceVnd: '80' }),
    createCartVariant({ priceVnd: '90' }),
    createCartVariant({ priceVnd: '110' }),
    createCartVariant({ priceVnd: '120' }),
  ]);
  const [priceChanged, , , shortage, , , , , invalidPrice] = fixtureVariants;
  assert.ok(priceChanged && shortage && invalidPrice);
  await setCartInventory(priceChanged.variantId, { onHand: 10n, reserved: 0n });
  await setCartInventory(shortage.variantId, { onHand: 10n, reserved: 0n });
  await setCartInventory(invalidPrice.variantId, { onHand: 5n, reserved: 0n });
});

after(async () => {
  await stopCartApiTest();
});

test('cart DTO resolves current price/status and preserves unavailable lines without inventory writes', async () => {
  const [
    priceChanged,
    zeroPrice,
    stockUnknown,
    shortage,
    inactive,
    discontinued,
    hiddenCategory,
    missingVariant,
    invalidPrice,
  ] = fixtureVariants;
  assert.ok(
    priceChanged &&
      zeroPrice &&
      stockUnknown &&
      shortage &&
      inactive &&
      discontinued &&
      hiddenCategory &&
      missingVariant &&
      invalidPrice,
  );
  const client = new CartTestClient();
  const initialResponse = await client.getCart();
  assert.equal(initialResponse.status, 200);
  let cart = (await initialResponse.json()) as { cartId: string; version: number };
  const hiddenProductName = (await Product.findById(hiddenCategory.productId).select('name').lean().exec())
    ?.name;
  assert.ok(hiddenProductName);

  for (const [fixture, quantity] of [
    [priceChanged, '2'],
    [zeroPrice, '3'],
    [stockUnknown, '2'],
    [shortage, '4'],
    [inactive, '1'],
    [discontinued, '1'],
    [hiddenCategory, '1'],
    [missingVariant, '1'],
    [invalidPrice, '1'],
  ] as const) {
    const added = await client.request(`/api/cart/items/${fixture.variantId}`, 'PUT', {
      expectedOwner: 'GUEST',
      expectedCartId: cart.cartId,
      expectedVersion: cart.version,
      quantity,
    });
    assert.equal(added.status, 200);
    cart = (await added.json()) as { cartId: string; version: number };
  }

  await setCartInventory(stockUnknown.variantId, {
    onHand: 0n,
    reserved: 0n,
    openingStatus: 'OPENING_PENDING',
  });
  await setCartInventory(shortage.variantId, { onHand: 1n, reserved: 0n });
  const inventoryBefore = await readCartInventorySnapshot(fixtureVariants.map((item) => item.variantId));

  await Variant.updateOne({ _id: priceChanged.variantId }, { $set: { priceVnd: 200n } }).exec();
  await Variant.updateOne({ _id: inactive.variantId }, { $set: { isActive: false } }).exec();
  await Product.updateOne(
    { _id: discontinued.productId },
    { $set: { businessStatus: 'DISCONTINUED' } },
  ).exec();
  await Product.updateOne({ _id: hiddenCategory.productId }, { $set: { name: 'Tên mới bị ẩn' } }).exec();
  await Category.updateOne({ _id: hiddenCategory.categoryId }, { $set: { isActive: false } }).exec();
  await Variant.deleteOne({ _id: missingVariant.variantId }).exec();
  const invalidPriceVariant = await Variant.findById(invalidPrice.variantId).select('_id').exec();
  assert.ok(invalidPriceVariant);
  await Variant.collection.updateOne({ _id: invalidPriceVariant._id }, { $unset: { priceVnd: 1 } });

  const response = await client.getCart();
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    items: Array<{
      variantId: string;
      quantity: string;
      unitPriceVnd: string | null;
      lineTotalVnd: string | null;
      priceAtAddVnd: string;
      availability: { state: string; availableQuantity: string | null };
      productName: string;
      image: { url: string; altText: string } | null;
      statusMessage: string | null;
      variantAttributeLabels?: Record<string, string>;
    }>;
    eligibleSubtotalVnd: string;
    excludedUnavailableCount: number;
  };
  const byVariant = new Map(body.items.map((item) => [item.variantId, item]));

  const currentPriceLine = byVariant.get(priceChanged.variantId);
  assert.equal(currentPriceLine?.unitPriceVnd, '200');
  assert.equal(currentPriceLine?.lineTotalVnd, '400');
  assert.equal(currentPriceLine?.priceAtAddVnd, '100');
  assert.deepEqual(currentPriceLine?.variantAttributeLabels, { material: 'Chất liệu', size: 'Kích thước' });

  const zeroPriceLine = byVariant.get(zeroPrice.variantId);
  assert.equal(zeroPriceLine?.unitPriceVnd, '0');
  assert.equal(zeroPriceLine?.lineTotalVnd, '0');

  const unknownStockLine = byVariant.get(stockUnknown.variantId);
  assert.equal(unknownStockLine?.availability.state, 'STOCK_NOT_INITIALIZED');
  assert.equal(unknownStockLine?.availability.availableQuantity, null);
  assert.equal(unknownStockLine?.unitPriceVnd, '50');

  const shortLine = byVariant.get(shortage.variantId);
  assert.equal(shortLine?.availability.state, 'INSUFFICIENT_STOCK');
  assert.equal(shortLine?.availability.availableQuantity, '1');
  assert.equal(shortLine?.quantity, '4');

  assert.equal(byVariant.get(inactive.variantId)?.availability.state, 'VARIANT_INACTIVE');
  assert.equal(byVariant.get(inactive.variantId)?.unitPriceVnd, null);
  assert.equal(byVariant.get(discontinued.variantId)?.availability.state, 'PRODUCT_DISCONTINUED');
  assert.equal(byVariant.get(discontinued.variantId)?.unitPriceVnd, null);
  const hiddenLine = byVariant.get(hiddenCategory.variantId);
  assert.equal(hiddenLine?.availability.state, 'CATEGORY_UNAVAILABLE');
  assert.equal(hiddenLine?.productName, hiddenProductName);
  assert.equal(hiddenLine?.image, null);
  assert.equal(byVariant.get(missingVariant.variantId)?.availability.state, 'VARIANT_MISSING');
  assert.equal(byVariant.get(missingVariant.variantId)?.unitPriceVnd, null);
  assert.deepEqual(byVariant.get(missingVariant.variantId)?.variantAttributeLabels, {
    material: 'Chất liệu',
    size: 'Kích thước',
  });
  const invalidPriceLine = byVariant.get(invalidPrice.variantId);
  assert.equal(invalidPriceLine?.unitPriceVnd, null);
  assert.equal(invalidPriceLine?.lineTotalVnd, null);
  assert.equal(invalidPriceLine?.availability.state, 'AVAILABLE');
  assert.equal(invalidPriceLine?.statusMessage, 'Giá hiện tại chưa khả dụng.');

  assert.equal(body.eligibleSubtotalVnd, '4500');
  assert.equal(body.excludedUnavailableCount, 5);
  assert.deepEqual(
    await readCartInventorySnapshot(fixtureVariants.map((item) => item.variantId)),
    inventoryBefore,
  );
});
