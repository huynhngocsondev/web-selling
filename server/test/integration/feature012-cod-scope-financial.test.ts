import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Types } from 'mongoose';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import ReportScopeClassification from '../../src/models/ReportScopeClassification.js';
import ShippingGroup from '../../src/models/ShippingGroup.js';
import ShippingRate from '../../src/models/ShippingRate.js';
import { readBusinessReport, readMissingCostOrders } from '../../src/reports/business-report-service.js';
import { classifyReportScope, readOrderReportScope } from '../../src/reports/report-scope-service.js';
import {
  addCheckoutCartLine, checkoutApiRequest, createCheckoutUser, createCheckoutVariant,
  loginCheckoutUser, startCheckoutApiTest, stopCheckoutApiTest, type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture, type CheckoutTestShippingFixture } from '../helpers/checkout-fixtures.js';

const demoScopeReason = 'Đơn mô phỏng giữ trạng thái chưa phân loại; không xác nhận là giao dịch thật.';
const vietnamReportDay = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

let sharedShipping: CheckoutTestShippingFixture | undefined;

function assertInventoryConflict(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error as { code?: string }).code === 'INVENTORY_CONFLICT';
}

before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
  await Promise.all([BusinessEvent.init(), InventoryCostBalance.init(), InventoryCostEvent.init(),
    InventoryIssue.init(), IssuedLineCostSnapshot.init(), PaymentEvent.init(),
    ReportScopeClassification.init()]);
});

after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopCheckoutApiTest();
});

