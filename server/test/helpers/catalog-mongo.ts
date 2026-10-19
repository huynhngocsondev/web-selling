import assert from 'node:assert/strict';
import mongoose from 'mongoose';

function assertCatalogTestDatabase(): void {
  assert.match(
    mongoose.connection.name,
    /^webselling_auth_[a-zA-Z0-9_-]+_test$/,
    'Refusing catalog test database operations outside webselling_auth_*_test.',
  );
}

export async function connectCatalogTestMongo(options: { transactions?: boolean } = {}): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  assert.ok(mongoUri, 'Catalog integration tests require the isolated test URI from setup-env.ts.');
  const uri = new URL(mongoUri);
  assert.match(decodeURIComponent(uri.pathname.slice(1)), /^webselling_auth_[a-zA-Z0-9_-]+_test$/);

  await mongoose.connect(mongoUri);
  assertCatalogTestDatabase();

  try {
    if (options.transactions) {
      const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
      assert.ok(hello?.setName || hello?.msg === 'isdbgrid', 'Transaction tests require a replica set or sharded cluster.');
    }
    await mongoose.connection.dropDatabase();
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
}

export async function clearCatalogTestMongo(): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  assertCatalogTestDatabase();
  try {
    await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
  }
}
