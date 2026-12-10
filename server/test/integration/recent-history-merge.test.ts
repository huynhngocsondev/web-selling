import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import CustomerRecentlyViewed from '../../src/models/CustomerRecentlyViewed.js';
import Product from '../../src/models/Product.js';
import RecentlyViewedMergeAttempt from '../../src/models/RecentlyViewedMergeAttempt.js';
import { getCustomerRecentlyViewed } from '../../src/customer-products/recently-viewed-service.js';
import {
  getMergeAttemptForTests,
  setBeforeRecentHistoryMergeTransactionForTests,
} from '../../src/customer-products/recent-history-merge-service.js';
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
  setBeforeRecentHistoryMergeTransactionForTests(undefined);
  await cleanupCustomerProductsFixture(fixture);
  await stopCatalogApiTest();
});

function makeAttemptId(): string {
  return randomUUID();
}

test('merge acknowledgement echoes server owner and attempt; another account and changed payload are rejected', async () => {
  const [customerA, customerB] = fixture.customers;
  const [customerAId] = fixture.customerIds;
  const syncAttemptId = makeAttemptId();
  const payload = {
    syncAttemptId,
    targetCustomerId: customerAId,
    items: [{ productId: fixture.productIds.active, lastViewedAt: new Date().toISOString() }],
  };

  const firstResponse = await catalogApiRequest(
    '/api/customer/recently-viewed/merge',
    'POST',
    payload,
    customerA,
  );
  assert.equal(firstResponse.status, 200, await firstResponse.clone().text());
  const first = (await firstResponse.json()) as {
    syncAttemptId: string;
    targetCustomerId: string;
    items: Array<{ productId: string }>;
    version: number;
  };
  assert.equal(first.syncAttemptId, syncAttemptId);
  assert.equal(first.targetCustomerId, customerAId);
  assert.equal(first.items.length, 1);

  const replayResponse = await catalogApiRequest(
    '/api/customer/recently-viewed/merge',
    'POST',
    payload,
    customerA,
  );
  assert.equal(replayResponse.status, 200);
  const replay = (await replayResponse.json()) as typeof first;
  assert.equal(replay.syncAttemptId, first.syncAttemptId);
  assert.equal(replay.targetCustomerId, first.targetCustomerId);
  assert.equal(replay.version, first.version);
  assert.equal(
    (await CustomerRecentlyViewed.findOne({ customerId: customerAId }).lean().exec())?.items.length,
    1,
  );

  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed/merge', 'POST', payload, customerB)).status,
    409,
  );
  assert.equal(
    (
      await catalogApiRequest(
        '/api/customer/recently-viewed/merge',
        'POST',
        {
          ...payload,
          items: [{ productId: fixture.productIds.discontinued, lastViewedAt: new Date().toISOString() }],
        },
        customerA,
      )
    ).status,
    409,
  );
  assert.equal(await CustomerRecentlyViewed.countDocuments({ customerId: fixture.customerIds[1] }).exec(), 0);
});

test('owner binding survives failure before merge; A retries identical attempt while B cannot reuse it', async () => {
  const [customerA, customerB] = fixture.customers;
  const [customerAId] = fixture.customerIds;
  const syncAttemptId = makeAttemptId();
  const payload = {
    syncAttemptId,
    targetCustomerId: customerAId,
    items: [{ productId: fixture.productIds.active, lastViewedAt: new Date().toISOString() }],
  };
  const priorCount = await CustomerRecentlyViewed.countDocuments({ customerId: customerAId }).exec();
  setBeforeRecentHistoryMergeTransactionForTests(async () => {
    throw new Error('injected transaction preflight failure');
  });
  const failed = await catalogApiRequest('/api/customer/recently-viewed/merge', 'POST', payload, customerA);
  assert.equal(failed.status, 503);
  setBeforeRecentHistoryMergeTransactionForTests(undefined);

  const binding = await getMergeAttemptForTests(syncAttemptId);
  assert.equal(binding?.status, 'PENDING');
  assert.equal(String(binding?.customerId), customerAId);
  assert.equal(await CustomerRecentlyViewed.countDocuments({ customerId: customerAId }).exec(), priorCount);
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed/merge', 'POST', payload, customerB)).status,
    409,
  );

  const recovered = await catalogApiRequest(
    '/api/customer/recently-viewed/merge',
    'POST',
    payload,
    customerA,
  );
  assert.equal(recovered.status, 200);
  const receipt = await RecentlyViewedMergeAttempt.findOne({ syncAttemptId }).lean().exec();
  assert.equal(receipt?.status, 'COMPLETED');
  assert.equal(
    await CustomerRecentlyViewed.countDocuments({ customerId: customerAId }).exec(),
    priorCount + (priorCount ? 0 : 1),
  );
});

