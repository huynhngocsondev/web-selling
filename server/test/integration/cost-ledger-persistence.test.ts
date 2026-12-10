import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import CostValuationDeclaration from '../../src/models/CostValuationDeclaration.js';
import ReportScopeClassification from '../../src/models/ReportScopeClassification.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import User from '../../src/models/User.js';
import { declareCurrentCost } from '../../src/inventory/cost-valuation-service.js';
import { clearInventoryTestMongo, connectInventoryTestMongo } from '../helpers/inventory-mongo.js';

let ownsEmptyTestDatabase = false;
test.before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  const connection = await connectInventoryTestMongo();
  assert.ok(connection.db);
  for (const collection of await connection.db.listCollections().toArray()) {
    assert.equal(
      await connection.db.collection(collection.name).countDocuments(),
      0,
      'Refusing nonempty _test database.',
    );
  }
  ownsEmptyTestDatabase = true;
  await Promise.all([
    InventoryCostBalance.init(),
    InventoryCostEvent.init(),
    IssuedLineCostSnapshot.init(),
    BusinessEvent.init(),
    CostValuationDeclaration.init(),
    ReportScopeClassification.init(),
  ]);
});
test.after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  if (mongoose.connection.readyState !== 1) return;
  if (ownsEmptyTestDatabase) await clearInventoryTestMongo();
  else await mongoose.disconnect();
});

test('TC-01/05: MongoDB keeps exact int64 cost and unique variant/source identities', async () => {
  const variantId = new Types.ObjectId();
  const max = 9_223_372_036_854_775_807n;
  await InventoryCostBalance.create({
    variantId,
    onHandQuantitySnapshot: 1n,
    costState: 'KNOWN',
    onHandCostVnd: max,
    version: 0,
  });
  const persisted = await InventoryCostBalance.findOne({ variantId }).exec();
  assert.equal(persisted?.onHandCostVnd, max);
  assert.equal(typeof persisted?.onHandCostVnd, 'bigint');
  await assert.rejects(
    InventoryCostBalance.create({
      variantId,
      onHandQuantitySnapshot: 1n,
      costState: 'KNOWN',
      onHandCostVnd: 1n,
      version: 0,
    }),
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
  );

  const sourceId = new Types.ObjectId();
  const record = {
    sourceKey: 'cost:receipt:line:1',
    sourceType: 'RECEIPT',
    sourceId,
    eventKind: 'RECEIPT',
    variantId,
    deltaQuantity: 1n,
    deltaCostVnd: max,
    onHandAfter: 1n,
    costState: 'KNOWN',
    costAfter: max,
  } as const;
  await InventoryCostEvent.create(record);
  await assert.rejects(
    InventoryCostEvent.create(record),
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
  );
  assert.equal(await InventoryCostEvent.countDocuments({ variantId }), 1);
});

test('TC-07: a failed transaction cannot leave a half-written issue snapshot/ledger', async () => {
  const variantId = new Types.ObjectId();
  const issueId = new Types.ObjectId();
  const issueLineId = new Types.ObjectId();
  await assert.rejects(
    mongoose.connection.transaction(async (session) => {
      await IssuedLineCostSnapshot.create(
        [
          {
            issueId,
            issueLineId,
            variantId,
            quantity: 2n,
            costState: 'INCOMPLETE',
            allocatedCostVnd: null,
          },
        ],
        { session },
      );
      await InventoryCostEvent.create(
        [
          {
            sourceKey: 'cost:rollback:test',
            sourceType: 'ISSUE',
            sourceId: issueId,
            sourceLineId: issueLineId,
            eventKind: 'ISSUE',
            variantId,
            deltaQuantity: -2n,
            deltaCostVnd: null,
            onHandAfter: 1n,
            costState: 'INCOMPLETE',
            costAfter: null,
          },
        ],
        { session },
      );
      throw new Error('TEST_ONLY_ROLLBACK');
    }),
    /TEST_ONLY_ROLLBACK/,
  );
  assert.equal(await IssuedLineCostSnapshot.countDocuments({ issueLineId }), 0);
  assert.equal(await InventoryCostEvent.countDocuments({ sourceKey: 'cost:rollback:test' }), 0);
});

