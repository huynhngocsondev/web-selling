import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import mongoose, { Types } from 'mongoose';
import { connectCheckoutTestMongo, clearCheckoutTestMongo } from '../helpers/checkout-mongo.js';

const database = 'webselling_auth_checkout_report_benchmark_test';
const uri = `mongodb://127.0.0.1:27017/${database}?replicaSet=rs0`;
if (
  process.env.NODE_ENV !== 'test' ||
  process.env.AUTH_TEST_DATABASE !== database ||
  process.env.MONGODB_TEST_URI !== uri
) {
  throw new Error('Report benchmark only runs against its exact disposable _test database.');
}
process.env.FEATURE_012_COST_STOCK_TEST = 'YES';

const levels = [1_000, 10_000, 50_000];
const warmups = 2;
const reportRuns = 10;
const missingRuns = 5;
const effectiveAt = new Date('2030-01-02T12:00:00.000Z');
const query = {
  from: '2030-01-02',
  to: '2030-01-02',
  scope: 'UNCLASSIFIED',
  groupBy: 'sku',
  q: 'TEST_ONLY-SKU',
  page: '1',
  limit: '10',
};
const missingQuery = {
  from: query.from,
  to: query.to,
  scope: query.scope,
  q: query.q,
  page: query.page,
  limit: query.limit,
};

function percentile(sorted: number[], fraction: number): number {
  return Number(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)]!.toFixed(2));
}

function isBudgetError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    error.status === 422 &&
    'code' in error &&
    error.code === 'REPORT_SOURCE_TOO_LARGE'
  );
}

