import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Types } from 'mongoose';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import Order from '../../src/models/Order.js';
import ReportScopeClassification from '../../src/models/ReportScopeClassification.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';

const from = '2030-04-05';
const effectiveAt = new Date('2030-04-05T12:00:00.000Z');
const orderId = new Types.ObjectId();
const simulatorOrderId = new Types.ObjectId();
const lineA = new Types.ObjectId();
const lineB = new Types.ObjectId();
const unknownOrderId = new Types.ObjectId();
const variantA = new Types.ObjectId();
const variantB = new Types.ObjectId();
const productA = new Types.ObjectId();
const productB = new Types.ObjectId();
const categoryA = new Types.ObjectId();
const categoryB = new Types.ObjectId();
let admin: CheckoutTestSession;

async function request(path: string): Promise<{ status: number; body: any; raw: string }> {
  const response = await checkoutApiRequest(path, 'GET', undefined, admin);
  const raw = await response.text();
  return { status: response.status, body: JSON.parse(raw), raw };
}

before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
  await BusinessEvent.init();
  await PaymentEvent.init();
  const administrator = await createCheckoutUser('ADMIN');
  admin = await loginCheckoutUser(administrator.email);
  await Order.collection.insertOne({
    _id: orderId,
    orderCode: 'TEST-REPORT-DETAIL',
    customerId: new Types.ObjectId(),
    idempotencyKey: `test-report-${orderId}`,
    demoOnly: false,
  });
  await Order.collection.insertOne({
    _id: simulatorOrderId,
    orderCode: 'TEST-REPORT-SIM',
    customerId: new Types.ObjectId(),
    idempotencyKey: `test-report-${simulatorOrderId}`,
    demoOnly: false,
    simulationProviderId: 'LOCAL_SIMULATOR',
  });
  await ReportScopeClassification.collection.insertOne({
    orderId,
    scope: 'UNCLASSIFIED',
    originEvidence: 'TEST_ONLY legacy',
    reason: 'TEST_ONLY legacy record must not filter report',
    actorId: administrator._id,
    effectiveAt,
    operationKey: 'test-report-detail-legacy-scope',
    requestFingerprint: 'a'.repeat(64),
  });

  const base = {
    sourceType: 'TEST_ONLY_REPORT_DETAIL_HTTP',
    sourceId: orderId,
    orderId,
    scope: 'UNCLASSIFIED' as const,
    effectiveAt,
    quantity: 1n,
  };
  await BusinessEvent.insertMany(
    [
      {
        ...base,
        sourceKey: 'detail:sim:sale',
        sourceId: simulatorOrderId,
        orderId: simulatorOrderId,
        sourceLineId: new Types.ObjectId(),
        orderItemId: new Types.ObjectId(),
        kind: 'SALE',
        amountVnd: 99_999n,
        costState: 'KNOWN',
        scope: 'REAL',
      },
      {
        ...base,
        sourceKey: 'detail:sale:a',
        sourceLineId: lineA,
        orderItemId: lineA,
        variantId: variantA,
        productIdSnapshot: productA,
        categoryIdSnapshot: categoryA,
        skuSnapshot: 'TEST_ONLY-A',
        productNameSnapshot: 'Ghế ăn',
        categoryNameSnapshot: 'GHẾ',
        productCodeSnapshot: 'NX-A',
        kind: 'SALE',
        amountVnd: 1_000n,
        costState: 'KNOWN',
      },
      {
        ...base,
        sourceKey: 'detail:cogs:a',
        sourceLineId: lineA,
        orderItemId: lineA,
        variantId: variantA,
        productIdSnapshot: productA,
        categoryIdSnapshot: categoryA,
        skuSnapshot: 'TEST_ONLY-A',
        productNameSnapshot: 'Ghế ăn',
        categoryNameSnapshot: 'GHẾ',
        kind: 'COGS',
        amountVnd: 400n,
        costState: 'KNOWN',
      },
      {
        ...base,
        sourceKey: 'detail:cogs:a:estimated',
        sourceLineId: lineA,
        orderItemId: lineA,
        variantId: variantA,
        productIdSnapshot: productA,
        categoryIdSnapshot: categoryA,
        skuSnapshot: 'TEST_ONLY-A',
        productNameSnapshot: 'Ghế ăn',
        categoryNameSnapshot: 'GHẾ',
        kind: 'COGS',
        amountVnd: 150n,
        costState: 'KNOWN',
        costSource: 'ESTIMATED',
      },
      {
        ...base,
        sourceKey: 'detail:sale:b',
        sourceLineId: lineB,
        orderItemId: lineB,
        variantId: variantB,
        productIdSnapshot: productB,
        categoryIdSnapshot: categoryB,
        skuSnapshot: 'TEST_ONLY-B',
        productNameSnapshot: 'Bàn nước',
        categoryNameSnapshot: 'BÀN',
        kind: 'SALE',
        amountVnd: 2_000n,
        costState: 'INCOMPLETE',
        amountVndOverride: undefined,
      },
      {
        ...base,
        sourceKey: 'detail:deduction:unattributed',
        sourceLineId: null,
        orderItemId: null,
        variantId: null,
        productIdSnapshot: null,
        categoryIdSnapshot: null,
        kind: 'SALES_DEDUCTION',
        amountVnd: 100n,
        costState: 'NOT_APPLICABLE',
      },
    ].map(({ amountVndOverride, ...row }) => ({
      ...row,
      amountVnd: amountVndOverride === undefined ? row.amountVnd : null,
    })),
  );

  await PaymentEvent.insertMany([
    {
      eventKind: 'VERIFIED_RECEIPT',
      provider: 'TEST_ONLY',
      providerTransactionId: 'detail-demo-receipt',
      orderId,
      source: 'TEST_ONLY',
      amountVnd: 99_999n,
      currency: 'VND',
      processingStatus: 'PROCESSED',
      verifiedAt: effectiveAt,
      demoOnly: true,
    },
    {
      eventKind: 'VERIFIED_RECEIPT',
      provider: 'TEST_ONLY',
      providerTransactionId: 'detail-simulator-receipt',
      orderId: simulatorOrderId,
      source: 'TEST_ONLY',
      amountVnd: 99_999n,
      currency: 'VND',
      processingStatus: 'PROCESSED',
      verifiedAt: effectiveAt,
      demoOnly: false,
    },
    {
      eventKind: 'VERIFIED_RECEIPT',
      provider: 'TEST_ONLY',
      providerTransactionId: 'detail-tx-1',
      orderId,
      source: 'TEST_ONLY',
      amountVnd: 3_000n,
      currency: 'VND',
      processingStatus: 'PROCESSED',
      verifiedAt: effectiveAt,
      demoOnly: false,
    },
    {
      eventKind: 'VERIFIED_RECEIPT',
      provider: 'TEST_ONLY_REPLAY',
      providerTransactionId: 'detail-tx-1',
      orderId,
      source: 'TEST_ONLY',
      amountVnd: 3_000n,
      currency: 'VND',
      processingStatus: 'PROCESSED',
      verifiedAt: effectiveAt,
      demoOnly: false,
    },
    {
      eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED',
      provider: 'ADMIN_MANUAL',
      bankReference: 'detail-bank-1',
      orderId,
      source: 'TEST_ONLY',
      amountVnd: 500n,
      currency: 'VND',
      processingStatus: 'PROCESSED',
      processedAt: effectiveAt,
      demoOnly: false,
    },
  ]);
});

