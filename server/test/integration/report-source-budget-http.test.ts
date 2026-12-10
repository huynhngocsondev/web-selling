import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Types } from 'mongoose';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import Order from '../../src/models/Order.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';

const budget = 50_000;
const from = '2030-03-04';
const effectiveAt = new Date('2030-03-04T12:00:00.000Z');
let admin: CheckoutTestSession;

const reportQuery = new URLSearchParams({
  from,
  to: from,
  groupBy: 'day',
  page: '1',
  limit: '10',
});
const missingQuery = new URLSearchParams({ from, to: from, page: '1', limit: '10' });

async function seed(count: number, offset: number): Promise<void> {
  const orderId = new Types.ObjectId();
  await Order.collection.insertOne({
    _id: orderId,
    orderCode: `TEST-BUDGET-${offset}`,
    customerId: new Types.ObjectId(),
    idempotencyKey: `test-budget-${offset}`,
    demoOnly: false,
  });
  const orderItemId = new Types.ObjectId();
  const variantId = new Types.ObjectId();
  const rows = Array.from({ length: count }, (_, index) => ({
    sourceKey: `budget-http:${offset + index}`,
    sourceType: 'TEST_ONLY_REPORT_BUDGET_HTTP',
    sourceId: orderId,
    sourceLineId: orderItemId,
    kind: 'SALE' as const,
    orderId,
    orderItemId,
    variantId,
    skuSnapshot: 'TEST_ONLY-BUDGET-SKU',
    productNameSnapshot: 'TEST_ONLY budget product',
    categoryNameSnapshot: 'TEST_ONLY budget category',
    quantity: 1n,
    amountVnd: 1n,
    costState: 'KNOWN' as const,
    scope: 'UNCLASSIFIED' as const,
    effectiveAt,
  }));
  for (let start = 0; start < rows.length; start += 5_000) {
    await BusinessEvent.insertMany(rows.slice(start, start + 5_000), { ordered: true });
  }
}

async function expectBudgetError(path: string): Promise<void> {
  const response = await checkoutApiRequest(path, 'GET', undefined, admin);
  const raw = await response.text();
  assert.equal(response.status, 422, raw);
  const body = JSON.parse(raw) as { error?: { code?: string; message?: string } };
  assert.equal(body.error?.code, 'REPORT_SOURCE_TOO_LARGE', raw);
  assert.ok(body.error?.message?.includes('báo cáo một phần'), raw);
  assert.equal(
    Object.keys(body).join(','),
    'error',
    'a rejected report must not include partial summary or items',
  );
}

before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
  await BusinessEvent.init();
  const administrator = await createCheckoutUser('ADMIN');
  admin = await loginCheckoutUser(administrator.email);
});

after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopCheckoutApiTest();
});

test(`HTTP: report reads ${budget} source events and rejects ${budget + 1} with 422 and no partial report`, async () => {
  await seed(budget, 0);
  const report = await checkoutApiRequest(
    `/api/admin/reports/business?${reportQuery}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(report.status, 200, await report.text());
  const missing = await checkoutApiRequest(
    `/api/admin/reports/business/missing-cost?${missingQuery}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(missing.status, 200, await missing.text());

  await seed(1, budget);
  assert.equal(await BusinessEvent.countDocuments({ effectiveAt }), budget + 1);
  await expectBudgetError(`/api/admin/reports/business?${reportQuery}`);
  await expectBudgetError(`/api/admin/reports/business/missing-cost?${missingQuery}`);
});
