/**
 * COD journey over the real HTTP API against the guarded browser checkout _test fixture.
 * Run after feature012-checkout-live-fixture.ts; TEST_ONLY data only, never furniture_dev.
 * This is a manual verification script, not a node:test suite or production evidence.
 */
import assert from 'node:assert/strict';
import { connectCheckoutTestMongo } from '../helpers/checkout-mongo.js';
import { addCheckoutCartLine } from '../helpers/checkout-api.js';

const database = 'webselling_auth_checkout_browser_feature012_test';
const uri = `mongodb://127.0.0.1:27017/${database}?replicaSet=rs0`;
const base = 'http://127.0.0.1:3101';
const origin = 'http://localhost:5174';
if (
  process.env.NODE_ENV !== 'test' ||
  process.env.AUTH_TEST_DATABASE !== database ||
  process.env.MONGODB_TEST_URI !== uri ||
  process.env.FEATURE_012_COST_STOCK_TEST !== 'YES'
) {
  throw new Error('COD journey requires the exact guarded browser checkout _test fixture.');
}
await connectCheckoutTestMongo();
const db = (await import('mongoose')).default.connection.db;
assert.ok(db);
const [admin, staff, customer] = await Promise.all([
  db.collection('users').findOne({ role: 'ADMIN', email: /^checkout-admin-/ }),
  db.collection('users').findOne({ role: 'STAFF', email: /^checkout-staff-/ }),
  db.collection('users').findOne({ role: 'CUSTOMER', email: /^checkout-customer-/ }),
]);
const variant = await db.collection('variants').findOne({ sku: /^CHECKOUT-/ });
const locality = await db.collection('administrativelocalities').findOne({});
assert.ok(admin && staff && customer && variant && locality);

type Session = { cookie: string; csrfToken: string };
async function login(email: string): Promise<Session> {
  const csrf = await fetch(`${base}/api/auth/csrf`, { headers: { Origin: origin } });
  assert.equal(csrf.status, 200);
  const cookie = csrf.headers.get('set-cookie')!.split(';')[0]!;
  const token = ((await csrf.json()) as { csrfToken: string }).csrfToken;
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'X-CSRF-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Checkout-Test-Only-7391!' }),
  });
  if (response.status !== 200) throw new Error(`login ${response.status}: ${await response.text()}`);
  return {
    cookie: response.headers.get('set-cookie')!.split(';')[0]!,
    csrfToken: ((await response.json()) as { csrfToken: string }).csrfToken,
  };
}
async function request(path: string, method = 'GET', payload?: unknown, session?: Session) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      Origin: origin,
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(session ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrfToken } : {}),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  const text = await response.text();
  let body: Record<string, unknown> | undefined;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
  } catch {
    body = undefined;
  }
  return { status: response.status, body, text };
}
function expect(condition: unknown, message: string): asserts condition {
  assert.ok(condition, message);
}
const reportDay = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const variantId = String(variant._id);
const customerId = String(customer._id);
const localityId = String(locality._id);
const a = await login(String(admin.email));
const s = await login(String(staff.email));
const c = await login(String(customer.email));

// 1. Tồn đầu kỳ + khai báo giá vốn toàn onHand, gồm cả hàng đang giữ.
const before = await request('/api/admin/inventory/cost-balances?state=INCOMPLETE', 'GET', undefined, a);
expect(before.status === 200, `cost balances ${before.status}: ${before.text}`);
const balanceBefore = (before.body!.items as Array<Record<string, unknown>>).find(
  (entry) => entry.variantId === variantId,
);
expect(balanceBefore, 'fixture variant missing in cost balances');
assert.deepEqual(
  [balanceBefore!.onHand, balanceBefore!.reserved, balanceBefore!.onHandCostVnd],
  ['10', '2', null],
);
const valuation = {
  variantId,
  expectedOnHand: '10',
  expectedReserved: '2',
  expectedVersion: balanceBefore!.version,
  totalCostVnd: '1200000',
  reason: 'TEST_ONLY khai báo toàn tồn đầu kỳ',
  sourceNote: 'TEST_ONLY biên bản kiểm kê',
  idempotencyKey: 'TEST_ONLY_JOURNEY_VALUATION',
  confirmIncludesPricedReceipts: true,
};
expect(
  (await request('/api/admin/inventory/cost-valuations', 'POST', valuation, s)).status === 403,
  'STAFF valuation must be denied',
);
const declared = await request('/api/admin/inventory/cost-valuations', 'POST', valuation, a);
expect(declared.status === 201, `valuation ${declared.status}: ${declared.text}`);
expect(
  (await request('/api/admin/inventory/cost-valuations', 'POST', valuation, a)).status === 200,
  'valuation replay',
);

