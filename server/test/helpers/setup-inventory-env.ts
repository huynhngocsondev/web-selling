import { randomBytes } from 'node:crypto';

const sourceUri = process.env.MONGODB_TEST_URI?.trim() || process.env.MONGODB_URI?.trim();
if (!sourceUri) throw new Error('Inventory integration tests require the isolated URI from setup-env.ts.');

let uri: URL;
try {
  uri = new URL(sourceUri);
} catch {
  throw new Error('Inventory integration test URI is invalid.');
}

if (uri.protocol !== 'mongodb:' && uri.protocol !== 'mongodb+srv:') {
  throw new Error('Inventory integration test URI must use mongodb:// or mongodb+srv://.');
}

const databaseName = `webselling_auth_inventory_${process.pid}_${randomBytes(4).toString('hex')}_test`;
uri.pathname = `/${databaseName}`;
process.env.AUTH_TEST_DATABASE = databaseName;
process.env.MONGODB_TEST_URI = uri.toString();
process.env.MONGODB_URI = uri.toString();
