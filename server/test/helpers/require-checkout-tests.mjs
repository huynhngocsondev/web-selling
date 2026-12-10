import { readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const integrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../integration');
const checkoutTestPattern =
  /^(?:checkout-.+|orders?-.+|order-payment-.+|order-deadline-compatibility|admin-order-.+|shipping-.+|catalog-variant-shipping-group|payment-boundary)\.test\.ts$/;
const testFiles = (await readdir(integrationDirectory)).filter((file) => checkoutTestPattern.test(file));

if (testFiles.length === 0) {
  console.error(
    'No checkout integration tests found. Add at least one matching *.test.ts file before running this command.',
  );
  process.exitCode = 1;
}
