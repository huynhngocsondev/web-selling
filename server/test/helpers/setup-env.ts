import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: resolve(serverDirectory, '.env') });

const explicitTestUri = process.env.MONGODB_TEST_URI?.trim();
const sourceUri = explicitTestUri || process.env.MONGODB_URI?.trim();
if (!sourceUri) {
  throw new Error('Auth tests require MONGODB_TEST_URI or a local MONGODB_URI in server/.env.');
}

let uri: URL;
try {
  uri = new URL(sourceUri);
} catch {
  throw new Error('Auth test MongoDB URI is not a valid MongoDB URI.');
}

if (uri.protocol !== 'mongodb:' && uri.protocol !== 'mongodb+srv:') {
  throw new Error('Auth test MongoDB URI must use mongodb:// or mongodb+srv://.');
}

const hostname = uri.hostname.replace(/^\[|\]$/g, '');
if (!explicitTestUri && !['localhost', '127.0.0.1', '::1'].includes(hostname)) {
  throw new Error(
    'Deriving a test database from MONGODB_URI is permitted only for local MongoDB. Set MONGODB_TEST_URI explicitly for another test server.',
  );
}

const configuredDatabase = decodeURIComponent(uri.pathname.replace(/^\//, ''));
if (explicitTestUri && !configuredDatabase.endsWith('_test')) {
  throw new Error('MONGODB_TEST_URI database name must end in _test.');
}

const requestedTestDatabase = process.env.AUTH_TEST_DATABASE?.trim();
if (requestedTestDatabase && !/^webselling_auth_[a-z0-9_-]+_test$/.test(requestedTestDatabase)) {
  throw new Error('AUTH_TEST_DATABASE must use the isolated webselling_auth_*_test naming pattern.');
}

const testDatabaseName =
  requestedTestDatabase ||
  (explicitTestUri
    ? `${configuredDatabase}_${process.pid}_${randomBytes(4).toString('hex')}_test`
    : `webselling_auth_${process.pid}_${randomBytes(4).toString('hex')}_test`);
uri.pathname = `/${testDatabaseName}`;

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = uri.toString();
process.env.SESSION_SECRET ??= randomBytes(32).toString('base64url');
process.env.SESSION_STORE_ENCRYPTION_KEY ??= randomBytes(32).toString('base64url');
