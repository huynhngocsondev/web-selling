const checkoutTestDatabasePattern = /^webselling_auth_checkout_[a-z0-9_-]+_test$/;

const uriValue = process.env.MONGODB_TEST_URI?.trim();
const databaseName = process.env.AUTH_TEST_DATABASE?.trim();

if (!uriValue) {
  throw new Error('Checkout integration tests require an explicit MONGODB_TEST_URI.');
}
if (!databaseName || !checkoutTestDatabasePattern.test(databaseName)) {
  throw new Error('AUTH_TEST_DATABASE must name a disposable webselling_auth_checkout_*_test database.');
}
if (Buffer.byteLength(databaseName, 'utf8') > 63) {
  throw new Error('AUTH_TEST_DATABASE must not exceed MongoDB’s 63-byte database-name limit.');
}

let uri: URL;
try {
  uri = new URL(uriValue);
} catch {
  throw new Error('Checkout test MongoDB URI is invalid.');
}

if ((uri.protocol !== 'mongodb:' && uri.protocol !== 'mongodb+srv:') || !uri.hostname) {
  throw new Error('Checkout test MongoDB URI must use mongodb:// or mongodb+srv:// with a host.');
}

let uriDatabaseName: string;
try {
  uriDatabaseName = decodeURIComponent(uri.pathname.replace(/^\//, ''));
} catch {
  throw new Error('Checkout test MongoDB URI database path is invalid.');
}

if (
  uriDatabaseName !== databaseName ||
  !checkoutTestDatabasePattern.test(uriDatabaseName) ||
  Buffer.byteLength(uriDatabaseName, 'utf8') > 63
) {
  throw new Error('Checkout test MongoDB URI must target AUTH_TEST_DATABASE exactly.');
}

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = uriValue;
process.env.SESSION_SECRET ??= randomBytes(32).toString('base64url');
process.env.SESSION_STORE_ENCRYPTION_KEY ??= randomBytes(32).toString('base64url');
import { randomBytes } from 'node:crypto';
