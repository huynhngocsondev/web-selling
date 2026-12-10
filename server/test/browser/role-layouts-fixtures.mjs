import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { config } from '../../src/config.ts';
import { initializeAuthIndexes } from '../../src/auth/readiness.ts';
import { bootstrapInitialAdmin } from '../../src/auth/bootstrap-service.ts';

const TEST_DATABASE_PATTERN = /^webselling_auth_role_layouts_[a-z0-9_-]+_test$/;
const databaseName = process.env.AUTH_TEST_DATABASE;
const mode = process.argv[2];

function assertIsolatedTarget() {
  assert.ok(config.mongoUri, 'MONGODB_TEST_URI or local MONGODB_URI is required.');
  assert.ok(
    databaseName && TEST_DATABASE_PATTERN.test(databaseName),
    'AUTH_TEST_DATABASE must be a dedicated webselling_auth_role_layouts_*_test database.',
  );
  const uriDatabase = decodeURIComponent(new URL(config.mongoUri).pathname.slice(1));
  assert.equal(uriDatabase, databaseName, 'Resolved MongoDB URI must target AUTH_TEST_DATABASE exactly.');
}

assertIsolatedTarget();

if (mode !== 'seed-admin' && mode !== 'cleanup') {
  throw new Error('Usage: role-layouts-fixtures.mjs <seed-admin|cleanup>');
}

await mongoose.connect(config.mongoUri);
try {
  assert.equal(
    mongoose.connection.name,
    databaseName,
    'Refusing fixture operation outside AUTH_TEST_DATABASE.',
  );
  assert.match(mongoose.connection.name, TEST_DATABASE_PATTERN);

  if (mode === 'seed-admin') {
    const email = process.env.AUTH_SMOKE_ADMIN_EMAIL;
    const password = process.env.AUTH_SMOKE_ADMIN_PASSWORD;
    assert.ok(email?.endsWith('@example.test'), 'Use a test-only ADMIN email ending in @example.test.');
    assert.ok(password, 'Set a temporary AUTH_SMOKE_ADMIN_PASSWORD in the process environment.');
    const collections = await mongoose.connection.db.listCollections().toArray();
    const nonEmptyCollections = [];
    for (const collection of collections) {
      const count = await mongoose.connection.db.collection(collection.name).countDocuments();
      if (count > 0) nonEmptyCollections.push(collection.name);
    }
    assert.deepEqual(nonEmptyCollections, [], 'Refusing to seed ADMIN into a non-empty test database.');
    assert.equal(await initializeAuthIndexes(), true, 'Auth indexes must initialize before fixture seeding.');
    assert.equal(
      await bootstrapInitialAdmin({ email, displayName: 'ADMIN kiểm thử role layouts', password }),
      'created',
    );
    console.log('Isolated role-layouts ADMIN fixture created.');
  } else {
    await mongoose.connection.dropDatabase();
    console.log('Only the dedicated role-layouts _test database was removed.');
  }
} finally {
  await mongoose.disconnect();
}
