import { resolveCostRuntimeMode } from '../inventory/cost-runtime-gate.js';

/**
 * Legacy demo/display seeds create receipts without a priced purchase approval.
 * Once the Feature 012 COD runtime is open they must fail closed; only an ADMIN
 * priced workflow may write cost on the enabled database.
 */
export function assertLegacyUnpricedReceiptSeedAllowed(uri: string | undefined): void {
  if (!uri) throw new Error('Legacy inventory seed requires an explicit MongoDB URI.');
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('Legacy inventory seed URI is invalid.');
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  const mode = resolveCostRuntimeMode({
    nodeEnv: process.env.NODE_ENV,
    devFlag: process.env.FEATURE_012_COST_STOCK_DEV,
    testFlag: process.env.FEATURE_012_COST_STOCK_TEST,
    databaseName,
    host: parsed.hostname,
    port: parsed.port || undefined,
    authTestDatabase: process.env.AUTH_TEST_DATABASE,
  });
  if (mode !== 'DISABLED') {
    throw new Error(
      'Legacy unpriced PURCHASE seed is blocked while the Feature 012 cost runtime is enabled. Use the ADMIN priced workflow on the enabled database.',
    );
  }
}