after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopCheckoutApiTest();
});

test('HTTP: report keeps cash separate, reconciles SKU groups and carries applied filters/page clamp', async () => {
  const result = await request(
    `/api/admin/reports/business?from=${from}&to=${from}&groupBy=sku&q=Ghe%20an&page=99&limit=10`,
  );
  assert.equal(result.status, 200, result.raw);
  assert.equal(result.body.page, 1, 'stale page must be clamped');
  assert.equal(result.body.appliedFilters.page, 1);
  assert.equal(result.body.appliedFilters.skuId, null);
  assert.equal(result.body.appliedFilters.q, 'ghe an', 'appliedFilters carries the normalized applied query');
  assert.equal(result.body.summary.collectedVnd, '3000');
  assert.equal(result.body.summary.refundedVnd, '500');
  assert.equal(result.body.summary.cashDataState, 'COMPLETE');
  assert.ok(result.body.cashBasis.includes('không phân bổ'));
  assert.equal(
    result.body.summary.allGoodsRevenueVnd,
    '1000',
    'cash stays period-wide while revenue follows applied q',
  );
  assert.equal(result.body.summary.allDeductionsVnd, '0');
  assert.equal(result.body.summary.unattributedDeductionVnd, '0');
  assert.equal(result.body.summary.missingCostOrderCount, 0);
  assert.equal(result.body.scope, undefined);
  assert.deepEqual(result.body.summary.costSourceLineCounts, { GROUNDED: 1, ESTIMATED: 1 });
  assert.equal(result.body.summary.knownCostCogsVnd, '550');
  assert.match(
    result.body.summary.costProvenanceNote,
    /ƯỚC TÍNH/,
    'estimated cost must stay labelled in report DTO',
  );
  assert.equal(result.body.items.length, 1, 'q must filter by folded snapshot name');
  assert.equal(result.body.items[0].allGoodsRevenueVnd, '1000');
});