await connectCheckoutTestMongo();
let seeded = false;
try {
  const db = mongoose.connection.db;
  assert.ok(db);
  for (const collection of await db.listCollections().toArray()) {
    assert.equal(
      await db.collection(collection.name).countDocuments(),
      0,
      'Refusing to benchmark over existing data.',
    );
  }
  const [
    { default: BusinessEvent },
    { readBusinessReport, readMissingCostOrders, MAX_REPORT_SOURCE_EVENTS },
  ] = await Promise.all([
    import('../../src/models/BusinessEvent.js'),
    import('../../src/reports/business-report-service.js'),
  ]);
  const productId = new Types.ObjectId();
  const categoryId = new Types.ObjectId();
  const variantId = new Types.ObjectId();

  await BusinessEvent.init();
  for (const sourceRows of levels) {
    assert.equal(sourceRows % 2, 0);
    for (const collection of await db.listCollections().toArray()) {
      await db.collection(collection.name).deleteMany({});
    }
    seeded = true;
    const pairs = sourceRows / 2;
    const rows = Array.from({ length: pairs }, (_, index) => {
      const orderId = new Types.ObjectId();
      const itemId = new Types.ObjectId();
      const base = {
        sourceType: 'TEST_ONLY_REPORT_BENCHMARK',
        sourceId: orderId,
        sourceLineId: itemId,
        orderId,
        orderItemId: itemId,
        variantId,
        productIdSnapshot: productId,
        categoryIdSnapshot: categoryId,
        skuSnapshot: 'TEST_ONLY-SKU',
        productNameSnapshot: 'TEST_ONLY product',
        categoryNameSnapshot: 'TEST_ONLY category',
        quantity: 1n,
        costState: 'KNOWN' as const,
        scope: 'UNCLASSIFIED' as const,
        effectiveAt,
      };
      return [
        {
          ...base,
          sourceKey: `benchmark:${sourceRows}:sale:${index}`,
          kind: 'SALE' as const,
          amountVnd: 1_000n,
        },
        {
          ...base,
          sourceKey: `benchmark:${sourceRows}:cogs:${index}`,
          kind: 'COGS' as const,
          amountVnd: 400n,
        },
      ];
    }).flat();
    for (let offset = 0; offset < rows.length; offset += 5_000) {
      await BusinessEvent.insertMany(rows.slice(offset, offset + 5_000), { ordered: true });
    }

    const reportTimes: number[] = [];
    for (let iteration = 0; iteration < warmups + reportRuns; iteration++) {
      const started = performance.now();
      const report = await readBusinessReport(query);
      const elapsed = performance.now() - started;
      assert.equal(report.summary.allGoodsRevenueVnd, String(pairs * 1_000));
      assert.equal(report.summary.knownCostGrossProfitVnd, String(pairs * 600));
      assert.equal(report.items.length, 1);
      if (iteration >= warmups) reportTimes.push(elapsed);
    }
    reportTimes.sort((a, b) => a - b);

    const missingTimes: number[] = [];
    for (let iteration = 0; iteration < warmups + missingRuns; iteration++) {
      const started = performance.now();
      const missing = await readMissingCostOrders(missingQuery);
      const elapsed = performance.now() - started;
      assert.equal(missing.totalItems, 0);
      if (iteration >= warmups) missingTimes.push(elapsed);
    }
    missingTimes.sort((a, b) => a - b);

    const explain = await db
      .collection('businessevents')
      .find({
        effectiveAt: {
          $gte: new Date('2030-01-01T17:00:00.000Z'),
          $lt: new Date('2030-01-02T17:00:00.000Z'),
        },
        kind: { $in: ['SALE', 'COGS'] },
      })
      .sort({ effectiveAt: 1, _id: 1 })
      .explain('executionStats');
    const planText = JSON.stringify(explain.queryPlanner?.winningPlan ?? {});
    assert.match(planText, /business_event_report_date_id_kind/, 'Report date scan needs its index');

    console.log(
      JSON.stringify({
        marker: 'TEST_ONLY_REPORT_BENCHMARK_LEVEL',
        environment: {
          node: process.version,
          mongodb: '9.0.8-local-rs0',
          database,
          uri,
          featureGate: 'FEATURE_012_COST_STOCK_TEST=YES',
        },
        dataset: {
          sourceRows,
          saleRows: pairs,
          cogsRows: pairs,
          scope: query.scope,
          groupBy: query.groupBy,
          q: query.q,
          date: query.from,
        },
        runs: { warmups, reportMeasured: reportRuns, missingMeasured: missingRuns },
        reportMs: {
          p50: percentile(reportTimes, 0.5),
          p95: percentile(reportTimes, 0.95),
          min: Number(reportTimes[0]!.toFixed(2)),
          max: Number(reportTimes.at(-1)!.toFixed(2)),
        },
        missingCostMs: {
          p50: percentile(missingTimes, 0.5),
          p95: percentile(missingTimes, 0.95),
          min: Number(missingTimes[0]!.toFixed(2)),
          max: Number(missingTimes.at(-1)!.toFixed(2)),
        },
        explain: {
          totalDocsExamined: explain.executionStats?.totalDocsExamined ?? null,
          totalKeysExamined: explain.executionStats?.totalKeysExamined ?? null,
          winningPlan: explain.queryPlanner?.winningPlan?.stage ?? null,
        },
        result: 'MEASURED_NO_SLA_CLAIM',
      }),
    );
  }

  // Keep the published budget boundary measurable on the exact 50,000-event level.
  await BusinessEvent.insertOne({
    sourceKey: 'benchmark:budget:extra',
    sourceType: 'TEST_ONLY_REPORT_BUDGET',
    sourceId: new Types.ObjectId(),
    sourceLineId: new Types.ObjectId(),
    orderId: new Types.ObjectId(),
    orderItemId: new Types.ObjectId(),
    kind: 'SALE',
    scope: 'UNCLASSIFIED',
    costState: 'KNOWN',
    quantity: 1n,
    amountVnd: 1n,
    effectiveAt,
  });
  assert.equal(await BusinessEvent.countDocuments({ effectiveAt }), MAX_REPORT_SOURCE_EVENTS + 1);
  const reportRejectStarted = performance.now();
  await assert.rejects(readBusinessReport(query), isBudgetError);
  const reportRejectMs = performance.now() - reportRejectStarted;
  const missingRejectStarted = performance.now();
  await assert.rejects(readMissingCostOrders(missingQuery), isBudgetError);
  console.log(
    JSON.stringify({
      marker: 'TEST_ONLY_REPORT_BUDGET',
      sourceRows: MAX_REPORT_SOURCE_EVENTS + 1,
      maxSourceEvents: MAX_REPORT_SOURCE_EVENTS,
      reportRejectMs: Number(reportRejectMs.toFixed(2)),
      missingRejectMs: Number((performance.now() - missingRejectStarted).toFixed(2)),
      result: '422_REPORT_SOURCE_TOO_LARGE_NO_PARTIAL_DATA',
      db: database,
    }),
  );
} finally {
  if (seeded) await clearCheckoutTestMongo();
  else await mongoose.disconnect();
}
