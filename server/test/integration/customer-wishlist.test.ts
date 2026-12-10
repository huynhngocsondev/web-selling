import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Cart from '../../src/models/Cart.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import Order from '../../src/models/Order.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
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

test('CUSTOMER can add, list, remove and re-add Wishlist items idempotently', async () => {
  const [customerA, customerB] = fixture.customers;
  const productId = fixture.productIds.active;
  const addUrl = `/api/customer/wishlist/${productId}`;

  assert.equal((await catalogApiRequest(addUrl, 'PUT', {}, customerA)).status, 200);
  assert.equal((await catalogApiRequest(addUrl, 'PUT', {}, customerA)).status, 200);
  assert.equal(await WishlistItem.countDocuments({ customerId: { $exists: true }, productId }).exec(), 1);

  const ownListResponse = await catalogApiRequest('/api/customer/wishlist', 'GET', undefined, customerA);
  assert.equal(ownListResponse.status, 200);
  const ownList = (await ownListResponse.json()) as {
    items: Array<{ productId: string; product: { id: string } | null }>;
    totalItems: number;
  };
  assert.equal(ownList.totalItems, 1);
  assert.equal(ownList.items[0]?.productId, productId);
  assert.equal(ownList.items[0]?.product?.id, productId);

  const otherList = (await (
    await catalogApiRequest('/api/customer/wishlist', 'GET', undefined, customerB)
  ).json()) as { items: unknown[]; totalItems: number };
  assert.equal(otherList.totalItems, 0);
  assert.equal(otherList.items.length, 0);

  assert.equal((await catalogApiRequest(addUrl, 'DELETE', undefined, customerA)).status, 200);
  assert.equal((await catalogApiRequest(addUrl, 'DELETE', undefined, customerA)).status, 200);
  assert.equal(await WishlistItem.countDocuments({ productId }).exec(), 0);
  assert.equal((await catalogApiRequest(addUrl, 'PUT', {}, customerA)).status, 200);
});

test('Wishlist only accepts public products and keeps public discontinued products unavailable', async () => {
  const [customer] = fixture.customers;
  assert.equal(
    (
      await catalogApiRequest(
        `/api/customer/wishlist/${fixture.productIds.discontinued}`,
        'PUT',
        {},
        customer,
      )
    ).status,
    200,
  );
  assert.equal(
    (await catalogApiRequest(`/api/customer/wishlist/${fixture.productIds.hidden}`, 'PUT', {}, customer))
      .status,
    404,
  );
  assert.equal((await catalogApiRequest('/api/customer/wishlist/invalid', 'PUT', {}, customer)).status, 400);

  const response = await catalogApiRequest('/api/customer/wishlist', 'GET', undefined, customer);
  const body = (await response.json()) as {
    items: Array<{
      product: { businessStatus: string; variants: Array<{ isActive: boolean }> } | null;
      unavailable: boolean;
    }>;
  };
  const discontinued = body.items.find((item) => item.product?.businessStatus === 'DISCONTINUED');
  assert.ok(discontinued);
  assert.equal(discontinued.unavailable, true);
});

test('Wishlist is CUSTOMER-only, requires CSRF for writes, and has no cart/order/stock side effects', async () => {
  const productId = fixture.productIds.active;
  assert.equal((await catalogApiRequest('/api/customer/wishlist')).status, 401);
  assert.equal(
    (await catalogApiRequest('/api/customer/wishlist', 'GET', undefined, fixture.staff)).status,
    403,
  );
  assert.equal(
    (
      await catalogApiRequest(
        `/api/customer/wishlist/${productId}`,
        'PUT',
        {},
        { ...fixture.customers[0], csrfToken: 'wrong' },
      )
    ).status,
    403,
  );
  assert.equal(
    (await catalogApiRequest(`/api/customer/wishlist/${productId}`, 'PUT', {}, fixture.staff)).status,
    403,
  );

  const before = {
    carts: await Cart.countDocuments({}).exec(),
    orders: await Order.countDocuments({}).exec(),
    reservations: await InventoryReservation.countDocuments({}).exec(),
    balances: await InventoryBalance.countDocuments({}).exec(),
  };
  assert.equal(
    (await catalogApiRequest(`/api/customer/wishlist/${productId}`, 'PUT', {}, fixture.customers[0])).status,
    200,
  );
  const afterCounts = {
    carts: await Cart.countDocuments({}).exec(),
    orders: await Order.countDocuments({}).exec(),
    reservations: await InventoryReservation.countDocuments({}).exec(),
    balances: await InventoryBalance.countDocuments({}).exec(),
  };
  assert.deepEqual(afterCounts, before);
});

test('Wishlist pagination returns bounded pages', async () => {
  const [customer] = fixture.customers;
  const first = await catalogApiRequest('/api/customer/wishlist?page=1&limit=1', 'GET', undefined, customer);
  assert.equal(first.status, 200);
  const body = (await first.json()) as { page: number; pageSize: number; totalPages: number };
  assert.equal(body.page, 1);
  assert.equal(body.pageSize, 1);
  assert.ok(body.totalPages >= 1);
});

test('Wishlist membership batches are owner-scoped and limited to 50 product IDs', async () => {
  const [customerA, customerB] = fixture.customers;
  const productId = fixture.productIds.active;
  await WishlistItem.deleteMany({
    customerId: { $in: fixture.customerIds },
    productId: { $in: [productId, fixture.productIds.discontinued] },
  }).exec();
  await catalogApiRequest(`/api/customer/wishlist/${productId}`, 'PUT', {}, customerA);
  const path = `/api/customer/wishlist/status?productIds=${productId},${fixture.productIds.discontinued}`;
  const [own, other] = await Promise.all([
    catalogApiRequest(path, 'GET', undefined, customerA),
    catalogApiRequest(path, 'GET', undefined, customerB),
  ]);
  assert.equal(own.status, 200);
  assert.deepEqual(((await own.json()) as { items: Array<{ productId: string; saved: boolean }> }).items, [
    { productId, saved: true },
    { productId: fixture.productIds.discontinued, saved: false },
  ]);
  assert.deepEqual(
    ((await other.json()) as { items: Array<{ productId: string; saved: boolean }> }).items.map(
      (item) => item.saved,
    ),
    [false, false],
  );
  assert.equal(
    (
      await catalogApiRequest(
        `/api/customer/wishlist/status?productIds=${Array(51).fill(productId).join(',')}`,
        'GET',
        undefined,
        customerA,
      )
    ).status,
    400,
  );
});

test('Wishlist entries persist beyond the Recently Viewed retention window', async () => {
  const [customer] = fixture.customers;
  const customerId = fixture.customerIds[0];
  const productId = fixture.productIds.active;
  const added = await catalogApiRequest(`/api/customer/wishlist/${productId}`, 'PUT', {}, customer);
  assert.equal(added.status, 200);
  const oldDate = new Date(Date.now() - 60 * 24 * 60 * 60 * 1_000);
  await WishlistItem.updateOne({ customerId, productId }, { $set: { createdAt: oldDate } }).exec();

  const response = await catalogApiRequest('/api/customer/wishlist', 'GET', undefined, customer);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { items: Array<{ productId: string }> };
  assert.ok(body.items.some((item) => item.productId === productId));
});