test('HTTP: category, product and SKU filters do not duplicate revenue across groups', async () => {
  const all = await request(
    `/api/admin/reports/business?from=${from}&to=${from}&groupBy=sku&page=1&limit=10`,
  );
  assert.equal(all.status, 200, all.raw);
  assert.equal(all.body.items.length, 3, 'two SKUs plus the explicit UNATTRIBUTED deduction bucket');
  assert.equal(
    all.body.items.reduce((sum: number, item: any) => sum + Number(item.allGoodsRevenueVnd), 0),
    3000,
  );
  assert.equal(all.body.summary.allGoodsRevenueVnd, '3000');
  assert.equal(all.body.summary.allDeductionsVnd, '100');
  assert.equal(all.body.summary.unattributedDeductionVnd, '100');
  assert.equal(all.body.summary.missingCostOrderCount, 1);

  const byCategory = await request(
    `/api/admin/reports/business?from=${from}&to=${from}&groupBy=product&categoryId=${categoryA}&page=1&limit=10`,
  );
  assert.equal(byCategory.status, 200, byCategory.raw);
  assert.equal(byCategory.body.items.length, 1);
  assert.equal(byCategory.body.appliedFilters.categoryId, String(categoryA));
  assert.equal(byCategory.body.items[0].allGoodsRevenueVnd, '1000');

  const byProduct = await request(
    `/api/admin/reports/business?from=${from}&to=${from}&groupBy=sku&productId=${productB}&page=1&limit=10`,
  );
  assert.equal(byProduct.status, 200, byProduct.raw);
  assert.equal(byProduct.body.items.length, 1);
  assert.equal(byProduct.body.items[0].key, String(variantB));

  const bySku = await request(
    `/api/admin/reports/business?from=${from}&to=${from}&groupBy=sku&skuId=${variantA}&page=1&limit=10`,
  );
  assert.equal(bySku.status, 200, bySku.raw);
  assert.equal(bySku.body.items.length, 1);
  assert.equal(bySku.body.items[0].key, String(variantA));
});

test('HTTP: chart groups day/month/year over the full filtered ledger, independent of table page', async () => {
  for (const [chartGroupBy, label] of [
    ['day', '2030-04-05'],
    ['month', '2030-04'],
    ['year', '2030'],
  ]) {
    const result = await request(
      `/api/admin/reports/business?from=${from}&to=${from}&groupBy=sku&chartGroupBy=${chartGroupBy}&page=99&limit=10`,
    );
    assert.equal(result.status, 200, result.raw);
    assert.equal(result.body.chart.groupBy, chartGroupBy);
    assert.equal(result.body.chart.items.length, 1);
    assert.equal(result.body.chart.items[0].key, label);
    assert.equal(result.body.chart.items[0].label, label);
    assert.equal(result.body.chart.items[0].allNetRevenueVnd, '2900');
    assert.equal(result.body.chart.items[0].knownCostGrossProfitVnd, '450');
    assert.equal(result.body.appliedFilters.chartGroupBy, chartGroupBy);
    assert.equal(result.body.page, 1, 'chart ignores the table page clamp but the table still clamps');
  }

  const filtered = await request(
    `/api/admin/reports/business?from=${from}&to=${from}&chartGroupBy=month&q=Ghe%20an`,
  );
  assert.equal(filtered.status, 200, filtered.raw);
  assert.equal(filtered.body.chart.items.length, 1);
  assert.equal(filtered.body.chart.items[0].allGoodsRevenueVnd, '1000');

  const invalid = await request(`/api/admin/reports/business?from=${from}&to=${from}&chartGroupBy=quarter`);
  assert.equal(invalid.status, 400, invalid.raw);
  assert.equal(invalid.body.error?.code, 'INVENTORY_INPUT_INVALID');
});

test('HTTP: missing-cost page clamps and removed scope endpoint is unavailable', async () => {
  const missing = await request(
    `/api/admin/reports/business/missing-cost?from=${from}&to=${from}&page=99&limit=10`,
  );
  assert.equal(missing.status, 200, missing.raw);
  assert.equal(missing.body.page, 1);
  assert.equal(missing.body.totalItems, 1);

  const unknown = await request(`/api/admin/reports/scope-classifications?orderId=${unknownOrderId}`);
  assert.equal(unknown.status, 404, unknown.raw);
  const obsolete = await request(`/api/admin/reports/business?from=${from}&to=${from}&scope=REAL`);
  assert.equal(obsolete.status, 400, obsolete.raw);
});