test('T022/T029: demoOnly COD orders stay fixed UNCLASSIFIED and demo fees never become REAL', async () => {
  const adminUser = await createCheckoutUser('ADMIN');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const admin = await loginCheckoutUser(adminUser.email);
  const customer = await loginCheckoutUser(customerUser.email);
  const shipping = sharedShipping = await seedTestOnlyShippingFixture({
    actorId: String(adminUser._id), baseFeeVnd: 100_000n, groupSurchargeVnd: 5_000n,
  });

  // TEST_ONLY marker on the guarded _test database. Both models declare demoOnly
  // immutable: the marker describes fixture provenance, not a business edit.
  assert.equal((await ShippingRate.collection.updateOne(
    { _id: new Types.ObjectId(shipping.shippingRateId) }, { $set: { demoOnly: true } },
  )).modifiedCount, 1);
  assert.equal((await ShippingGroup.collection.updateOne(
    { _id: new Types.ObjectId(shipping.shippingGroupId) }, { $set: { demoOnly: true } },
  )).modifiedCount, 1);
  assert.equal((await ShippingRate.findById(shipping.shippingRateId))?.demoOnly, true);
  assert.equal((await ShippingGroup.findById(shipping.shippingGroupId))?.demoOnly, true);

  const orderIds: string[] = [];
  let expectedDemoSale = 0n;
  let expectedDemoCogs = 0n;
  let expectedDemoCollected = 0n;

  for (let index = 1; index <= 8; index += 1) {
    const variant = await createCheckoutVariant();
    assert.equal((await checkoutApiRequest(`/api/admin/catalog/variants/${variant.variantId}`, 'PATCH', {
      shippingGroupId: shipping.shippingGroupId,
    }, admin)).status, 200);
    const cart = await addCheckoutCartLine(String(customerUser._id), variant.variantId);
    const address = {
      expectedCartId: cart.cartId, expectedCartVersion: cart.version,
      recipientName: 'TEST_ONLY', phone: '0000000000', streetAddress: 'TEST_ONLY',
      localityId: shipping.localityId, wardCode: '00004',
    };
    const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', address, customer);
    assert.equal(quoteResponse.status, 200, await quoteResponse.clone().text());
    const quote = await quoteResponse.json() as {
      quoteFingerprint: string;
      locality: { demoOnly: boolean };
      lines: Array<{ shippingGroup: { demoOnly: boolean } }>;
      baseFeeVnd: string;
      groupSurchargeVnd: string;
      shippingFeeVnd: string;
    };
    assert.equal(quote.locality.demoOnly, true, 'demoOnly rate must surface in the real quote');
    assert.ok(quote.lines.length > 0);
    assert.ok(quote.lines.every((line) => line.shippingGroup.demoOnly === true),
      'demoOnly group must surface in every real quote line');
    assert.equal(quote.baseFeeVnd, '100000');
    assert.equal(quote.groupSurchargeVnd, '10000');
    assert.equal(quote.shippingFeeVnd, '110000');

    const placement = await checkoutApiRequest('/api/orders', 'POST', {
      ...address, quoteFingerprint: quote.quoteFingerprint,
      method: 'COD', idempotencyKey: `TEST_COD_SCOPE_${index}`,
    }, customer);
    assert.equal(placement.status, 201, await placement.clone().text());
    const { order: { id } } = await placement.json() as { order: { id: string } };
    orderIds.push(id);
    const saved = await Order.findById(id).exec();
    assert.ok(saved);
    assert.equal(saved.status, 'CONFIRMED');
    assert.equal(saved.deadlinePolicyVersion, 'COD_V1');
    assert.equal(String(saved.shippingRateSnapshot.baseFeeVnd), '100000');
    assert.equal(String(saved.shippingRateSnapshot.groupSurchargeVnd), '10000');
    assert.equal(String(saved.shippingFeeVnd), '110000');
    assert.equal(saved.demoOnly, false, 'The checkout API does not fabricate a demo marker.');
    assert.equal((await Order.collection.updateOne(
      { _id: new Types.ObjectId(id) }, { $set: { demoOnly: true } },
    )).modifiedCount, 1);
    assert.equal((await Order.findById(id))?.demoOnly, true);

    const expectedScope = { orderId: id, scope: 'UNCLASSIFIED', fixed: true, reason: demoScopeReason };
    assert.deepEqual(await readOrderReportScope(id), expectedScope);
    const scopeResponse = await checkoutApiRequest(
      `/api/admin/reports/scope-classifications?orderId=${id}`, 'GET', undefined, admin);
    assert.equal(scopeResponse.status, 200);
    assert.deepEqual(await scopeResponse.json(), expectedScope);

    const attempt = {
      orderId: id, scope: 'REAL', reason: 'TEST_ONLY thử gán nguồn thật cho đơn mô phỏng',
      evidenceReference: 'TEST_ONLY demoOnly shipping rate/group', expectedVersion: 0,
      idempotencyKey: `TEST_COD_SCOPE_REAL_${index}`,
    };
    const attempted = await checkoutApiRequest('/api/admin/reports/scope-classifications',
      'POST', attempt, admin);
    assert.equal(attempted.status, 409);
    assert.equal(((await attempted.json()) as { error: { code: string } }).error.code, 'INVENTORY_CONFLICT');
    await assert.rejects(classifyReportScope(String(adminUser._id), attempt), assertInventoryConflict);
    assert.equal(await ReportScopeClassification.countDocuments({ orderId: new Types.ObjectId(id) }), 0,
      'A rejected REAL classification must not leave an overwrite record.');
    assert.deepEqual(await readOrderReportScope(id), expectedScope);

    // TEST_ONLY ledger mirrors what the delivery flow would record for a demo order.
    // DEMO is no longer a scope: these fixtures stay UNCLASSIFIED and never become REAL.
    const item = saved.items[0]!;
    expectedDemoSale += item.lineTotalVnd;
    expectedDemoCogs += 100_000n;
    const common = {
      sourceType: 'TEST_ONLY_DEMO_SCOPE', sourceId: saved._id, sourceLineId: item._id,
      orderId: saved._id, orderItemId: item._id, variantId: item.variantId,
      skuSnapshot: item.sku, productNameSnapshot: item.productName,
      quantity: item.quantity, costState: 'KNOWN' as const, scope: 'UNCLASSIFIED' as const,
      effectiveAt: new Date(), actorId: adminUser._id,
    };
    await BusinessEvent.create([
      { ...common, sourceKey: `test-only-demo-sale:${id}`, kind: 'SALE', amountVnd: item.lineTotalVnd },
      { ...common, sourceKey: `test-only-demo-cogs:${id}`, kind: 'COGS', amountVnd: 100_000n },
    ]);
    const payment = await Payment.findOne({ orderId: id });
    assert.ok(payment);
    expectedDemoCollected += payment.amountDueVnd;
    await PaymentEvent.create({
      eventKind: 'VERIFIED_RECEIPT', provider: 'TEST_ONLY_DEMO_SCOPE',
      providerEventId: `TEST_ONLY_DEMO_SCOPE_${index}`, paymentId: payment._id,
      orderId: payment.orderId, source: 'TEST_ONLY_DEMO_SCOPE',
      amountVnd: payment.amountDueVnd, currency: 'VND', verifiedAt: new Date(),
      processingStatus: 'PROCESSED', demoOnly: true,
    });
  }

  assert.equal(orderIds.length, 8);
  assert.equal(await ReportScopeClassification.countDocuments({
    orderId: { $in: orderIds.map((id) => new Types.ObjectId(id)) },
  }), 0);

  const day = vietnamReportDay();
  const realReport = await readBusinessReport({ from: day, to: day, scope: 'REAL' });
  const unclassifiedReport = await readBusinessReport({ from: day, to: day, scope: 'UNCLASSIFIED' });
  assert.equal(realReport.summary.allGoodsRevenueVnd, '0',
    'Demo source must never become REAL goods revenue.');
  assert.equal(realReport.summary.collectedVnd, '0',
    'Demo receipts must never become REAL collected money.');
  assert.equal(unclassifiedReport.summary.allGoodsRevenueVnd, expectedDemoSale.toString());
  assert.equal(unclassifiedReport.summary.knownCostCogsVnd, expectedDemoCogs.toString());
  assert.equal(unclassifiedReport.summary.collectedVnd, expectedDemoCollected.toString());
  assert.equal(unclassifiedReport.summary.cashDataState, 'COMPLETE');
  const missingReal = await readMissingCostOrders({ from: day, to: day, scope: 'REAL' });
  assert.equal(missingReal.totalItems, 0, 'Demo sales are not missing-cost REAL orders.');

  // TEST_ONLY report fixtures share the UNCLASSIFIED scope now, so remove them
  // before the next test measures its own COD sales and receipts.
  const fixtureOrderIds = orderIds.map((id) => new Types.ObjectId(id));
  assert.equal((await BusinessEvent.deleteMany({ orderId: { $in: fixtureOrderIds } })).deletedCount, 16);
  assert.equal((await PaymentEvent.deleteMany({ orderId: { $in: fixtureOrderIds } })).deletedCount, 8);

  // The shared fixture is returned to its non-demo default before the COD
  // financial journey, which must not inherit the demo fee provenance.
  assert.equal((await ShippingRate.collection.updateOne(
    { _id: new Types.ObjectId(shipping.shippingRateId) }, { $set: { demoOnly: false } },
  )).modifiedCount, 1);
  assert.equal((await ShippingGroup.collection.updateOne(
    { _id: new Types.ObjectId(shipping.shippingGroupId) }, { $set: { demoOnly: false } },
  )).modifiedCount, 1);
});