// 2. Phiếu mua có giá: STAFF nháp, ADMIN duyệt/ghi sổ.
const draft = await request(
  '/api/staff/inventory/receipts',
  'POST',
  {
    lines: [{ variantId, quantity: '2', note: 'TEST_ONLY phiếu mua' }],
  },
  s,
);
expect(draft.status === 201, `receipt draft ${draft.status}: ${draft.text}`);
const voucher = draft.body!.voucher as { id: string; version: number; lines: Array<{ id: string }> };
expect(
  (await request(`/api/staff/inventory/receipts/${voucher.id}/post`, 'POST', {}, s)).status === 403,
  'STAFF post must be denied',
);
const approved = await request(
  `/api/admin/inventory/receipts/${voucher.id}/approve-price`,
  'POST',
  {
    lineId: voucher.lines[0]!.id,
    version: voucher.version,
    expectedQuantity: '2',
    unitCostVnd: '100000',
  },
  a,
);
expect(approved.status === 200, `approve price ${approved.status}: ${approved.text}`);
expect(
  (await request(`/api/admin/inventory/receipts/${voucher.id}/post`, 'POST', {}, a)).status === 200,
  'ADMIN post priced receipt',
);
const afterPurchase = await request('/api/admin/inventory/cost-balances?state=KNOWN', 'GET', undefined, a);
const known = (afterPurchase.body!.items as Array<Record<string, unknown>>).find(
  (entry) => entry.variantId === variantId,
);
expect(
  known?.onHandCostVnd === '1400000' && known?.onHand === '12',
  `weighted cost ${JSON.stringify(known)}`,
);

// 3. COD quote → order → SHIPPING → COMPLETED thu tiền và ghi SALE/COGS một lần.
const address = {
  expectedCartId: '',
  expectedCartVersion: 0,
  recipientName: 'TEST_ONLY',
  phone: '0000000000',
  streetAddress: 'TEST_ONLY',
  localityId,
  wardCode: '00004',
};
async function placeCodOrder(key: string) {
  const cart = await addCheckoutCartLine(customerId, variantId);
  const payload = { ...address, expectedCartId: cart.cartId, expectedCartVersion: cart.version };
  const quote = await request('/api/checkout/quote', 'POST', payload, c);
  expect(quote.status === 200, `quote ${quote.status}: ${quote.text}`);
  const placed = await request(
    '/api/orders',
    'POST',
    {
      ...payload,
      quoteFingerprint: quote.body!.quoteFingerprint,
      method: 'COD',
      idempotencyKey: key,
    },
    c,
  );
  expect(placed.status === 201, `place order ${placed.status}: ${placed.text}`);
  return String((placed.body!.order as { id: string }).id);
}
function orderItemIdOf(order: Record<string, unknown>): string {
  const items = order.items as Array<{ _id?: string; id?: string }>;
  return String(items[0]?._id ?? items[0]?.id);
}
const orderId = await placeCodOrder('TEST_ONLY_JOURNEY_COD_PAID');
for (const [version, toStatus] of [
  [0, 'PROCESSING'],
  [1, 'SHIPPING'],
  [2, 'COMPLETED'],
] as const) {
  const transition = await request(
    `/api/admin/orders/${orderId}/status`,
    'PATCH',
    { expectedVersion: version, toStatus },
    a,
  );
  expect(transition.status === 200, `transition ${toStatus} ${transition.status}: ${transition.text}`);
}
const completedOrder = await db
  .collection('orders')
  .findOne({ _id: new (await import('mongoose')).default.Types.ObjectId(orderId) });
