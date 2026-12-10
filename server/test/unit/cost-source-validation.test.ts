import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseValuationInput, valuationFingerprint } from '../../src/inventory/cost-valuation-service.js';
import { summarizeBusinessEvents } from '../../src/reports/business-report-math.js';

const variantId = '507f1f77bcf86cd799439011';
const base = {
  variantId,
  expectedOnHand: '5',
  expectedReserved: '1',
  expectedVersion: 0,
  totalCostVnd: '350000',
  reason: 'Giá nhập đã đối chiếu',
  sourceNote: 'Deny cứng phiếu nhập',
  idempotencyKey: 'legacy-grounded-001',
  confirmIncludesPricedReceipts: true,
} as const;

test('legacy grounded declaration stays valid without a costSource field', () => {
  const parsed = parseValuationInput({ ...base });
  assert.equal(parsed.costSource, 'GROUNDED');
  assert.equal(parsed.totalCostVnd, 350000n);
});

test('estimated value requires its own confirmation and cannot claim priced receipts', () => {
  assert.throws(
    () =>
      parseValuationInput({
        ...base,
        costSource: 'ESTIMATED',
        idempotencyKey: 'legacy-estimated-001',
      }),
    /Giá ước tính phải được xác nhận riêng/,
  );
  assert.throws(
    () =>
      parseValuationInput({
        ...base,
        costSource: 'ESTIMATED',
        idempotencyKey: 'legacy-estimated-002',
        confirmEstimatedCost: true,
        confirmIncludesPricedReceipts: true,
      }),
    /Giá ước tính phải được xác nhận riêng/,
  );
  const parsed = parseValuationInput({
    ...base,
    costSource: 'ESTIMATED',
    idempotencyKey: 'legacy-estimated-003',
    confirmEstimatedCost: true,
    confirmIncludesPricedReceipts: undefined,
    reason: 'Ước tính 70% giá bán theo đề xuất đã duyệt',
    sourceNote: 'ESTIMATED_70_PERCENT_OF_CURRENT_PRICE',
  });
  assert.equal(parsed.costSource, 'ESTIMATED');
});

test('fingerprint separates provenance but not confirmation flags', () => {
  const grounded = parseValuationInput({ ...base });
  const estimated = parseValuationInput({
    ...base,
    costSource: 'ESTIMATED',
    confirmIncludesPricedReceipts: undefined,
    confirmEstimatedCost: true,
  });
  assert.notEqual(
    valuationFingerprint('507f191e810c19729de860ea', grounded),
    valuationFingerprint('507f191e810c19729de860ea', estimated),
  );
  assert.equal(
    valuationFingerprint('507f191e810c19729de860ea', grounded),
    valuationFingerprint('507f191e810c19729de860ea', { ...grounded }),
  );
});

test('estimated COGS is labelled without changing order scope semantics', () => {
  const summary = summarizeBusinessEvents([
    {
      kind: 'SALE',
      orderId: 'o1',
      orderItemId: 'l1',
      amountVnd: 1_000n,
      costState: 'KNOWN',
      costSource: 'ESTIMATED',
    },
    {
      kind: 'COGS',
      orderId: 'o1',
      orderItemId: 'l1',
      amountVnd: 700n,
      costState: 'KNOWN',
      costSource: 'ESTIMATED',
    },
  ]);
  assert.equal(summary.knownCostGrossProfitVnd, '300');
  assert.deepEqual(summary.costSourceLineCounts, { GROUNDED: 0, ESTIMATED: 1 });
  assert.match(summary.costProvenanceNote, /ƯỚC TÍNH/);
});