test('TC-07/29 COD: SALE/COGS commit once; replay leaves financial summary and report unchanged', async () => {
  const adminUser = await createCheckoutUser('ADMIN');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const admin = await loginCheckoutUser(adminUser.email);
  const customer = await loginCheckoutUser(customerUser.email);
  const shipping = sharedShipping;
  assert.ok(shipping, 'The guarded shipping fixture must be shared across tests in this file.');
  assert.equal((await ShippingRate.findById(shipping.shippingRateId))?.demoOnly, false);
  assert.equal((await ShippingGroup.findById(shipping.shippingGroupId))?.demoOnly, false);

  async function placeAndComplete(variantId: string, key: string) {
    assert.equal((await checkoutApiRequest(`/api/admin/catalog/variants/${variantId}`, 'PATCH', {
      shippingGroupId: shipping.shippingGroupId,
    }, admin)).status, 200);
    const cart = await addCheckoutCartLine(String(customerUser._id), variantId);
    const address = {
      expectedCartId: cart.cartId, expectedCartVersion: cart.version,
      recipientName: 'TEST_ONLY', phone: '0000000000', streetAddress: 'TEST_ONLY',
      localityId: shipping.localityId, wardCode: '00004',
    };
    const quote = await checkoutApiRequest('/api/checkout/quote', 'POST', address, customer);
    assert.equal(quote.status, 200, await quote.clone().text());
    const { quoteFingerprint } = await quote.json() as { quoteFingerprint: string };
    const placed = await checkoutApiRequest('/api/orders', 'POST', {
      ...address, quoteFingerprint, method: 'COD', idempotencyKey: key,
    }, customer);
    assert.equal(placed.status, 201, await placed.clone().text());
    const { order: { id } } = await placed.json() as { order: { id: string } };
    for (const [version, toStatus] of [[0, 'PROCESSING'], [1, 'SHIPPING'], [2, 'COMPLETED']] as const) {
      const transition = await checkoutApiRequest(`/api/admin/orders/${id}/status`, 'PATCH', {
        expectedVersion: version, toStatus,
      }, admin);
      assert.equal(transition.status, 200, await transition.clone().text());
    }
    const order = await Order.findById(id).exec();
    assert.ok(order);
    assert.equal(order.status, 'COMPLETED');
    assert.ok(order.deliveredAt);
    assert.equal(order.version, 3);
    const payment = await Payment.findOne({ orderId: id });
    assert.ok(payment);
    assert.equal(payment.status, 'PAID');
    assert.equal(payment.verifiedReceivedAmountVnd, order.totalVnd);
    assert.ok(payment.codCollectedAt);
    return { id, orderId: order._id, itemId: order.items[0]!._id, totalVnd: order.totalVnd };
  }

  const knownVariant = await createCheckoutVariant();
  await InventoryCostBalance.create({
    variantId: knownVariant.variantId, onHandQuantitySnapshot: 10n,
    onHandCostVnd: 1_000_000n, costState: 'KNOWN', version: 1,
  });
  const known = await placeAndComplete(knownVariant.variantId, 'TEST_COD_FINANCIAL_KNOWN');

  const missingVariant = await createCheckoutVariant();
  assert.equal(await InventoryCostBalance.countDocuments({ variantId: missingVariant.variantId }), 0);
  const missing = await placeAndComplete(missingVariant.variantId, 'TEST_COD_FINANCIAL_MISSING');

  for (const [label, entry] of [['known', known], ['missing', missing]] as const) {
    assert.equal(await BusinessEvent.countDocuments({ orderId: entry.orderId, kind: 'SALE' }), 1,
      `${label}: SALE must commit once`);
    assert.equal(await BusinessEvent.countDocuments({ orderId: entry.orderId, kind: 'COGS' }), 1,
      `${label}: COGS must commit once`);
    assert.equal(await InventoryIssue.countDocuments({ orderId: entry.orderId }), 1);
    assert.equal(await IssuedLineCostSnapshot.countDocuments({ orderId: entry.orderId }), 1);
    assert.equal(await InventoryCostEvent.countDocuments({ variantId: entry.id === known.id ? knownVariant.variantId : missingVariant.variantId }), 1);
  }
  const knownSale = await BusinessEvent.findOne({ orderId: known.orderId, kind: 'SALE' });
  const knownCogs = await BusinessEvent.findOne({ orderId: known.orderId, kind: 'COGS' });
  const missingSale = await BusinessEvent.findOne({ orderId: missing.orderId, kind: 'SALE' });
  const missingCogs = await BusinessEvent.findOne({ orderId: missing.orderId, kind: 'COGS' });
  assert.equal(knownSale?.amountVnd, 25_000_000n);
  assert.equal(knownSale?.sourceKey, `sale:${known.id}:${known.itemId}`);
  assert.equal(knownSale?.scope, 'UNCLASSIFIED');
  assert.equal(knownCogs?.amountVnd, 200_000n);
  assert.equal(knownCogs?.sourceKey, `cogs:${known.id}:${known.itemId}`);
  assert.equal(missingSale?.amountVnd, 25_000_000n);
  assert.equal(missingSale?.costState, 'INCOMPLETE');
  assert.equal(missingCogs?.amountVnd, null);
  assert.equal(missingCogs?.costState, 'INCOMPLETE');

  const day = vietnamReportDay();
  const query = { from: day, to: day, scope: 'UNCLASSIFIED' };
  const before = await readBusinessReport(query);
  const beforeApiResponse = await checkoutApiRequest(
    `/api/admin/reports/business?from=${day}&to=${day}&scope=UNCLASSIFIED`, 'GET', undefined, admin);
  assert.equal(beforeApiResponse.status, 200);
  const beforeApi = await beforeApiResponse.json() as { summary: Record<string, unknown>; items: unknown[] };

  for (const [entry, key] of [[known, 'TEST_COD_FINANCIAL_KNOWN_REPLAY'],
    [missing, 'TEST_COD_FINANCIAL_MISSING_REPLAY']] as const) {
    assert.equal((await checkoutApiRequest(`/api/admin/orders/${entry.id}/status`, 'PATCH', {
      expectedVersion: 3, toStatus: 'COMPLETED',
    }, admin)).status, 200);
    assert.equal((await Order.findById(entry.id))?.version, 3, `${key}: replay must not bump the order`);
    assert.equal(await BusinessEvent.countDocuments({ orderId: entry.orderId, kind: 'SALE' }), 1);
    assert.equal(await BusinessEvent.countDocuments({ orderId: entry.orderId, kind: 'COGS' }), 1);
    assert.equal((await Payment.findOne({ orderId: entry.id }))?.status, 'PAID');
  }

  const after = await readBusinessReport(query);
  const afterApiResponse = await checkoutApiRequest(
    `/api/admin/reports/business?from=${day}&to=${day}&scope=UNCLASSIFIED`, 'GET', undefined, admin);
  assert.equal(afterApiResponse.status, 200);
  const afterApi = await afterApiResponse.json() as { summary: Record<string, unknown>; items: unknown[] };
  for (const field of ['allGoodsRevenueVnd', 'allDeductionsVnd', 'allNetRevenueVnd',
    'knownCostGoodsRevenueVnd', 'knownCostDeductionsVnd', 'knownCostNetRevenueVnd',
    'knownCostCogsVnd', 'knownCostGrossProfitVnd', 'knownCostGrossMarginPercent',
    'missingCostGoodsRevenueVnd', 'missingCostOrderCount', 'allCogsVnd', 'allGrossProfitVnd',
    'collectedVnd', 'refundedVnd', 'cashDataState', 'cashEventCount', 'costSourceLineCounts'] as const) {
    assert.deepEqual(after.summary[field], before.summary[field], `${field} changes on replay`);
    assert.deepEqual(afterApi.summary[field], beforeApi.summary[field], `API ${field} changes on replay`);
  }
  assert.deepEqual(after.items, before.items);
  assert.deepEqual(afterApi.items, beforeApi.items);

  assert.equal(before.summary.allGoodsRevenueVnd, '50000000');
  assert.equal(before.summary.knownCostGoodsRevenueVnd, '25000000');
  assert.equal(before.summary.missingCostGoodsRevenueVnd, '25000000');
  assert.equal(before.summary.knownCostCogsVnd, '200000');
  assert.equal(before.summary.missingCostOrderCount, 1);
  assert.equal(before.summary.allGrossProfitVnd, null,
    'One incomplete COGS leaves overall gross profit unknown, not zero.');
  assert.equal(before.summary.costSourceLineCounts.GROUNDED, 1);
  assert.equal(before.summary.collectedVnd, '0', 'COD completion is not a provider receipt.');

  const missingResponse = await checkoutApiRequest(
    `/api/admin/reports/business/missing-cost?from=${day}&to=${day}&scope=UNCLASSIFIED`, 'GET', undefined, admin);
  assert.equal(missingResponse.status, 200);
  const missingBody = await missingResponse.json() as {
    totalItems: number; items: Array<{ orderId: string; reason: string }>;
  };
  assert.equal(missingBody.totalItems, 1);
  assert.equal(missingBody.items[0]?.orderId, missing.id);
  assert.match(missingBody.items[0]!.reason, /COGS|giá vốn/i);
});
