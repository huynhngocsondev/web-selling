import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocateReceivedOriginalCost } from '../../src/inventory/return-original-cost.js';

test('TC-08: mixed good/damaged returns allocate each dong once over multiple batches', () => {
  const first = allocateReceivedOriginalCost({
    issueQuantity: 3n,
    issuedCostVnd: 100n,
    priorPhysicalReceivedQty: 0n,
    receivedQty: 2n,
    sellableQty: 1n,
  });
  assert.deepEqual(first, { receivedCostVnd: 66n, sellableCostVnd: 33n, damagedCostVnd: 33n });
  const last = allocateReceivedOriginalCost({
    issueQuantity: 3n,
    issuedCostVnd: 100n,
    priorPhysicalReceivedQty: 2n,
    receivedQty: 1n,
    sellableQty: 1n,
  });
  assert.deepEqual(last, { receivedCostVnd: 34n, sellableCostVnd: 34n, damagedCostVnd: 0n });
  assert.equal(first.sellableCostVnd! + first.damagedCostVnd! + last.sellableCostVnd!, 100n);
  assert.throws(() =>
    allocateReceivedOriginalCost({
      issueQuantity: 3n,
      issuedCostVnd: 100n,
      priorPhysicalReceivedQty: 2n,
      receivedQty: 2n,
      sellableQty: 1n,
    }),
  );
});

test('TC-18: legacy unknown original cost stays null, including an entirely damaged batch', () => {
  assert.deepEqual(
    allocateReceivedOriginalCost({
      issueQuantity: 2n,
      issuedCostVnd: null,
      priorPhysicalReceivedQty: 0n,
      receivedQty: 2n,
      sellableQty: 0n,
    }),
    { receivedCostVnd: null, sellableCostVnd: null, damagedCostVnd: null },
  );
  assert.deepEqual(
    allocateReceivedOriginalCost({
      issueQuantity: 2n,
      issuedCostVnd: 0n,
      priorPhysicalReceivedQty: 0n,
      receivedQty: 2n,
      sellableQty: 0n,
    }),
    { receivedCostVnd: 0n, sellableCostVnd: 0n, damagedCostVnd: 0n },
  );
});
