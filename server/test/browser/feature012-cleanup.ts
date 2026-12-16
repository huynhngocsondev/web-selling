import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { clearInventoryTestMongo } from '../helpers/inventory-mongo.js';

// Manual cleanup of this browser fixture only. No application database is eligible.
const markerEmail = process.argv[2];
if (
  process.env.NODE_ENV !== 'test' ||
  typeof markerEmail !== 'string' ||
  !/^inventory-admin-[a-f\d]{16}@example\.test$/.test(markerEmail)
) {
  throw new Error('Provide the exact disposable browser fixture ADMIN email.');
}
const base = 'mongodb://127.0.0.1:27017/admin?replicaSet=rs0';
await mongoose.connect(base, { autoIndex: false, autoCreate: false });
const matches: string[] = [];
try {
  const db = mongoose.connection.db;
  assert.ok(db);
  const hello = await db.admin().command({ hello: 1 });
  assert.equal(hello.setName, 'rs0');
  assert.equal(hello.isWritablePrimary, true);
  const names = (await db.admin().listDatabases()).databases
    .map((entry) => entry.name)
    .filter((name) => /^webselling_auth_inventory_[a-z0-9_-]+_test$/.test(name));
  for (const name of names) {
    const target = mongoose.connection.getClient().db(name);
    const [user, variant] = await Promise.all([
      target.collection('users').findOne({ email: markerEmail, role: 'ADMIN' }, { projection: { _id: 1 } }),
      target.collection('variants').findOne({ sku: 'BROWSER-FEATURE012-SKU' }, { projection: { _id: 1 } }),
    ]);
    if (user && variant) matches.push(name);
  }
} finally {
  await mongoose.disconnect();
}
assert.equal(matches.length, 1, 'Refusing to clean zero or multiple browser fixtures.');
process.env.AUTH_TEST_DATABASE = matches[0]!;
process.env.MONGODB_TEST_URI = `mongodb://127.0.0.1:27017/${matches[0]}?replicaSet=rs0`;
await clearInventoryTestMongo();
console.log('Cleaned one guarded browser _test fixture.');