test('merge retains newer account timestamps, drops expired entries and caps the combined list at 20', async () => {
  const [, customerB] = fixture.customers;
  const [, customerBId] = fixture.customerIds;
  const now = new Date();
  const otherProducts = await Product.create(
    Array.from({ length: 24 }, (_, index) => ({
      name: `Merge fixture ${index}`,
      productCode: `MRG-${index}-${randomUUID().slice(0, 8)}`,
      slug: `merge-fixture-${index}-${randomUUID().slice(0, 8)}`,
      categoryId: fixture.categoryId,
      description: 'Merge test fixture',
      images: [],
      businessStatus: 'ACTIVE',
    })),
  );
  const ids = otherProducts.map((product) => String(product._id));
  const accountProducts = [...ids.slice(0, 2), ...ids.slice(20, 23)];
  await CustomerRecentlyViewed.create({
    customerId: customerBId,
    version: 1,
    items: accountProducts.map((productId) => ({
      productId,
      lastViewedAt: new Date(now.getTime() - 10_000),
    })),
  });
  const guestItems = ids.slice(0, 20).map((productId, index) => ({
    productId,
    lastViewedAt: new Date(now.getTime() - index * 1_000).toISOString(),
  }));
  guestItems[0]!.lastViewedAt = new Date(now.getTime() - 60_000).toISOString();
  guestItems[1]!.lastViewedAt = new Date(now.getTime() - 61_000).toISOString();
  guestItems[19]!.lastViewedAt = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1_000).toISOString();
  const response = await catalogApiRequest(
    '/api/customer/recently-viewed/merge',
    'POST',
    {
      syncAttemptId: makeAttemptId(),
      targetCustomerId: customerBId,
      items: guestItems,
    },
    customerB,
  );
  assert.equal(response.status, 200, await response.clone().text());
  const result = (await response.json()) as {
    items: Array<{ productId: string; lastViewedAt: string }>;
    version: number;
  };
  assert.equal(result.items.length, 20);
  assert.equal(new Set(result.items.map((item) => item.productId)).size, 20);
  for (const productId of accountProducts) {
    const kept = result.items.find((item) => item.productId === productId);
    assert.ok(kept);
    assert.ok(Date.parse(kept.lastViewedAt) >= now.getTime() - 10_000);
  }
  const finalHistory = await getCustomerRecentlyViewed(customerBId);
  assert.equal(finalHistory.items.length, 20);
  await Product.deleteMany({ _id: { $in: otherProducts.map((product) => product._id) } }).exec();
});

test('merge requires authenticated CUSTOMER and CSRF', async () => {
  const payload = { syncAttemptId: makeAttemptId(), targetCustomerId: fixture.customerIds[0], items: [] };
  assert.equal((await catalogApiRequest('/api/customer/recently-viewed/merge', 'POST', payload)).status, 401);
  assert.equal(
    (await catalogApiRequest('/api/customer/recently-viewed/merge', 'POST', payload, fixture.staff)).status,
    403,
  );
  assert.equal(
    (
      await catalogApiRequest('/api/customer/recently-viewed/merge', 'POST', payload, {
        ...fixture.customers[0],
        csrfToken: 'wrong',
      })
    ).status,
    403,
  );
});
