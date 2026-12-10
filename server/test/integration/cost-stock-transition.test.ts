import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import { recordCostForStockChange } from '../../src/inventory/cost-stock-transition.js';
import { clearInventoryTestMongo, connectInventoryTestMongo } from '../helpers/inventory-mongo.js';

let ownsDatabase = false;
before(async () => {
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
  ownsDatabase = true;
  await Promise.all([InventoryBalance.init(), InventoryCostBalance.init(), InventoryCostEvent.init()]);
});
after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  if (mongoose.connection.readyState !== 1) return;
  if (ownsDatabase) await clearInventoryTestMongo();
  else await mongoose.disconnect();
});

const input = (
  variantId: Types.ObjectId,
  sourceId: Types.ObjectId,
  beforeOnHand: bigint,
  afterOnHand: bigint,
  change: 'ISSUE' | 'PRICED_RECEIPT' | 'UNKNOWN_RECEIPT' | 'ORIGINAL_COST_RETURN',
  incomingCostVnd?: bigint,
) => ({
  variantId,
  sourceId,
  sourceLineId: new Types.ObjectId(),
  sourceKey: `cost:test:${sourceId}`,
  sourceType: 'TEST_ONLY',
  eventKind: change,
  beforeOnHand,
  afterOnHand,
  change,
  ...(incomingCostVnd === undefined ? {} : { incomingCostVnd }),
});

test('TC-05/07: stock CAS and cost event/snapshot of an issue commit or roll back together', async () => {
  const variantId = new Types.ObjectId();
  const stock = await InventoryBalance.create({
    variantId,
    onHand: 10n,
    reserved: 2n,
    openingStatus: 'OPENING_RECORDED',
  });
  await InventoryCostBalance.create({
    variantId,
    onHandQuantitySnapshot: 10n,
    costState: 'KNOWN',
    onHandCostVnd: 1_000_003n,
    version: 0,
  });
  const first = input(variantId, new Types.ObjectId(), 10n, 7n, 'ISSUE');
  await assert.rejects(
    mongoose.connection.transaction(async (session) => {
      assert.equal(
        (
          await InventoryBalance.updateOne(
            { _id: stock._id, onHand: 10n },
            { $inc: { onHand: -3n } },
            { session },
          )
        ).modifiedCount,
        1,
      );
      const result = await recordCostForStockChange(first, session);
      assert.equal(result.issuedCostVnd, 300_000n);
      throw new Error('TEST_ONLY_ABORT_AFTER_COST');
    }),
    /TEST_ONLY_ABORT_AFTER_COST/,
  );
  assert.equal((await InventoryBalance.findById(stock._id))?.onHand, 10n);
  assert.equal((await InventoryCostBalance.findOne({ variantId }))?.onHandCostVnd, 1_000_003n);
  assert.equal(await InventoryCostEvent.countDocuments({ sourceKey: first.sourceKey }), 0);
  await mongoose.connection.transaction(async (session) => {
    assert.equal(
      (
        await InventoryBalance.updateOne(
          { _id: stock._id, onHand: 10n },
          { $inc: { onHand: -3n } },
          { session },
        )
      ).modifiedCount,
      1,
    );
    assert.equal((await recordCostForStockChange(first, session)).issuedCostVnd, 300_000n);
  });
  assert.equal((await InventoryCostBalance.findOne({ variantId }))?.onHandCostVnd, 700_003n);
  assert.equal((await InventoryCostBalance.findOne({ variantId }))?.onHandQuantitySnapshot, 7n);
  assert.equal(await InventoryCostEvent.countDocuments({ sourceKey: first.sourceKey }), 1);
});

test('TC-05/30: ESTIMATED provenance survives exhausting stock and the next priced receipt', async () => {
  const variantId = new Types.ObjectId();
  const stock = await InventoryBalance.create({
    variantId,
    onHand: 2n,
    reserved: 0n,
    openingStatus: 'OPENING_RECORDED',
  });
  await InventoryCostBalance.create({
    variantId,
    onHandQuantitySnapshot: 2n,
    costState: 'KNOWN',
    onHandCostVnd: 200n,
    costSource: 'ESTIMATED',
    version: 0,
  });
  const issueId = new Types.ObjectId();
  await mongoose.connection.transaction(async (session) => {
    assert.equal(
      (
        await InventoryBalance.updateOne(
          { _id: stock._id, onHand: 2n },
          { $set: { onHand: 0n } },
          { session },
        )
      ).modifiedCount,
      1,
    );
    const result = await recordCostForStockChange(input(variantId, issueId, 2n, 0n, 'ISSUE'), session);
    assert.equal(result.costSource, 'ESTIMATED');
  });
  assert.equal((await InventoryCostBalance.findOne({ variantId }))?.costSource, 'ESTIMATED');
  assert.equal(
    (await InventoryCostEvent.findOne({ sourceKey: `cost:test:${issueId}` }))?.costSource,
    'ESTIMATED',
  );
  const receiptId = new Types.ObjectId();
  await mongoose.connection.transaction(async (session) => {
    assert.equal(
      (
        await InventoryBalance.updateOne(
          { _id: stock._id, onHand: 0n },
          { $set: { onHand: 1n } },
          { session },
        )
      ).modifiedCount,
      1,
    );
    const result = await recordCostForStockChange(
      input(variantId, receiptId, 0n, 1n, 'PRICED_RECEIPT', 100n),
      session,
    );
    assert.equal(result.costSource, 'ESTIMATED');
  });
  assert.equal((await InventoryCostBalance.findOne({ variantId }))?.costSource, 'ESTIMATED');
  assert.equal(
    (await InventoryCostEvent.findOne({ sourceKey: `cost:test:${receiptId}` }))?.costSource,
    'ESTIMATED',
  );
});