test('TC-03b/20: purchase draft retains approval and exact zero evidence without modifying stock', async () => {
  const variantId = new Types.ObjectId();
  const actorId = new Types.ObjectId();
  const receipt = await InventoryReceipt.create({
    receiptCode: 'TEST_COST_DRAFT_ONLY_012',
    kind: 'RECEIPT',
    status: 'DRAFT',
    createdBy: actorId,
    lines: [
      {
        variantId,
        skuSnapshot: 'TEST_COST_ONLY_012',
        quantity: 2n,
        costOrigin: 'PURCHASE',
        unitCostVnd: 0n,
        zeroCostReason: 'Hàng tặng',
        zeroCostSource: 'Biên bản #012',
        priceApproval: 'APPROVED',
        approvedQuantity: 2n,
      },
    ],
  });
  const saved = await InventoryReceipt.findById(receipt._id).exec();
  assert.equal(saved?.lines[0]?.unitCostVnd, 0n);
  assert.equal(saved?.lines[0]?.approvedQuantity, 2n);
  assert.equal(saved?.lines[0]?.zeroCostSource, 'Biên bản #012');
  assert.equal(saved?.status, 'DRAFT');
  assert.equal(await InventoryBalance.countDocuments({ variantId }), 0);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId }), 0);
});

test('TC-24: a known sale amount can coexist with unknown COGS without inventing a zero', async () => {
  const orderId = new Types.ObjectId();
  const orderItemId = new Types.ObjectId();
  const sale = await BusinessEvent.create({
    sourceKey: 'sale:missing:1',
    sourceType: 'ORDER',
    sourceId: orderId,
    kind: 'SALE',
    orderId,
    orderItemId,
    variantId: new Types.ObjectId(),
    quantity: 1n,
    amountVnd: 500_000n,
    costState: 'INCOMPLETE',
    scope: 'UNCLASSIFIED',
    effectiveAt: new Date(),
  });
  const cogs = await BusinessEvent.create({
    sourceKey: 'cogs:missing:1',
    sourceType: 'ORDER',
    sourceId: orderId,
    kind: 'COGS',
    orderId,
    orderItemId,
    variantId: sale.variantId,
    quantity: 1n,
    amountVnd: null,
    costState: 'INCOMPLETE',
    scope: 'UNCLASSIFIED',
    effectiveAt: new Date(),
  });
  assert.equal(sale.amountVnd, 500_000n);
  assert.equal(cogs.amountVnd, null);
  await assert.rejects(
    BusinessEvent.create({
      sourceKey: 'sale:missing:1',
      sourceType: 'ORDER',
      sourceId: orderId,
      kind: 'SALE',
      orderId,
      orderItemId,
      variantId: sale.variantId,
      quantity: 1n,
      amountVnd: 500_000n,
      costState: 'INCOMPLETE',
      scope: 'UNCLASSIFIED',
      effectiveAt: new Date(),
    }),
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
  );
});

