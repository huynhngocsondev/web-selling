import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { initializeAuthIndexes } from '../../src/auth/readiness.ts';
import { bootstrapInitialAdmin } from '../../src/auth/bootstrap-service.ts';
import { initializeCatalogReadiness } from '../../src/catalog/readiness.ts';
import Category from '../../src/models/Category.ts';
import Product from '../../src/models/Product.ts';
import Variant from '../../src/models/Variant.ts';
import { connectInventoryTestMongo } from '../helpers/inventory-mongo.ts';

const email = process.env.AUTH_SMOKE_ADMIN_EMAIL;
const password = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
if (!email || !password)
  throw new Error('Set isolated AUTH_SMOKE_ADMIN_EMAIL and AUTH_SMOKE_ADMIN_PASSWORD.');

await connectInventoryTestMongo();
try {
  const databaseName = mongoose.connection.name;
  assert.equal(databaseName, process.env.AUTH_TEST_DATABASE);
  const database = mongoose.connection.db;
  assert.ok(database, 'Guarded catalog test database must be available.');
  for (const collection of await database.listCollections().toArray()) {
    assert.equal(
      await database.collection(collection.name).countDocuments(),
      0,
      'Refusing to seed a non-empty catalog _test database.',
    );
  }
  assert.equal(await initializeAuthIndexes(), true);
  assert.equal(await initializeCatalogReadiness().then((state) => state.indexesReady), true);
  await bootstrapInitialAdmin({ email, displayName: 'ADMIN catalog kiểm thử', password });

  const root = await Category.findOneAndUpdate(
    { name: 'Phòng khách', parentId: null },
    { $set: { isActive: true }, $setOnInsert: { childCount: 1, directProductCount: 0 } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  const leaf = await Category.findOneAndUpdate(
    { name: 'Sofa', parentId: root._id },
    { $set: { isActive: true }, $setOnInsert: { childCount: 0 } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  const product = await Product.findOneAndUpdate(
    { slug: 'sofa-kiem-thu-milano' },
    {
      $set: {
        name: 'Sofa kiểm thử Milano',
        productCode: 'SMOKE-SOFA-001',
        categoryId: leaf._id,
        description: 'Mô tả sản phẩm fixture để kiểm thử catalog.',
        images: [{ url: 'https://assets.example.invalid/sofa.webp', altText: 'Sofa kiểm thử màu xám' }],
        businessStatus: 'ACTIVE',
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  const discontinued = await Product.findOneAndUpdate(
    { slug: 'sofa-kiem-thu-ngung' },
    {
      $set: {
        name: 'Sofa kiểm thử ngừng kinh doanh',
        productCode: 'SMOKE-SOFA-002',
        categoryId: leaf._id,
        description: 'Sản phẩm fixture ngừng kinh doanh.',
        images: [],
        businessStatus: 'DISCONTINUED',
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  await Variant.findOneAndUpdate(
    { sku: 'SMOKE-SOFA-ACTIVE' },
    {
      $set: {
        productId: product._id,
        attributes: { material: 'Vải', color: 'Xám' },
        priceVnd: 10_500_000n,
        isActive: true,
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  await Variant.findOneAndUpdate(
    { sku: 'SMOKE-SOFA-INACTIVE' },
    {
      $set: {
        productId: product._id,
        attributes: { material: 'Da', color: 'Đen' },
        priceVnd: 8_500_000n,
        isActive: false,
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  await Variant.findOneAndUpdate(
    { sku: 'SMOKE-SOFA-OLD' },
    { $set: { productId: discontinued._id, attributes: { material: 'Gỗ' }, priceVnd: 0n, isActive: true } },
    { upsert: true, returnDocument: 'after' },
  );
  await Category.updateOne(
    { _id: root._id },
    { $set: { childCount: await Category.countDocuments({ parentId: root._id }), directProductCount: 0 } },
  );
  await Category.updateOne(
    { _id: leaf._id },
    {
      $set: {
        childCount: await Category.countDocuments({ parentId: leaf._id }),
        directProductCount: await Product.countDocuments({ categoryId: leaf._id }),
      },
    },
  );
  console.log('Isolated catalog browser fixture created.');
} finally {
  await mongoose.disconnect();
}