test('TC-16–18: legacy stock missing cost stays INCOMPLETE; zero-stock epoch and unknown returned stock remain distinct', async () => {
  const variantId = new Types.ObjectId();
  const stock = await InventoryBalance.create({
    variantId,
    onHand: 2n,
    reserved: 0n,
    openingStatus: 'OPENING_RECORDED',
  });
  for (const [beforeQty, afterQty, change, cost] of [
    [2n, 1n, 'ISSUE', null],
    [1n, 0n, 'ISSUE', null],
    [0n, 1n, 'UNKNOWN_RECEIPT', null],
  ] as const) {
    await mongoose.connection.transaction(async (session) => {
      assert.equal(
        (
          await InventoryBalance.updateOne(
            { _id: stock._id, onHand: beforeQty },
            { $set: { onHand: afterQty } },
            { session },
          )
        ).modifiedCount,
        1,
      );
      const result = await recordCostForStockChange(
        input(variantId, new Types.ObjectId(), beforeQty, afterQty, change),
        session,
      );
      assert.equal(result.issuedCostVnd, cost);
    });
  }
  const cost = await InventoryCostBalance.findOne({ variantId });
  assert.equal(cost?.costState, 'INCOMPLETE');
  assert.equal(cost?.onHandCostVnd, null);
  const events = await InventoryCostEvent.find({ variantId }).sort({ createdAt: 1 }).exec();
  assert.deepEqual(
    events.map((event) => event.costState),
    ['INCOMPLETE', 'KNOWN', 'INCOMPLETE'],
  );
  assert.deepEqual(
    events.map((event) => event.costAfter),
    [null, 0n, null],
  );
});

test('TC-04/07: incorrect stock after-value or source replay aborts the whole stock write', async () => {
  const variantId = new Types.ObjectId();
  const stock = await InventoryBalance.create({
    variantId,
    onHand: 0n,
    reserved: 0n,
    openingStatus: 'OPENING_RECORDED',
  });
  const receipt = input(variantId, new Types.ObjectId(), 0n, 1n, 'PRICED_RECEIPT', 10n);
  await assert.rejects(
    mongoose.connection.transaction(async (session) => recordCostForStockChange(receipt, session)),
  );
  await mongoose.connection.transaction(async (session) => {
    await InventoryBalance.updateOne({ _id: stock._id, onHand: 0n }, { $set: { onHand: 1n } }, { session });
    await recordCostForStockChange(receipt, session);
  });
  await assert.rejects(
    mongoose.connection.transaction(async (session) => {
      await InventoryBalance.updateOne({ _id: stock._id, onHand: 1n }, { $set: { onHand: 2n } }, { session });
      await recordCostForStockChange({ ...receipt, beforeOnHand: 1n, afterOnHand: 2n }, session);
    }),
  );
  assert.equal((await InventoryBalance.findById(stock._id))?.onHand, 1n);
  assert.equal(await InventoryCostEvent.countDocuments({ sourceKey: receipt.sourceKey }), 1);
});

test('TC-08/18: physical return carries original issue cost, never current selling price or a guessed zero', async () => {
  const variantId = new Types.ObjectId();
  const stock = await InventoryBalance.create({
    variantId,
    onHand: 0n,
    reserved: 0n,
    openingStatus: 'OPENING_RECORDED',
  });
  const original = input(variantId, new Types.ObjectId(), 0n, 1n, 'ORIGINAL_COST_RETURN');
  await mongoose.connection.transaction(async (session) => {
    await InventoryBalance.updateOne({ _id: stock._id, onHand: 0n }, { $set: { onHand: 1n } }, { session });
    const result = await recordCostForStockChange(
      { ...original, change: 'ORIGINAL_COST_RETURN', incomingCostVnd: 300_001n },
      session,
    );
    assert.equal(result.onHandCostVnd, 300_001n);
  });
  assert.equal((await InventoryCostBalance.findOne({ variantId }))?.costState, 'KNOWN');
  await mongoose.connection.transaction(async (session) => {
    await InventoryBalance.updateOne({ _id: stock._id, onHand: 1n }, { $set: { onHand: 2n } }, { session });
    const result = await recordCostForStockChange(
      {
        ...input(variantId, new Types.ObjectId(), 1n, 2n, 'UNKNOWN_RECEIPT'),
        change: 'ORIGINAL_COST_RETURN',
        incomingCostVnd: null,
      },
      session,
    );
    assert.equal(result.onHandCostVnd, null);
  });
  assert.equal((await InventoryCostBalance.findOne({ variantId }))?.costState, 'INCOMPLETE');
});
