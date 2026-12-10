import { randomBytes } from 'node:crypto';

const explicitTestUri = process.env.MONGODB_TEST_URI?.trim();
const sourceUri = explicitTestUri || process.env.MONGODB_URI?.trim();
if (!sourceUri) throw new Error('Cart tests require MONGODB_TEST_URI or a local MONGODB_URI.');

let uri: URL;
try {
  uri = new URL(sourceUri);
} catch {
  throw new Error('Cart test MongoDB URI is invalid.');
}

if ((uri.protocol !== 'mongodb:' && uri.protocol !== 'mongodb+srv:') || !uri.hostname) {
  throw new Error('Cart test URI must use mongodb:// or mongodb+srv:// with a host.');
}

const hostname = uri.hostname.replace(/^\[|\]$/g, '');
if (!explicitTestUri && !['localhost', '127.0.0.1', '::1'].includes(hostname)) {
  throw new Error('Deriving a cart test database from MONGODB_URI is permitted only for local MongoDB.');
}

if (explicitTestUri) {
  let sourceDatabase: string;
  try {
    sourceDatabase = decodeURIComponent(uri.pathname.replace(/^\//, ''));
  } catch {
    throw new Error('Cart test URI database path is invalid.');
  }
  if (!sourceDatabase.endsWith('_test')) {
    throw new Error('MONGODB_TEST_URI must point to an _test database before cart test isolation.');
  }
}

const cartTestDatabasePattern = /^webselling_auth_cart_[a-z0-9_-]+_test$/;
const requestedDatabase = process.env.AUTH_TEST_DATABASE?.trim();
if (
  requestedDatabase &&
  !cartTestDatabasePattern.test(requestedDatabase) &&
  !/^webselling_auth_[a-z0-9_-]+_test$/.test(requestedDatabase)
) {
  throw new Error('AUTH_TEST_DATABASE must be an isolated webselling_auth_*_test database.');
}

const databaseName =
  (requestedDatabase && cartTestDatabasePattern.test(requestedDatabase) ? requestedDatabase : undefined) ||
  `webselling_auth_cart_${process.pid}_${randomBytes(4).toString('hex')}_test`;
uri.pathname = `/${databaseName}`;

process.env.NODE_ENV = 'test';
process.env.AUTH_TEST_DATABASE = databaseName;
process.env.MONGODB_TEST_URI = uri.toString();
process.env.MONGODB_URI = uri.toString();
