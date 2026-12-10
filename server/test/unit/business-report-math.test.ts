import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  summarizeBusinessEvents,
  summarizeReportPayments,
  vietnamDayBounds,
} from '../../src/reports/business-report-math.js';

test('TC-25/30: all revenue stays visible while only known-cost subgroup has gross profit', () => {
  const summary = summarizeBusinessEvents([
    { kind: 'SALE', orderId: 'known', orderItemId: 'a', amountVnd: 1_000n, costState: 'KNOWN' },
    { kind: 'COGS', orderId: 'known', orderItemId: 'a', amountVnd: 600n, costState: 'KNOWN' },
    { kind: 'SALE', orderId: 'missing', orderItemId: 'b', amountVnd: 2_000n, costState: 'INCOMPLETE' },
    { kind: 'COGS', orderId: 'missing', orderItemId: 'b', amountVnd: null, costState: 'INCOMPLETE' },
  ]);
  assert.equal(summary.allGoodsRevenueVnd, '3000');
  assert.equal(summary.knownCostGoodsRevenueVnd, '1000');
  assert.equal(summary.missingCostGoodsRevenueVnd, '2000');
  assert.equal(summary.knownCostGrossProfitVnd, '400');
  assert.equal(summary.knownCostGrossMarginPercent, '40.00');
  assert.equal(summary.allCogsVnd, null);
  assert.equal(summary.allGrossProfitVnd, null);
  assert.equal(summary.missingCostOrderCount, 1);
});

test('TC-30: a sale marked known without its matching COGS cannot produce a fabricated gross profit', () => {
  const summary = summarizeBusinessEvents([
    { kind: 'SALE', orderId: 'o1', orderItemId: 'line1', amountVnd: 1_000n, costState: 'KNOWN' },
  ]);
  assert.equal(summary.allGoodsRevenueVnd, '1000');
  assert.equal(summary.allGrossProfitVnd, null);
  assert.equal(summary.knownCostGoodsRevenueVnd, '0');
  assert.equal(summary.missingCostGoodsRevenueVnd, '1000');
  assert.equal(summary.missingCostOrderCount, 1);
  assert.equal(summary.knownCostGrossProfitVnd, '0');
});

test('TC-24/25: decision deductions, compensation and unallocated amounts stay separate from refunds', () => {
  const result = summarizeBusinessEvents([
    { kind: 'SALE', orderId: 'o1', orderItemId: 'a', amountVnd: 1_000n, costState: 'KNOWN' },
    { kind: 'COGS', orderId: 'o1', orderItemId: 'a', amountVnd: 400n, costState: 'KNOWN' },
    { kind: 'SALES_DEDUCTION', orderId: 'o1', orderItemId: 'a', amountVnd: 200n, costState: 'KNOWN' },
    { kind: 'DEDUCTION_COMPENSATION', orderId: 'o1', orderItemId: 'a', amountVnd: -50n, costState: 'KNOWN' },
    {
      kind: 'SALES_DEDUCTION',
      orderId: 'o1',
      orderItemId: null,
      amountVnd: 40n,
      costState: 'NOT_APPLICABLE',
    },
  ]);
  assert.equal(result.allDeductionsVnd, '190');
  assert.equal(result.unattributedDeductionVnd, '40');
  assert.equal(result.knownCostDeductionsVnd, '150');
  assert.equal(result.knownCostGrossProfitVnd, '450');
  assert.equal(result.allGrossProfitVnd, null, 'unattributed deduction must not be guessed into known group');
});

test('P3: confirmed cash is separate from revenue and replayed transfers count once', () => {
  const summary = summarizeReportPayments([
    { kind: 'COLLECTED', eventId: 'r1', identity: 'vnpay:tx-1', amountVnd: 1_000n },
    { kind: 'COLLECTED', eventId: 'r2', identity: 'vnpay:tx-1', amountVnd: 1_000n },
    { kind: 'REFUNDED', eventId: 'f1', identity: 'bank:ref-1', amountVnd: 200n },
    { kind: 'REFUNDED', eventId: 'f2', identity: 'cash:voucher-1', amountVnd: 100n },
  ]);
  assert.equal(summary.collectedVnd, '1000');
  assert.equal(summary.refundedVnd, '300');
  assert.equal(summary.cashDataState, 'COMPLETE');
  assert.equal(summary.cashEventCount, 4);
});

test('P3: conflicting transfer evidence makes cash metrics unknown, not zero', () => {
  const summary = summarizeReportPayments([
    { kind: 'REFUNDED', eventId: 'f1', identity: 'bank:ref-1', amountVnd: 200n },
    { kind: 'REFUNDED', eventId: 'f2', identity: 'bank:ref-1', amountVnd: 300n },
    { kind: 'COLLECTED', eventId: 'r1', identity: null, amountVnd: null },
  ]);
  assert.equal(summary.collectedVnd, null);
  assert.equal(summary.refundedVnd, null);
  assert.equal(summary.cashDataState, 'INCOMPLETE');
});

test('TC-26: Vietnam inclusive day boundaries are exact UTC instants, independent of browser timezone', () => {
  assert.deepEqual(vietnamDayBounds('2026-11-26', '2026-11-26'), {
    from: new Date('2026-11-25T17:00:00.000Z'),
    toExclusive: new Date('2026-11-26T17:00:00.000Z'),
  });
  assert.throws(() => vietnamDayBounds('2026-02-30', '2026-03-01'));
  assert.throws(() => vietnamDayBounds('2026-11-27', '2026-11-26'));
});

test('TC-08/09: received damaged stock reverses sold COGS into loss, failed delivery has no sale', () => {
  const delivered = summarizeBusinessEvents([
    { kind: 'SALE', orderId: 'o1', orderItemId: 'a', amountVnd: 400n, costState: 'KNOWN' },
    { kind: 'COGS', orderId: 'o1', orderItemId: 'a', amountVnd: 200n, costState: 'KNOWN' },
    { kind: 'COGS_REVERSAL', orderId: 'o1', orderItemId: 'a', amountVnd: 200n, costState: 'KNOWN' },
    { kind: 'DAMAGE_LOSS', orderId: 'o1', orderItemId: 'a', amountVnd: 100n, costState: 'KNOWN' },
  ]);
  assert.equal(delivered.knownCostCogsVnd, '0');
  assert.equal(delivered.lossVnd, '100');
  assert.equal(delivered.allGoodsRevenueVnd, '400', 'physical return alone is not a refund/deduction');
  const failed = summarizeBusinessEvents([
    { kind: 'DELIVERY_LOSS', orderId: 'o2', orderItemId: 'b', amountVnd: null, costState: 'INCOMPLETE' },
  ]);
  assert.equal(failed.lossVnd, null);
  assert.equal(failed.allGoodsRevenueVnd, '0');
});
