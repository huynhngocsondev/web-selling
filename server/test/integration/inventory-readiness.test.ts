import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import Variant from '../../src/models/Variant.js';
import { listInventoryBalances } from '../../src/inventory/inventory-service.js';
import {
  initializeInventoryReadiness,
  initializeInventoryReadinessForDemoSeed,
} from '../../src/inventory/readiness.js';
import { initializeCatalogReadiness } from '../../src/catalog/readiness.js';
import { createCategory, createProduct, createVariant } from '../../src/catalog/catalog-service.js';
import { clearInventoryTestMongo, connectInventoryTestMongo } from '../helpers/inventory-mongo.js';

test.before(async () => {
  await connectInventoryTestMongo();
  const database = mongoose.connection.db;
  assert.ok(database, 'Guarded inventory test database must be connected.');
  const collections = await database.listCollections().toArray();
  for (const collection of collections) {
    assert.equal(
      await database.collection(collection.name).countDocuments(),
      0,
      'Inventory integration tests require a newly generated, empty _test database.',
    );
  }
  const catalogReadiness = await initializeCatalogReadiness();
  assert.equal(catalogReadiness.indexesReady, true);
  assert.equal(catalogReadiness.transactionsSupported, true);
});

test.after(async () => {
  await clearInventoryTestMongo();
});

test('first inventory reads wait for initialization on a cold instance', async () => {
  const [first, concurrent] = await Promise.all([listInventoryBalances({}), listInventoryBalances({})]);
  assert.equal(first.totalItems, 0);
  assert.deepEqual(concurrent, first);
});

test('readiness backfills only pending balances and is idempotent on a live rs0 test database', async () => {
  const variantId = new Types.ObjectId();
  await Variant.create({
    _id: variantId,
    productId: new Types.ObjectId(),
    sku: 'INVENTORY-READINESS-LEGACY-01',
    priceVnd: 1_250_000n,
    attributes: { material: 'Gỗ' },
    isActive: true,
  });

  const firstReadiness = await initializeInventoryReadiness();
  assert.equal(firstReadiness.indexesReady, true);
  assert.equal(firstReadiness.transactionsSupported, true);

  const pending = await InventoryBalance.findOne({ variantId }).exec();
  assert.ok(pending);
  assert.equal(pending.openingStatus, 'OPENING_PENDING');
  assert.equal(pending.onHand, 0n);
  assert.equal(pending.reserved, 0n);
  assert.equal(await InventoryBalance.countDocuments({ variantId }), 1);

  const secondReadiness = await initializeInventoryReadiness();
  assert.equal(secondReadiness.indexesReady, true);
  assert.equal(secondReadiness.transactionsSupported, true);
  const unchanged = await InventoryBalance.findOne({ variantId }).orFail().exec();
  assert.equal(unchanged.updatedAt.getTime(), pending.updatedAt.getTime());
  assert.equal(await InventoryBalance.countDocuments({ variantId }), 1);
  assert.equal(await InventoryMovement.countDocuments({ variantId }), 0);
});

test('demo-seed readiness verifies transaction writes without backfilling legacy SKU balances', async () => {
  const variantId = new Types.ObjectId();
  await Variant.create({
    _id: variantId,
    productId: new Types.ObjectId(),
    sku: 'INVENTORY-SEED-READINESS-LEGACY-01',
    priceVnd: 950_000n,
    attributes: { material: 'Gỗ' },
    isActive: true,
  });

  const readiness = await initializeInventoryReadinessForDemoSeed();
  assert.equal(readiness.indexesReady, true);
  assert.equal(readiness.transactionsSupported, true);
  assert.equal(
    await InventoryBalance.countDocuments({ variantId }),
    0,
    'Seed readiness must not create or alter balances for non-demo legacy variants.',
  );
  assert.equal(await InventoryMovement.countDocuments({ variantId }), 0);
});

test('catalog Variant creation atomically creates its pending balance and rolls back on balance failure', async () => {
  const category = await createCategory({ name: 'Kho kiểm thử' });
  const product = await createProduct({
    name: 'Tủ kiểm thử',
    productCode: 'INVENTORY-ATOMIC-CATALOG',
    slug: 'tu-kiem-thu-kho',
    categoryId: category.id,
  });

  const created = await createVariant(product.id, {
    sku: 'INVENTORY-ATOMIC-01',
    priceVnd: '2500000',
    attributes: { material: 'Gỗ' },
  });
  const balance = await InventoryBalance.findOne({ variantId: created.id }).exec();
  assert.ok(balance);
  assert.equal(balance.openingStatus, 'OPENING_PENDING');
  assert.equal(balance.onHand, 0n);
  assert.equal(balance.reserved, 0n);

  const balancesBeforeFailure = await InventoryBalance.countDocuments();
  const originalCreate = InventoryBalance.create;
  InventoryBalance.create = (async () => {
    throw new Error('controlled inventory-balance insert failure');
  }) as typeof InventoryBalance.create;
  try {
    await assert.rejects(
      createVariant(product.id, {
        sku: 'INVENTORY-ATOMIC-ROLLBACK',
        priceVnd: '2600000',
      }),
      /controlled inventory-balance insert failure/,
    );
  } finally {
    InventoryBalance.create = originalCreate;
  }

  assert.equal(await Variant.countDocuments({ sku: 'INVENTORY-ATOMIC-ROLLBACK' }), 0);
  assert.equal(await InventoryBalance.countDocuments(), balancesBeforeFailure);
});
