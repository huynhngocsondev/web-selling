import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import CustomerRecentlyViewed from '../../src/models/CustomerRecentlyViewed.js';
import Product from '../../src/models/Product.js';
import WishlistItem from '../../src/models/WishlistItem.js';
import {
  cleanupCustomerProductsFixture,
  createCustomerProductsFixture,
  type CustomerProductsFixture,
} from '../helpers/customer-products-fixtures.js';
import { catalogApiRequest, startCatalogApiTest, stopCatalogApiTest } from '../helpers/catalog-api.js';

let fixture: CustomerProductsFixture;

before(async () => {
  await startCatalogApiTest();
  fixture = await createCustomerProductsFixture();
});

after(async () => {
  await cleanupCustomerProductsFixture(fixture);
  await stopCatalogApiTest();
});

test('saved list projections hide inactive-category products and mark public discontinued products unavailable', async () => {
  const [customer] = fixture.customers;
  const customerId = fixture.customerIds[0];
  const hiddenProductId = fixture.productIds.hidden;
  const discontinuedProductId = fixture.productIds.discontinued;
  await WishlistItem.create({ customerId, productId: hiddenProductId });
  await CustomerRecentlyViewed.create({
    customerId,
    items: [
      { productId: hiddenProductId, lastViewedAt: new Date() },
      { productId: discontinuedProductId, lastViewedAt: new Date(Date.now() - 1_000) },
    ],
    version: 1,
  });

  const wishlist = (await (
    await catalogApiRequest('/api/customer/wishlist', 'GET', undefined, customer)
  ).json()) as {
    items: Array<{
      productId: string;
      product: { name: string; businessStatus: string } | null;
      unavailable: boolean;
    }>;
  };
  const hiddenWishlist = wishlist.items.find((item) => item.productId === hiddenProductId);
  assert.ok(hiddenWishlist);
  assert.equal(hiddenWishlist.product, null);
  assert.equal(hiddenWishlist.unavailable, true);

  const recent = (await (
    await catalogApiRequest('/api/customer/recently-viewed', 'GET', undefined, customer)
  ).json()) as {
    items: Array<{
      productId: string;
      product: { name: string; businessStatus: string } | null;
      unavailable: boolean;
    }>;
  };
  const hiddenRecent = recent.items.find((item) => item.productId === hiddenProductId);
  assert.ok(hiddenRecent);
  assert.equal(hiddenRecent.product, null);
  assert.equal(hiddenRecent.unavailable, true);
  const discontinued = recent.items.find((item) => item.productId === discontinuedProductId);
  assert.ok(discontinued?.product);
  assert.equal(discontinued.product.businessStatus, 'DISCONTINUED');
  assert.equal(discontinued.unavailable, true);
  assert.doesNotMatch(JSON.stringify({ wishlist, recent }), /hidden product/i);
});

test('deleted product reference does not leak old catalog data and stays removable', async () => {
  const [customer] = fixture.customers;
  const customerId = fixture.customerIds[0];
  const product = await Product.findById(fixture.productIds.active).exec();
  assert.ok(product);
  await WishlistItem.create({ customerId, productId: product._id });
  await Product.deleteOne({ _id: product._id }).exec();

  const result = (await (
    await catalogApiRequest('/api/customer/wishlist', 'GET', undefined, customer)
  ).json()) as {
    items: Array<{ productId: string; product: unknown; unavailable: boolean }>;
  };
  const item = result.items.find((entry) => entry.productId === fixture.productIds.active);
  assert.ok(item);
  assert.equal(item.product, null);
  assert.equal(item.unavailable, true);
  assert.equal(
    (
      await catalogApiRequest(
        `/api/customer/wishlist/${fixture.productIds.active}`,
        'DELETE',
        undefined,
        customer,
      )
    ).status,
    200,
  );
});
