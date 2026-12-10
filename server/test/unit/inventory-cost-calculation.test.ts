import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allocateIssuedCost,
  applyPricedReceipt,
  applyReturnedGoods,
  assertInt64Vnd,
  issueFromCostBalance,
  parseCostVnd,
  type CostBalance,
} from '../../src/inventory/cost-calculation.js';

test('TC-05: continuously weighted cost allocates integer VND and consumes the final remainder', () => {
  const start: CostBalance = { onHand: 10n, costState: 'KNOWN', onHandCostVnd: 1_000_003n };
  const first = issueFromCostBalance(start, 3n);
  assert.equal(first.issuedCostVnd, 300_000n);
  assert.deepEqual(first.next, { onHand: 7n, costState: 'KNOWN', onHandCostVnd: 700_003n });
  const last = issueFromCostBalance(first.next, 7n);
  assert.equal(last.issuedCostVnd, 700_003n);
  assert.deepEqual(last.next, { onHand: 0n, costState: 'KNOWN', onHandCostVnd: 0n });
});

test('TC-05/30: ESTIMATED provenance survives exhausting stock and the next priced epoch', () => {
  const start: CostBalance = { onHand: 2n, costState: 'KNOWN', onHandCostVnd: 200n, costSource: 'ESTIMATED' };
  const finalIssue = issueFromCostBalance(start, 2n);
  assert.deepEqual(finalIssue.next, {
    onHand: 0n,
    costState: 'KNOWN',
    onHandCostVnd: 0n,
    costSource: 'ESTIMATED',
  });
  assert.deepEqual(applyPricedReceipt(finalIssue.next, 1n, 100n), {
    onHand: 1n,
    costState: 'KNOWN',
    onHandCostVnd: 100n,
    costSource: 'ESTIMATED',
  });
});

test('TC-16/17: priced receipt does not make unknown old stock known; zero stock starts a new epoch', () => {
  const unknown: CostBalance = { onHand: 8n, costState: 'INCOMPLETE', onHandCostVnd: null };
  const withPurchase = applyPricedReceipt(unknown, 2n, 280_000n);
  assert.deepEqual(withPurchase, { onHand: 10n, costState: 'INCOMPLETE', onHandCostVnd: null });
  const partial = issueFromCostBalance(withPurchase, 4n);
  assert.equal(partial.issuedCostVnd, null);
  assert.equal(partial.next.costState, 'INCOMPLETE');
  const finalIssue = issueFromCostBalance(partial.next, 6n);
  assert.equal(finalIssue.issuedCostVnd, null);
  assert.deepEqual(finalIssue.next, { onHand: 0n, costState: 'KNOWN', onHandCostVnd: 0n });
  assert.deepEqual(applyPricedReceipt(finalIssue.next, 3n, 300_000n), {
    onHand: 3n,
    costState: 'KNOWN',
    onHandCostVnd: 300_000n,
  });
});

test('TC-18: returning sellable historical goods with unknown original cost contaminates known stock', () => {
  const known: CostBalance = { onHand: 2n, costState: 'KNOWN', onHandCostVnd: 400_000n };
  assert.deepEqual(applyReturnedGoods(known, 1n, null), {
    onHand: 3n,
    costState: 'INCOMPLETE',
    onHandCostVnd: null,
  });
  assert.deepEqual(applyReturnedGoods({ onHand: 0n, costState: 'KNOWN', onHandCostVnd: 0n }, 1n, null), {
    onHand: 1n,
    costState: 'INCOMPLETE',
    onHandCostVnd: null,
  });
});

test('TC-08/20: zero with evidence remains known; partial return never allocates beyond original issue cost', () => {
  const zero: CostBalance = { onHand: 0n, costState: 'KNOWN', onHandCostVnd: 0n };
  assert.deepEqual(applyPricedReceipt(zero, 2n, 0n), { onHand: 2n, costState: 'KNOWN', onHandCostVnd: 0n });
  assert.deepEqual(applyPricedReceipt({ onHand: 2n, costState: 'KNOWN', onHandCostVnd: 100n }, 3n, 250n), {
    onHand: 5n,
    costState: 'KNOWN',
    onHandCostVnd: 350n,
  });
  assert.equal(allocateIssuedCost(1_000_003n, 10n, 3n), 300_000n);
  assert.equal(allocateIssuedCost(1_000_003n, 10n, 10n), 1_000_003n);
  assert.equal(allocateIssuedCost(1_000_003n, 10n, 10n) - allocateIssuedCost(1_000_003n, 10n, 7n), 300_001n);
  assert.throws(() => allocateIssuedCost(100n, 2n, 3n));
});

test('TC-04/20: input must be an exact nonnegative int64 VND string, including valid zero', () => {
  assert.equal(parseCostVnd('0'), 0n);
  assert.equal(parseCostVnd('9223372036854775807'), 9_223_372_036_854_775_807n);
  for (const value of [-1, 0, '01', '-1', '1.5', '9223372036854775808', null, undefined]) {
    assert.throws(() => parseCostVnd(value));
  }
  assert.throws(() => assertInt64Vnd(9_223_372_036_854_775_808n));
  assert.throws(() =>
    applyPricedReceipt({ onHand: 1n, costState: 'KNOWN', onHandCostVnd: 1n }, 2n, 9_223_372_036_854_775_807n),
  );
});
