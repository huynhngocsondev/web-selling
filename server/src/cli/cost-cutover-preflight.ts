import mongoose from 'mongoose';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Read-only cutover inventory. There is deliberately NO apply mode in this CLI. */
export function resolveCostPreflightTarget(input: { uri?: string; nodeEnv?: string; args: string[] }): {
  uri: string;
  databaseName: string;
} {
  if (input.args.length !== 1 || input.args[0] !== '--dry-run') {
    throw new Error('Only --dry-run is supported. This tool never migrates data.');
  }
  if (input.nodeEnv !== 'development' && input.nodeEnv !== 'test')
    throw new Error('Preflight requires development or guarded test mode.');
  const uri = input.uri?.trim();
  if (!uri) throw new Error('Set COST_PREFLIGHT_MONGODB_URI explicitly.');
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('Preflight MongoDB URI is invalid.');
  }
  if (
    parsed.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname.toLowerCase()) ||
    parsed.searchParams.get('replicaSet') !== 'rs0' ||
    parsed.username ||
    parsed.password ||
    parsed.searchParams.has('authSource')
  ) {
    throw new Error('Preflight requires unauthenticated loopback rs0 URI.');
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (
    input.nodeEnv === 'development'
      ? databaseName !== 'furniture_dev'
      : !/^webselling_auth_inventory_[a-z0-9_-]+_test$/.test(databaseName)
  ) {
    throw new Error('Preflight database is outside the approved read-only scope.');
  }
  return { uri, databaseName };
}

export interface CostCutoverPreflight {
  mode: 'DRY_RUN_ONLY';
  databaseName: string;
  balanceCount: number;
  onHandUnits: string;
  reservedUnits: string;
  unpricedPositiveSkuCount: number;
  unpricedSkus: string[];
  inconsistentCostSnapshots: number;
  currentCostBalanceCount: number;
  estimatedCostBalanceCount: number;
  costEventCount: number;
  businessEventCount: number;
  receiptCount: number;
  issueCount: number;
  movementCount: number;
  cannotApply: true;
}

export async function readCostCutoverPreflight(databaseName: string): Promise<CostCutoverPreflight> {
  const db = mongoose.connection.db;
  if (!db || mongoose.connection.name !== databaseName) throw new Error('Preflight connection mismatch.');
  const balances = await db
    .collection('inventorybalances')
    .find(
      {},
      {
        projection: { variantId: 1, onHand: 1, reserved: 1 },
      },
    )
    .toArray();
  const variants = await db
    .collection('variants')
    .find({}, { projection: { _id: 1, sku: 1 } })
    .toArray();
  const costs = await db
    .collection('inventorycostbalances')
    .find(
      {},
      {
        projection: {
          variantId: 1,
          onHandQuantitySnapshot: 1,
          costState: 1,
          onHandCostVnd: 1,
          costSource: 1,
        },
      },
    )
    .toArray();
  const skuById = new Map(variants.map((variant) => [String(variant._id), String(variant.sku)]));
  const costById = new Map(costs.map((cost) => [String(cost.variantId), cost]));
  let onHand = 0n;
  let reserved = 0n;
  let inconsistentCostSnapshots = 0;
  const unpricedSkus: string[] = [];
  for (const balance of balances) {
    const quantity = BigInt(String(balance.onHand));
    const held = BigInt(String(balance.reserved));
    onHand += quantity;
    reserved += held;
    const cost = costById.get(String(balance.variantId));
    if (
      quantity < 0n ||
      held < 0n ||
      held > quantity ||
      (cost &&
        (BigInt(String(cost.onHandQuantitySnapshot)) !== quantity ||
          (cost.costState === 'KNOWN' ? cost.onHandCostVnd == null : cost.onHandCostVnd != null)))
    ) {
      inconsistentCostSnapshots += 1;
    }
    if (quantity > 0n && (!cost || cost.costState !== 'KNOWN')) {
      unpricedSkus.push(skuById.get(String(balance.variantId)) ?? `UNKNOWN_VARIANT:${balance.variantId}`);
    }
  }
  unpricedSkus.sort((left, right) => left.localeCompare(right));
  const [costEventCount, businessEventCount, receiptCount, issueCount, movementCount] = await Promise.all([
    db.collection('inventorycostevents').countDocuments(),
    db.collection('businessevents').countDocuments(),
    db.collection('inventoryreceipts').countDocuments(),
    db.collection('inventoryissues').countDocuments(),
    db.collection('inventorymovements').countDocuments(),
  ]);
  return {
    mode: 'DRY_RUN_ONLY',
    databaseName,
    balanceCount: balances.length,
    onHandUnits: onHand.toString(),
    reservedUnits: reserved.toString(),
    unpricedPositiveSkuCount: unpricedSkus.length,
    unpricedSkus,
    inconsistentCostSnapshots,
    currentCostBalanceCount: costs.length,
    estimatedCostBalanceCount: costs.filter((cost) => cost.costSource === 'ESTIMATED').length,
    costEventCount,
    businessEventCount,
    receiptCount,
    issueCount,
    movementCount,
    cannotApply: true,
  };
}

async function main() {
  const target = resolveCostPreflightTarget({
    uri: process.env.COST_PREFLIGHT_MONGODB_URI,
    nodeEnv: process.env.NODE_ENV,
    args: process.argv.slice(2),
  });
  await mongoose.connect(target.uri, { autoIndex: false, autoCreate: false });
  try {
    const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
    if (mongoose.connection.name !== target.databaseName || hello?.setName !== 'rs0') {
      throw new Error('Preflight requires the exact rs0 target.');
    }
    console.log(JSON.stringify(await readCostCutoverPreflight(target.databaseName)));
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Preflight failed.');
    process.exitCode = 1;
  });
}
