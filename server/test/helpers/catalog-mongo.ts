import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { clearInventoryTestMongo, connectInventoryTestMongo } from './inventory-mongo.js';

export async function connectCatalogTestMongo(options: { transactions?: boolean } = {}): Promise<void> {
  try {
    await connectInventoryTestMongo();
    if (options.transactions && mongoose.connection.readyState !== 1) {
      throw new Error('Catalog transaction tests require the guarded rs0 test connection.');
    }
    const database = mongoose.connection.db;
    assert.ok(database, 'Guarded catalog test database must be connected.');
    for (const collection of await database.listCollections().toArray()) {
      assert.equal(
        await database.collection(collection.name).countDocuments(),
        0,
        'Refusing to run catalog tests against a non-empty per-process _test database.',
      );
    }
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
}

export async function clearCatalogTestMongo(): Promise<void> {
  await clearInventoryTestMongo();
}
