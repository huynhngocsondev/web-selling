import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import DeliveryLossBatch from '../../src/models/DeliveryLossBatch.js';
import FailedDeliveryReturn from '../../src/models/FailedDeliveryReturn.js';
import CostValuationDeclaration from '../../src/models/CostValuationDeclaration.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import ReportScopeClassification from '../../src/models/ReportScopeClassification.js';
import { clearCheckoutTestMongo, connectCheckoutTestMongo } from '../helpers/checkout-mongo.js';

const database = 'webselling_auth_checkout_cost_index_test';
const expected = new Map([
  [InventoryCostBalance, ['uniq_cost_balance_variant']],
  [CostValuationDeclaration, ['uniq_cost_valuation_operation', 'cost_valuation_variant_date']],
  [InventoryCostEvent, ['uniq_cost_event_source', 'cost_event_variant_date']],
  [IssuedLineCostSnapshot, ['uniq_issued_line_cost', 'issued_line_order_item_cost']],
  [
    BusinessEvent,
    [
      'uniq_business_event_source',
      'business_event_scope_date_kind',
      'business_event_report_date_id_kind',
      'business_event_order_item_kind',
    ],
  ],
  [ReportScopeClassification, ['uniq_report_scope_operation', 'uniq_report_scope_order_initial']],
  [DeliveryLossBatch, ['uniq_delivery_loss_request', 'delivery_loss_order_date']],
  [FailedDeliveryReturn, ['uniq_failed_delivery_return_key', 'failed_delivery_return_order_history']],
]);

before(async () => {
  assert.equal(process.env.AUTH_TEST_DATABASE, database);
  assert.equal(process.env.NODE_ENV, 'test');
  await connectCheckoutTestMongo();
});

after(async () => {
  await clearCheckoutTestMongo();
});

test('012 cost models create their guarded unique/query indexes only on the disposable _test database', async () => {
  for (const [model, names] of expected) {
    await model.init();
    const indexes = await mongoose.connection.db!.collection(model.collection.name).indexes();
    const actual = indexes.map((index) => index.name);
    for (const name of names)
      assert.ok(actual.includes(name), `${model.modelName} missing ${name}: ${actual.join(',')}`);
    assert.ok(
      indexes.some((index) => index.unique === true),
      `${model.modelName} must keep a unique identity index`,
    );
  }
});

test('append-only identity paths are immutable on every 012 write model and cannot be changed by a direct update', async () => {
  const appendOnly = new Map<unknown, string[]>([
    [InventoryCostBalance, ['variantId', 'costSource']],
    [
      CostValuationDeclaration,
      ['variantId', 'declaredTotalCostVnd', 'costSource', 'operationKey', 'payloadFingerprint'],
    ],
    [
      InventoryCostEvent,
      [
        'sourceKey',
        'sourceType',
        'sourceId',
        'variantId',
        'deltaQuantity',
        'deltaCostVnd',
        'costSource',
        'effectiveAt',
      ],
    ],
    [
      IssuedLineCostSnapshot,
      ['issueId', 'issueLineId', 'orderId', 'orderItemId', 'variantId', 'allocatedCostVnd', 'costSource'],
    ],
    [
      BusinessEvent,
      ['sourceKey', 'kind', 'orderId', 'skuSnapshot', 'amountVnd', 'costSource', 'scope', 'effectiveAt'],
    ],
    [ReportScopeClassification, ['orderId', 'scope', 'originEvidence', 'operationKey', 'requestFingerprint']],
    [DeliveryLossBatch, ['orderId', 'idempotencyKey', 'requestFingerprint', 'actorId']],
    [FailedDeliveryReturn, ['orderId', 'idempotencyKey', 'requestFingerprint', 'actorId']],
  ]);
  for (const [model, paths] of appendOnly) {
    const schema = (
      model as { schema: { path(name: string): { options: { immutable?: boolean } } | undefined } }
    ).schema;
    for (const path of paths) {
      assert.equal(
        schema.path(path)?.options.immutable,
        true,
        `${(model as { modelName: string }).modelName}.${path} must be append-only`,
      );
    }
  }

  const sourceId = new Types.ObjectId();
  const created = await BusinessEvent.create({
    sourceKey: 'TEST_ONLY_APPEND_ONLY_012',
    sourceType: 'TEST_ONLY',
    sourceId,
    kind: 'NON_SALE_ISSUE',
    quantity: 1n,
    amountVnd: 0n,
    costState: 'KNOWN',
    costSource: 'GROUNDED',
    scope: 'UNCLASSIFIED',
    effectiveAt: new Date(),
  });
  await BusinessEvent.updateOne(
    { _id: created._id },
    {
      $set: {
        sourceKey: 'TEST_ONLY_MUTATED',
        kind: 'SALE',
        amountVnd: 999_999n,
        costSource: 'ESTIMATED',
        scope: 'REAL',
      },
    },
  );
  const after = await BusinessEvent.findById(created._id).lean();
  assert.ok(after);
  assert.deepEqual(
    {
      sourceKey: after.sourceKey,
      kind: after.kind,
      amountVnd: String(after.amountVnd),
      costSource: after.costSource,
      scope: after.scope,
    },
    {
      sourceKey: 'TEST_ONLY_APPEND_ONLY_012',
      kind: 'NON_SALE_ISSUE',
      amountVnd: '0',
      costSource: 'GROUNDED',
      scope: 'UNCLASSIFIED',
    },
    'A direct write path cannot mutate an append-only business event identity.',
  );
});