expect(completedOrder, 'completed order not found');
const orderItemId = orderItemIdOf(completedOrder as unknown as Record<string, unknown>);
const sale = await db
  .collection('businessevents')
  .findOne({ orderId: new (await import('mongoose')).default.Types.ObjectId(orderId), kind: 'SALE' });
const cogs = await db
  .collection('businessevents')
  .findOne({ orderId: new (await import('mongoose')).default.Types.ObjectId(orderId), kind: 'COGS' });
expect(BigInt(String(sale?.amountVnd ?? 0)) === 25_000_000n, `SALE ${String(sale?.amountVnd)}`);
expect(cogs?.amountVnd && BigInt(String(cogs.amountVnd)) > 0n, `COGS ${String(cogs?.amountVnd)}`);
const payment = await db
  .collection('payments')
  .findOne({ orderId: new (await import('mongoose')).default.Types.ObjectId(orderId) });
expect(payment?.status === 'PAID', 'COD payment must be PAID after COMPLETED');

// 4. Giảm trừ theo quyết định rồi thu hồi bằng event bù; không còn phân loại nguồn đơn.
const decision = {
  orderId,
  orderItemId,
  expectedVersion: 0,
  classification: 'SALES_DEDUCTION',
  amountVnd: '12500000',
  reason: 'TEST_ONLY bù hàng không nhận lại',
  evidenceReference: 'TEST_ONLY biên bản',
  idempotencyKey: 'TEST_ONLY_JOURNEY_DEDUCTION',
};
expect(
  (await request('/api/admin/reports/deduction-decisions', 'POST', decision, s)).status === 403,
  'STAFF decision must be denied',
);
const firstDecision = await request('/api/admin/reports/deduction-decisions', 'POST', decision, a);
expect(firstDecision.status === 201, `deduction ${firstDecision.status}: ${firstDecision.text}`);
const revoke = {
  ...decision,
  expectedVersion: 1,
  classification: 'NOT_DEDUCTION',
  amountVnd: '0',
  reason: 'TEST_ONLY thu hồi sau đối chiếu',
  evidenceReference: 'TEST_ONLY biên bản đối chiếu',
  idempotencyKey: 'TEST_ONLY_JOURNEY_REVOKE',
};
expect(
  (await request('/api/admin/reports/deduction-decisions', 'POST', revoke, a)).status === 201,
  'ADMIN revoke decision',
);
const decisions = await request(
  `/api/admin/reports/deduction-decisions?orderId=${orderId}`,
  'GET',
  undefined,
  a,
);
expect(decisions.status === 200, `decision readback ${decisions.status}`);
const current = (decisions.body!.items as Array<{ decision: { version: number } }>)[0]?.decision;
expect(current?.version === 2, 'decision version 2 after revoke');
const reportUrl = `/api/admin/reports/business?from=${reportDay}&to=${reportDay}&groupBy=sku&q=CHECKOUT&page=1&limit=10`;
expect((await request(reportUrl, 'GET', undefined, s)).status === 403, 'STAFF report must be denied');
const reportResponse = await request(reportUrl, 'GET', undefined, a);
expect(reportResponse.status === 200, `report ${reportResponse.status}: ${reportResponse.text}`);
const report = reportResponse.body as {
  summary: Record<string, string | number | null>;
  items: Array<Record<string, unknown>>;
};
expect(BigInt(report.summary.allGoodsRevenueVnd as string) >= 25_000_000n, 'report all revenue');
expect(BigInt(report.summary.knownCostCogsVnd as string) > 0n, 'report known COGS');
expect(report.summary.inventoryValueNowVnd !== null, 'inventory now must not be fake zero');
const missing = await request(
  `/api/admin/reports/business/missing-cost?from=${reportDay}&to=${reportDay}&page=1&limit=10`,
  'GET',
  undefined,
  a,
);
expect(missing.status === 200, `missing-cost ${missing.status}: ${missing.text}`);

