import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveCheckoutMongoTarget } from './checkout-mongo.js';

const integrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../integration');
const checkoutTestPattern =
  /^(?:checkout-.+|orders?-.+|order-payment-.+|order-deadline-compatibility|admin-order-.+|admin-financial-demo-seed|shipping-.+|catalog-variant-shipping-group|payment-boundary|return-evidence)\.test\.ts$/;
const testFiles = (await readdir(integrationDirectory))
  .filter((file) => checkoutTestPattern.test(file))
  .sort();
const serverDirectory = resolve(integrationDirectory, '../..');

if (testFiles.length === 0) {
  throw new Error('No checkout integration tests found. Refusing to report an empty suite as a pass.');
}

const explicitUri = process.env.MONGODB_TEST_URI?.trim();
if (!explicitUri) {
  throw new Error(
    'Checkout integration tests require an explicit MONGODB_TEST_URI; no application/dev URI fallback is allowed.',
  );
}
if (!process.env.AUTH_TEST_DATABASE?.trim()) {
  let baseUri: URL;
  try {
    baseUri = new URL(explicitUri);
  } catch {
    throw new Error('Checkout test MongoDB URI is invalid.');
  }
  if ((baseUri.protocol !== 'mongodb:' && baseUri.protocol !== 'mongodb+srv:') || !baseUri.hostname) {
    throw new Error('Checkout test MongoDB URI must use mongodb:// or mongodb+srv:// with a host.');
  }
  const configuredDatabase = decodeURIComponent(baseUri.pathname.replace(/^\//, ''));
  if (!configuredDatabase.endsWith('_test')) {
    throw new Error('MONGODB_TEST_URI must already name a disposable _test database.');
  }
  const generatedName = `webselling_auth_checkout_${process.pid}_${randomBytes(5).toString('hex')}_test`;
  baseUri.pathname = `/${generatedName}`;
  process.env.AUTH_TEST_DATABASE = generatedName;
  process.env.MONGODB_TEST_URI = baseUri.toString();
}

await import('./setup-checkout-env.js');
const baseTarget = resolveCheckoutMongoTarget();

let failures = 0;
for (const testFile of testFiles) {
  const databaseName = `webselling_auth_checkout_${process.pid}_${randomBytes(5).toString('hex')}_test`;
  console.log(`Checkout integration test target: ${databaseName}`);
  const uri = new URL(baseTarget.uri);
  uri.pathname = `/${databaseName}`;

  const childEnvironment = { ...process.env };
  delete childEnvironment.MONGODB_URI;
  childEnvironment.AUTH_TEST_DATABASE = databaseName;
  childEnvironment.MONGODB_TEST_URI = uri.toString();

  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './test/helpers/setup-checkout-env.ts',
      '--test',
      `./test/integration/${testFile}`,
    ],
    {
      cwd: serverDirectory,
      env: childEnvironment,
      stdio: 'inherit',
    },
  );

  if (result.error) {
    console.error(`Could not start checkout integration test ${testFile}: ${result.error.message}`);
    failures += 1;
  } else if (result.status !== 0) {
    failures += 1;
  }
}

if (failures > 0) {
  process.exitCode = 1;
}
