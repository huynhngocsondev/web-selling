import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Cart from '../../src/models/Cart.js';
import CustomerRecentlyViewed from '../../src/models/CustomerRecentlyViewed.js';
import { getCustomerRecentlyViewed } from '../../src/customer-products/recently-viewed-service.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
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

test('CUSTOMER view recording deduplicates and returns current newest-first history', async () => {
  const [customerA, customerB] = fixture.customers;
  const a = fixture.productIds.active;
  const b = fixture.productIds.discontinued;
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed/view', 'POST', { productId: a }, customerA))
      .status,
    200,
  );
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed/view', 'POST', { productId: b }, customerA))
      .status,
    200,
  );
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed/view', 'POST', { productId: a }, customerA))
      .status,
    200,
  );

  const ownResponse = await catalogApiRequest('/api/customer/recently-viewed', 'GET', undefined, customerA);
  assert.equal(ownResponse.status, 200);
  const own = (await ownResponse.json()) as {
    items: Array<{ productId: string; product: { id: string } | null }>;
    version: number;
  };
  assert.equal(own.items.length, 2);
  assert.equal(new Set(own.items.map((item) => item.productId)).size, 2);
  assert.equal(own.items[0]?.productId, a);
  assert.equal(own.items[0]?.product?.id, a);
  assert.ok(own.version >= 2);

  const other = (await (
    await catalogApiRequest('/api/customer/recently-viewed', 'GET', undefined, customerB)
  ).json()) as { items: unknown[]; version: number };
  assert.deepEqual(other.items, []);
  assert.equal(other.version, 0);
});

test('CUSTOMER can remove one viewed item and clear only their own history', async () => {
  const [customerA, customerB] = fixture.customers;
  const a = fixture.productIds.active;
  await catalogApiRequest('/api/customer/recently-viewed/view', 'POST', { productId: a }, customerA);
  assert.equal(
    (await catalogApiRequest(`/api/customer/recently-viewed/${a}`, 'DELETE', undefined, customerA)).status,
    200,
  );
  assert.equal(
    (await catalogApiRequest(`/api/customer/recently-viewed/${a}`, 'DELETE', undefined, customerA)).status,
    200,
  );
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed/view', 'POST', { productId: a }, customerA))
      .status,
    200,
  );
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed', 'DELETE', undefined, customerA)).status,
    200,
  );
  const own = (await (
    await catalogApiRequest('/api/customer/recently-viewed', 'GET', undefined, customerA)
  ).json()) as { items: unknown[] };
  assert.deepEqual(own.items, []);
  const other = (await (
    await catalogApiRequest('/api/customer/recently-viewed', 'GET', undefined, customerB)
  ).json()) as { items: unknown[] };
  assert.deepEqual(other.items, []);
});

test('concurrent account views preserve both products without creating duplicate entries', async () => {
  const [customer] = fixture.customers;
  const productIds = [fixture.productIds.active, fixture.productIds.discontinued];
  const responses = await Promise.all(
    productIds.map((productId) =>
      catalogApiRequest('/api/customer/recently-viewed/view', 'POST', { productId }, customer),
    ),
  );
  assert.deepEqual(
    responses.map((response) => response.status),
    [200, 200],
  );
  const result = (await (
    await catalogApiRequest('/api/customer/recently-viewed', 'GET', undefined, customer)
  ).json()) as {
    items: Array<{ productId: string }>;
  };
  assert.deepEqual(new Set(result.items.map((item) => item.productId)), new Set(productIds));
  assert.equal(new Set(result.items.map((item) => item.productId)).size, 2);
});

test('Recently Viewed is CUSTOMER-only and CSRF-protected, with no cart/order/stock side effects', async () => {
  const productId = fixture.productIds.active;
  assert.equal((await catalogApiRequest('/api/customer/recently-viewed')).status, 401);
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed', 'GET', undefined, fixture.staff)).status,
    403,
  );
  assert.equal(
    (
      await catalogApiRequest(
        '/api/customer/recently-viewed/view',
        'POST',
        { productId },
        { ...fixture.customers[0], csrfToken: 'wrong' },
      )
    ).status,
    403,
  );
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed/view', 'POST', { productId }, fixture.staff))
      .status,
    403,
  );

  const before = {
    carts: await Cart.countDocuments({}).exec(),
    orders: await Order.countDocuments({}).exec(),
    reservations: await InventoryReservation.countDocuments({}).exec(),
    balances: await InventoryBalance.countDocuments({}).exec(),
    movements: await InventoryMovement.countDocuments({}).exec(),
  };
  assert.equal(
    (
      await catalogApiRequest(
        '/api/customer/recently-viewed/view',
        'POST',
        { productId },
        fixture.customers[0],
      )
    ).status,
    200,
  );
  const afterCounts = {
    carts: await Cart.countDocuments({}).exec(),
    orders: await Order.countDocuments({}).exec(),
    reservations: await InventoryReservation.countDocuments({}).exec(),
    balances: await InventoryBalance.countDocuments({}).exec(),
    movements: await InventoryMovement.countDocuments({}).exec(),
  };
  assert.deepEqual(afterCounts, before);
});

test('account history keeps the exact 30-day boundary and removes older entries at read time', async () => {
  const customerId = fixture.customerIds[1];
  const now = new Date();
  const boundary = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1_000);
  await CustomerRecentlyViewed.create({
    customerId,
    version: 4,
    items: [
      { productId: fixture.productIds.active, lastViewedAt: boundary },
      { productId: fixture.productIds.discontinued, lastViewedAt: new Date(boundary.getTime() - 1) },
    ],
  });
  const result = await getCustomerRecentlyViewed(customerId, now);
  assert.deepEqual(
    result.items.map((item) => item.productId),
    [fixture.productIds.active],
  );
  assert.ok(result.version > 4);
});