// 5. COD giao thất bại → khai mất có căn cứ → tìm lại/bù loss trong cùng luồng.
const failedId = await placeCodOrder('TEST_ONLY_JOURNEY_COD_FAILED');
for (const [version, toStatus] of [
  [0, 'PROCESSING'],
  [1, 'SHIPPING'],
] as const) {
  const transition = await request(
    `/api/admin/orders/${failedId}/status`,
    'PATCH',
    { expectedVersion: version, toStatus },
    a,
  );
  expect(transition.status === 200, `failed transition ${toStatus} ${transition.status}: ${transition.text}`);
}
const failedOrder = await db
  .collection('orders')
  .findOne({ _id: new (await import('mongoose')).default.Types.ObjectId(failedId) });
const failedItemId = orderItemIdOf(failedOrder as unknown as Record<string, unknown>);
const failure = await request(
  `/api/admin/orders/${failedId}/delivery-failure`,
  'POST',
  {
    expectedVersion: 2,
    reason: 'TEST_ONLY giao thất bại',
    idempotencyKey: 'TEST_ONLY_JOURNEY_FAILURE',
  },
  a,
);
expect(failure.status === 200, `delivery failure ${failure.status}: ${failure.text}`);
const afterFailure = await db
  .collection('orders')
  .findOne({ _id: new (await import('mongoose')).default.Types.ObjectId(failedId) });
const loss = await request(
  `/api/admin/orders/${failedId}/delivery-losses`,
  'POST',
  {
    expectedOrderVersion: Number(afterFailure!.version),
    idempotencyKey: 'TEST_ONLY_JOURNEY_LOSS',
    lines: [
      {
        orderItemId: failedItemId,
        quantity: '1',
        reason: 'TEST_ONLY thất lạc có biên bản',
        evidenceReference: 'TEST_ONLY biên bản',
      },
    ],
  },
  a,
);
expect(loss.status === 201, `delivery loss ${loss.status}: ${loss.text}`);
const lossEvent = await db.collection('businessevents').findOne({
  orderId: new (await import('mongoose')).default.Types.ObjectId(failedId),
  kind: 'DELIVERY_LOSS',
});
expect(lossEvent, 'loss event missing');
const afterLoss = await db
  .collection('orders')
  .findOne({ _id: new (await import('mongoose')).default.Types.ObjectId(failedId) });
const found = await request(
  `/api/admin/orders/${failedId}/failed-delivery-returns`,
  'POST',
  {
    expectedVersion: Number(afterLoss!.version),
    idempotencyKey: 'TEST_ONLY_JOURNEY_FOUND',
    lines: [
      {
        orderItemId: failedItemId,
        receivedQty: '1',
        sellableQty: '1',
        conditionNote: 'TEST_ONLY tìm lại nguyên vẹn',
        foundLossEventId: String(lossEvent!._id),
      },
    ],
  },
  a,
);
expect(found.status === 200, `found return ${found.status}: ${found.text}`);
const compensation = await db.collection('businessevents').findOne({
  orderId: new (await import('mongoose')).default.Types.ObjectId(failedId),
  kind: 'LOSS_COMPENSATION',
});
expect(compensation, 'loss compensation missing');
expect(
  (await db.collection('businessevents').countDocuments({
    orderId: new (await import('mongoose')).default.Types.ObjectId(failedId),
    kind: 'SALE',
  })) === 0,
  'failed delivery must not create SALE',
);
console.log(
  JSON.stringify(
    {
      ok: true,
      orderId,
      failedId,
      reportDay,
      saleVnd: String(sale?.amountVnd),
      cogsVnd: String(cogs?.amountVnd),
      allGoodsRevenueVnd: report.summary.allGoodsRevenueVnd,
      knownCostCogsVnd: report.summary.knownCostCogsVnd,
      inventoryValueNowVnd: report.summary.inventoryValueNowVnd,
      missingCostTotalItems: (missing.body as { totalItems: number }).totalItems,
    },
    null,
    2,
  ),
);
process.exit(0);
