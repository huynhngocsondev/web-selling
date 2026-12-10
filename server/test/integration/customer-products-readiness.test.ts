import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import CustomerRecentlyViewed from '../../src/models/CustomerRecentlyViewed.js';
import RecentlyViewedMergeAttempt from '../../src/models/RecentlyViewedMergeAttempt.js';
import User from '../../src/models/User.js';
import WishlistItem from '../../src/models/WishlistItem.js';
import {
  customerProductsWriteUnavailable,
  getCustomerProductsReadiness,
  initializeCustomerProductsReadiness,
  resetCustomerProductsReadinessForTests,
} from '../../src/customer-products/readiness.js';
import {
  cleanupCustomerProductsFixture,
  createCustomerProductsFixture,
  type CustomerProductsFixture,
} from '../helpers/customer-products-fixtures.js';
import { startCatalogApiTest, stopCatalogApiTest } from '../helpers/catalog-api.js';

let fixture: CustomerProductsFixture;

before(async () => {
  resetCustomerProductsReadinessForTests();
  assert.equal(customerProductsWriteUnavailable(), true);
  await startCatalogApiTest();
  fixture = await createCustomerProductsFixture();
});

after(async () => {
  if (fixture) await cleanupCustomerProductsFixture(fixture);
  await stopCatalogApiTest();
  resetCustomerProductsReadinessForTests();
});

test('customer-products readiness creates required unique indexes and stays fail-closed until initialized', async () => {
  const readiness = await initializeCustomerProductsReadiness();
  assert.deepEqual(readiness, { indexesReady: true, transactionsSupported: true });
  assert.deepEqual(getCustomerProductsReadiness(), readiness);
  assert.equal(customerProductsWriteUnavailable(), false);

  const [wishlistIndexes, historyIndexes, attemptIndexes] = await Promise.all([
    WishlistItem.collection.indexes(),
    CustomerRecentlyViewed.collection.indexes(),
    RecentlyViewedMergeAttempt.collection.indexes(),
  ]);
  assert.ok(wishlistIndexes.some((index) => index.name === 'uniq_customer_wishlist_product' && index.unique));
  assert.ok(historyIndexes.some((index) => index.name === 'uniq_customer_recent_history' && index.unique));
  assert.ok(
    attemptIndexes.some((index) => index.name === 'uniq_recent_history_sync_attempt' && index.unique),
  );
});

test('Wishlist and sync-attempt unique identities reject duplicates', async () => {
  const [customer, anotherCustomer] = await User.find({ role: 'CUSTOMER' }).limit(2).exec();
  assert.ok(customer && anotherCustomer);
  const productId = (await import('../../src/models/Product.js')).default;
  const product = await productId.findOne().exec();
  assert.ok(product);

  await WishlistItem.create({ customerId: customer._id, productId: product._id });
  await assert.rejects(WishlistItem.create({ customerId: customer._id, productId: product._id }), {
    code: 11000,
  });
  await WishlistItem.create({ customerId: anotherCustomer._id, productId: product._id });

  await CustomerRecentlyViewed.create({ customerId: customer._id, items: [], version: 0 });
  await assert.rejects(CustomerRecentlyViewed.create({ customerId: customer._id, items: [], version: 0 }), {
    code: 11000,
  });

  const attempt = await RecentlyViewedMergeAttempt.create({
    syncAttemptId: 'fixture-attempt-global-unique',
    customerId: customer._id,
    payloadFingerprint: 'a'.repeat(64),
  });
  await assert.rejects(
    RecentlyViewedMergeAttempt.create({
      syncAttemptId: 'fixture-attempt-global-unique',
      customerId: anotherCustomer._id,
      payloadFingerprint: 'b'.repeat(64),
    }),
    { code: 11000 },
  );
  attempt.customerId = anotherCustomer._id;
  await attempt.save();
  assert.equal(
    String(
      (await RecentlyViewedMergeAttempt.findOne({ syncAttemptId: 'fixture-attempt-global-unique' }).exec())
        ?.customerId,
    ),
    String(customer._id),
  );
});
