import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import CostValuationDeclaration from '../../src/models/CostValuationDeclaration.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import ReportScopeClassification from '../../src/models/ReportScopeClassification.js';

const id = () => new Types.ObjectId();

test('TC-01/18: cost balance distinguishes unknown from genuinely known zero', async () => {
  const variantId = id();
  const missing = new InventoryCostBalance({
    variantId,
    onHandQuantitySnapshot: 3n,
    costState: 'INCOMPLETE',
    onHandCostVnd: null,
    version: 0,
  });
  await missing.validate();
  const zero = new InventoryCostBalance({
    variantId,
    onHandQuantitySnapshot: 3n,
    costState: 'KNOWN',
    onHandCostVnd: 0n,
    version: 0,
  });
  await zero.validate();
  await assert.rejects(
    new InventoryCostBalance({
      variantId,
      onHandQuantitySnapshot: 3n,
      costState: 'INCOMPLETE',
      onHandCostVnd: 0n,
      version: 0,
    }).validate(),
  );
  await assert.rejects(
    new InventoryCostBalance({
      variantId,
      onHandQuantitySnapshot: 0n,
      costState: 'KNOWN',
      onHandCostVnd: 1n,
      version: 0,
    }).validate(),
  );
  assert.ok(
    InventoryCostBalance.schema.indexes().some(([keys, options]) => keys.variantId === 1 && options.unique),
  );
});

test('TC-04/20: valuation declaration and cost event reject overflow, missing source or fake zero', async () => {
  const valid = new CostValuationDeclaration({
    variantId: id(),
    onHandSnapshot: 10n,
    reservedSnapshot: 2n,
    declaredTotalCostVnd: 0n,
    reason: 'Hàng tặng có chứng từ',
    sourceNote: 'Biên bản nội bộ',
    actorId: id(),
    operationKey: 'valuation:test:0001',
    payloadFingerprint: 'valid-test-fingerprint',
    includesPricedReceipts: true,
  });
  await valid.validate();
  await assert.rejects(
    new CostValuationDeclaration({
      variantId: id(),
      onHandSnapshot: 10n,
      reservedSnapshot: 2n,
      declaredTotalCostVnd: 0n,
      reason: 'Quà tặng',
      sourceNote: 'Biên bản',
      actorId: id(),
      operationKey: 'valuation:test:0003',
      payloadFingerprint: 'missing-confirmation',
      includesPricedReceipts: false,
    }).validate(),
  );
  await assert.rejects(
    new CostValuationDeclaration({
      variantId: id(),
      onHandSnapshot: 10n,
      reservedSnapshot: 11n,
      declaredTotalCostVnd: 0n,
      reason: '',
      sourceNote: '',
      actorId: id(),
      operationKey: 'valuation:test:0002',
    }).validate(),
  );
  await assert.rejects(
    new InventoryCostEvent({
      variantId: id(),
      sourceType: 'RECEIPT',
      sourceId: id(),
      eventKind: 'RECEIPT',
      sourceKey: 'test:oversize',
      deltaQuantity: 1n,
      deltaCostVnd: 9_223_372_036_854_775_808n,
      onHandAfter: 1n,
      costState: 'KNOWN',
      costAfter: 0n,
    }).validate(),
  );
});

test('TC-07/24: issue and business sources have unique identities and immutable classification', async () => {
  const issueIndexes = IssuedLineCostSnapshot.schema.indexes();
  assert.ok(issueIndexes.some(([keys, options]) => keys.issueLineId === 1 && options.unique));
  assert.ok(
    InventoryCostEvent.schema.indexes().some(([keys, options]) => keys.sourceKey === 1 && options.unique),
  );
  assert.ok(BusinessEvent.schema.indexes().some(([keys, options]) => keys.sourceKey === 1 && options.unique));
  await new IssuedLineCostSnapshot({
    issueId: id(),
    issueLineId: id(),
    variantId: id(),
    quantity: 1n,
    costState: 'INCOMPLETE',
    allocatedCostVnd: null,
  }).validate();
  await assert.rejects(
    new IssuedLineCostSnapshot({
      issueId: id(),
      issueLineId: id(),
      variantId: id(),
      quantity: 1n,
      costState: 'INCOMPLETE',
      allocatedCostVnd: 0n,
    }).validate(),
  );
  await new ReportScopeClassification({
    orderId: id(),
    scope: 'UNCLASSIFIED',
    originEvidence: 'Dữ liệu lịch sử chưa có nguồn phân loại',
    actorId: id(),
    operationKey: 'scope:test:0001',
    requestFingerprint: 'a'.repeat(64),
  }).validate();
  await new BusinessEvent({
    sourceKey: 'sale:missing-cost:test',
    sourceType: 'ORDER',
    sourceId: id(),
    kind: 'SALE',
    orderId: id(),
    orderItemId: id(),
    variantId: id(),
    quantity: 1n,
    amountVnd: 2_000_000n,
    costState: 'INCOMPLETE',
    scope: 'UNCLASSIFIED',
    effectiveAt: new Date(),
  }).validate();
  await assert.rejects(
    new BusinessEvent({
      sourceKey: 'cogs:missing-cost:test',
      sourceType: 'ORDER',
      sourceId: id(),
      kind: 'COGS',
      orderId: id(),
      orderItemId: id(),
      variantId: id(),
      quantity: 1n,
      amountVnd: 0n,
      costState: 'INCOMPLETE',
      scope: 'UNCLASSIFIED',
      effectiveAt: new Date(),
    }).validate(),
  );
});
