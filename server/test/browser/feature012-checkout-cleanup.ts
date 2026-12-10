import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { clearCheckoutTestMongo, connectCheckoutTestMongo } from '../helpers/checkout-mongo.js';

const expectedDatabase = 'webselling_auth_checkout_browser_feature012_test';
const markerEmail = process.argv[2];
const markerVariant = process.argv[3];
if (
  process.env.NODE_ENV !== 'test' ||
  process.env.AUTH_TEST_DATABASE !== expectedDatabase ||
  process.env.MONGODB_TEST_URI !== `mongodb://127.0.0.1:27017/${expectedDatabase}?replicaSet=rs0` ||
  typeof markerEmail !== 'string' ||
  !/^checkout-admin-[a-f\d]{16}@example\.test$/.test(markerEmail) ||
  typeof markerVariant !== 'string' ||
  !/^[a-f\d]{24}$/.test(markerVariant)
) {
  throw new Error('Provide exact disposable checkout browser fixture markers and guarded _test URI.');
}
await connectCheckoutTestMongo();
try {
  const db = mongoose.connection.db;
  assert.ok(db);
  const [admin, variant] = await Promise.all([
    db.collection('users').findOne({ email: markerEmail, role: 'ADMIN' }),
    db.collection('variants').findOne({ _id: new mongoose.Types.ObjectId(markerVariant) }),
  ]);
  assert.ok(admin && variant, 'Refusing to remove a fixture with missing or mismatched markers.');
} finally {
  await mongoose.disconnect();
}
await clearCheckoutTestMongo();
console.log('Cleaned one guarded checkout browser _test fixture.');
