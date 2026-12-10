import assert from 'node:assert/strict';
import net from 'node:net';
import mongoose from 'mongoose';
import { bootstrapInitialAdmin } from '../../src/auth/bootstrap-service.ts';
import { initializeAuthIndexes } from '../../src/auth/readiness.ts';
import { createCategory, createProduct } from '../../src/catalog/catalog-service.ts';
import { initializeCatalogReadiness } from '../../src/catalog/readiness.ts';
import Variant from '../../src/models/Variant.ts';
import { clearInventoryTestMongo, connectInventoryTestMongo } from '../helpers/inventory-mongo.ts';

const mode = process.argv[2];

async function assertInventoryApiStopped() {
  const port = Number(process.env.PORT);
  assert.ok(
    Number.isInteger(port) && port > 0 && port <= 65535,
    'Set PORT to the isolated inventory API port before cleanup.',
  );
  await new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error('Cannot verify that the isolated inventory API is stopped; refusing cleanup.'));
    }, 1500);
    socket.once('connect', () => {
      clearTimeout(timeout);
      socket.destroy();
      reject(new Error('Stop the isolated inventory API before cleaning its test database.'));
    });
    socket.once('error', (error) => {
      clearTimeout(timeout);
      if (error.code === 'ECONNREFUSED') resolve();
      else reject(new Error('Cannot verify that the isolated inventory API is stopped; refusing cleanup.'));
    });
  });
}

if (mode !== 'seed' && mode !== 'cleanup') {
  throw new Error('Usage: inventory-fixtures.mjs <seed|cleanup>');
}

if (mode === 'cleanup') {
  await assertInventoryApiStopped();
  await clearInventoryTestMongo();
  console.log('Only the validated inventory _test database was cleaned.');
} else {
  await connectInventoryTestMongo();
  try {
    const database = mongoose.connection.db;
    assert.ok(database, 'Validated inventory test database must be available.');
    const collections = await database.listCollections().toArray();
    for (const collection of collections) {
      const count = await database.collection(collection.name).countDocuments();
      assert.equal(count, 0, 'Refusing to seed a non-empty inventory test database.');
    }

    assert.equal(
      await initializeAuthIndexes(),
      true,
      'Auth indexes must initialize before inventory fixtures.',
    );
    assert.equal(
      await bootstrapInitialAdmin({
        email: process.env.AUTH_SMOKE_ADMIN_EMAIL,
        displayName: 'ADMIN kiểm thử kho',
        password: process.env.AUTH_SMOKE_ADMIN_PASSWORD,
      }),
      'created',
    );

    const readiness = await initializeCatalogReadiness();
    assert.equal(readiness.indexesReady, true, 'Catalog indexes must initialize before test fixtures.');
    assert.equal(
      readiness.transactionsSupported,
      true,
      'Inventory fixtures require a transaction-capable rs0 replica set.',
    );

    const category = await createCategory({ name: 'Phòng khách kiểm thử' });
    const product = await createProduct({
      name: 'Sofa kiểm thử kho',
      productCode: 'INVENTORY-TEST-SOFA',
      slug: 'sofa-kiem-thu-kho',
      categoryId: category.id,
    });
    await Variant.create({
      productId: product.id,
      sku: 'INVENTORY-TEST-SOFA-01',
      attributes: { material: 'Vải', color: 'Xám' },
      priceVnd: 12_500_000n,
      isActive: true,
    });
    console.log('Isolated inventory ADMIN and pre-inventory catalog fixtures created.');
  } finally {
    await mongoose.disconnect();
  }
}
