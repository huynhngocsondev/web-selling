import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { config } from '../../src/config.js';
import { createApp } from '../../src/app.js';
import { initializeAuthIndexes } from '../../src/auth/readiness.js';
import { closeSessionStore, initializeSession } from '../../src/auth/session.js';
import { initializeCatalogReadiness } from '../../src/catalog/readiness.js';
import { initializeInventoryReadiness } from '../../src/inventory/readiness.js';
import { initializeCartReadiness } from '../../src/cart/readiness.js';
import { initializeOrderReadiness } from '../../src/orders/readiness.js';
import { initializeShippingReadiness } from '../../src/shipping/readiness.js';
import { connectCheckoutTestMongo } from '../helpers/checkout-mongo.js';

const databaseName = 'webselling_auth_checkout_browser_feature012_test';
const markerEmail = process.argv[2];
const markerVariant = process.argv[3];
if (process.env.NODE_ENV !== 'test' || process.env.FEATURE_012_COST_STOCK_TEST !== 'YES' ||
    process.env.AUTH_TEST_DATABASE !== databaseName ||
    process.env.MONGODB_TEST_URI !== `mongodb://127.0.0.1:27017/${databaseName}?replicaSet=rs0` ||
    process.env.CLIENT_ORIGIN !== 'http://localhost:5174' ||
    process.env.FEATURE_012_BROWSER_TEST_PORT !== '3101' ||
    !/^checkout-admin-[a-f\d]{16}@example\.test$/.test(markerEmail ?? '') ||
    !/^[a-f\d]{24}$/.test(markerVariant ?? '')) {
  throw new Error('Resume requires exact disposable browser fixture markers and guarded _test config.');
}
await connectCheckoutTestMongo();
const database = mongoose.connection.db;
assert.ok(database);
const [admin, variant] = await Promise.all([
  database.collection('users').findOne({ email: markerEmail, role: 'ADMIN' }),
  database.collection('variants').findOne({ _id: new mongoose.Types.ObjectId(markerVariant) }),
]);
assert.ok(admin && variant, 'The guarded fixture markers no longer match.');
assert.equal(await initializeAuthIndexes(), true);
assert.equal(await initializeSession(), true);
assert.equal((await initializeCatalogReadiness()).indexesReady, true);
assert.equal((await initializeInventoryReadiness()).indexesReady, true);
assert.equal((await initializeCartReadiness()).indexesReady, true);
assert.equal((await initializeOrderReadiness()).indexesReady, true);
assert.equal((await initializeShippingReadiness()).indexesReady, true);
const server = createServer(createApp(config.clientOrigin));
await new Promise<void>((resolve, reject) => {
  server.once('error', reject);
  server.listen(3101, '127.0.0.1', resolve);
});
console.log('FEATURE012_CHECKOUT_BROWSER_RESUMED on guarded _test; no seed or cleanup.');
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeSessionStore();
  await mongoose.disconnect();
  process.exit(0);
}
process.once('SIGINT', () => { void close(); });
process.once('SIGTERM', () => { void close(); });
