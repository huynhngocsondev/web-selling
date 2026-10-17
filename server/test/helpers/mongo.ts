import assert from 'node:assert/strict';
import mongoose from 'mongoose';

function assertTestDatabaseName(): void {
  const databaseName = mongoose.connection.name;
  assert.ok(databaseName.endsWith('_test'), 'Refusing destructive test cleanup outside an _test database.');
}

export async function connectTestMongo(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI;
  assert.ok(mongoUri, 'Test setup must provide an isolated MONGODB_URI.');

  const parsedUri = new URL(mongoUri);
  assert.ok(decodeURIComponent(parsedUri.pathname.replace(/^\//, '')).endsWith('_test'));

  await mongoose.connect(mongoUri);
  assertTestDatabaseName();
  await mongoose.connection.dropDatabase();
}

export async function clearTestMongo(): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  assertTestDatabaseName();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