test('TC-01/19: ADMIN declares value of the whole onHand including reserved; replay and stale stock are fenced', async () => {
  const variantId = new Types.ObjectId();
  const admin = await User.create({
    email: 'cost-valuation-admin@example.test',
    passwordHash: 'test-only-hash',
    displayName: 'Cost Test Admin',
    role: 'ADMIN',
    isActive: true,
  });
  const staff = await User.create({
    email: 'cost-valuation-staff@example.test',
    passwordHash: 'test-only-hash',
    displayName: 'Cost Test Staff',
    role: 'STAFF',
    isActive: true,
  });
  const stock = await InventoryBalance.create({
    variantId,
    onHand: 4n,
    reserved: 2n,
    openingStatus: 'OPENING_RECORDED',
  });
  const request = {
    variantId: String(variantId),
    expectedOnHand: '4',
    expectedReserved: '2',
    expectedVersion: 0,
    totalCostVnd: '0',
    reason: 'Quà tặng có chứng từ',
    sourceNote: 'Biên bản kiểm kê #001',
    idempotencyKey: 'cost-valuation-test-0001',
    confirmIncludesPricedReceipts: true,
  };
  await assert.rejects(
    declareCurrentCost(String(staff._id), request),
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'status' in error && error.status === 403,
  );
  assert.equal(await InventoryCostBalance.countDocuments({ variantId }), 0);
  const first = await declareCurrentCost(String(admin._id), request);
  assert.equal(first.idempotent, false);
  assert.equal(first.costState, 'KNOWN');
  assert.equal(first.onHandCostVnd, '0');
  assert.equal((await InventoryBalance.findById(stock._id))?.onHand, 4n);
  assert.equal((await InventoryBalance.findById(stock._id))?.reserved, 2n);
  const replay = await declareCurrentCost(String(admin._id), request);
  assert.equal(replay.idempotent, true);
  assert.equal(replay.id, first.id);
  await assert.rejects(declareCurrentCost(String(admin._id), { ...request, totalCostVnd: '1' }));
  assert.equal(await CostValuationDeclaration.countDocuments({ variantId }), 1);
  assert.equal((await CostValuationDeclaration.findOne({ variantId }))?.includesPricedReceipts, true);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId, eventKind: 'VALUATION' }), 1);
  const valuationEvent = await InventoryCostEvent.findOne({ variantId, eventKind: 'VALUATION' }).exec();
  assert.equal(valuationEvent?.deltaQuantity, 0n);
  assert.equal(
    valuationEvent?.deltaCostVnd,
    null,
    'An unknown former value cannot have a known numeric delta.',
  );
  await assert.rejects(
    declareCurrentCost(String(admin._id), { ...request, idempotencyKey: 'cost-valuation-test-0002' }),
  );
  assert.equal(await CostValuationDeclaration.countDocuments({ variantId }), 1);
  const changingVariantId = new Types.ObjectId();
  await InventoryBalance.create({
    variantId: changingVariantId,
    onHand: 5n,
    reserved: 1n,
    openingStatus: 'OPENING_RECORDED',
  });
  await assert.rejects(
    declareCurrentCost(String(admin._id), {
      ...request,
      variantId: String(changingVariantId),
      idempotencyKey: 'cost-valuation-test-stale',
      expectedOnHand: '4',
    }),
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'status' in error && error.status === 409,
  );
  assert.equal(await CostValuationDeclaration.countDocuments({ variantId: changingVariantId }), 0);
  assert.equal(await InventoryCostBalance.countDocuments({ variantId: changingVariantId }), 0);
});

test('TC-19: competing valuations for the same SKU cannot both commit', async () => {
  const variantId = new Types.ObjectId();
  await InventoryBalance.create({ variantId, onHand: 2n, reserved: 1n, openingStatus: 'OPENING_RECORDED' });
  const admin = await User.findOne({ email: 'cost-valuation-admin@example.test' }).exec();
  assert.ok(admin);
  const request = {
    variantId: String(variantId),
    expectedOnHand: '2',
    expectedReserved: '1',
    expectedVersion: 0,
    totalCostVnd: '901',
    reason: 'Đối chiếu hàng tồn có căn cứ',
    sourceNote: 'Biên bản kiểm kê #002',
    confirmIncludesPricedReceipts: true,
  };
  const outcomes = await Promise.allSettled([
    declareCurrentCost(String(admin._id), { ...request, idempotencyKey: 'cost-valuation-race-001' }),
    declareCurrentCost(String(admin._id), {
      ...request,
      totalCostVnd: '902',
      idempotencyKey: 'cost-valuation-race-002',
    }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'rejected').length, 1);
  assert.equal(await CostValuationDeclaration.countDocuments({ variantId }), 1);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId, eventKind: 'VALUATION' }), 1);
  assert.equal((await InventoryBalance.findOne({ variantId }))?.onHand, 2n);
  assert.equal((await InventoryBalance.findOne({ variantId }))?.reserved, 1n);
  const cost = await InventoryCostBalance.findOne({ variantId }).exec();
  assert.equal(cost?.costState, 'KNOWN');
  assert.ok(cost?.onHandCostVnd === 901n || cost?.onHandCostVnd === 902n);
});

test('Gate: valuation service rejects non-test runtime before any write', async () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';
    await assert.rejects(
      declareCurrentCost(String(new Types.ObjectId()), {}),
      (error: unknown) =>
        typeof error === 'object' && error !== null && 'status' in error && error.status === 503,
    );
  } finally {
    process.env.NODE_ENV = previous;
  }
});
