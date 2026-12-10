import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const files = [
  'customer-products-readiness.test.ts',
  'customer-wishlist.test.ts',
  'customer-recently-viewed.test.ts',
  'recent-history-merge.test.ts',
  'saved-product-visibility.test.ts',
];
const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const uriValue = process.env.MONGODB_TEST_URI?.trim();
const configuredDatabase = process.env.AUTH_TEST_DATABASE?.trim();
if (!uriValue || !configuredDatabase)
  throw new Error('Customer-products integration requires MONGODB_TEST_URI and AUTH_TEST_DATABASE.');

let baseUri: URL;
try {
  baseUri = new URL(uriValue);
} catch {
  throw new Error('Customer-products test MongoDB URI is invalid.');
}
const host = baseUri.hostname.replace(/^\[|\]$/g, '');
const uriDatabase = decodeURIComponent(baseUri.pathname.replace(/^\//, ''));
if (
  !['mongodb:', 'mongodb+srv:'].includes(baseUri.protocol) ||
  !['127.0.0.1', 'localhost', '::1'].includes(host) ||
  uriDatabase !== configuredDatabase ||
  !configuredDatabase.startsWith('webselling_auth_') ||
  !configuredDatabase.endsWith('_test') ||
  baseUri.searchParams.get('replicaSet') !== 'rs0'
) {
  throw new Error(
    'Customer-products tests require the matching disposable loopback rs0 AUTH_TEST_DATABASE ending in _test.',
  );
}

let failures = 0;
for (const file of files) {
  const databaseName = `webselling_auth_inventory_cp_${process.pid}_${randomBytes(5).toString('hex')}_test`;
  const uri = new URL(baseUri);
  uri.pathname = `/${databaseName}`;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--import', './test/helpers/setup-env.ts', '--test', `./test/integration/${file}`],
    {
      cwd: serverDirectory,
      env: { ...process.env, AUTH_TEST_DATABASE: databaseName, MONGODB_TEST_URI: uri.toString() },
      stdio: 'inherit',
    },
  );
  if (result.error || result.status !== 0) failures += 1;
}
if (failures > 0) process.exitCode = 1;
