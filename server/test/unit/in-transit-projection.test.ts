import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectIssuedTransit } from '../../src/inventory/in-transit-projection.js';

test('TC-21: COD failed delivery has in-transit value until goods physically return or are confirmed lost', () => {
  const input = { issuedQty: 3n, issuedCostVnd: 100n, orderStatus: 'CANCELLED' as const };
  assert.deepEqual(projectIssuedTransit({ ...input, receivedQty: 0n, confirmedLostQty: 0n }), {
    issuedQty: '3',
    deliveredQty: '0',
    returnedQty: '0',
    lostQty: '0',
    unresolvedQty: '3',
    costState: 'KNOWN',
    unresolvedCostVnd: '100',
  });
  assert.equal(
    projectIssuedTransit({ ...input, receivedQty: 2n, confirmedLostQty: 0n }).unresolvedCostVnd,
    '34',
  );
  assert.equal(
    projectIssuedTransit({ ...input, receivedQty: 1n, confirmedLostQty: 1n }).unresolvedCostVnd,
    '33',
    'Physical receipts consume the prefix; unreceived losses consume the suffix of an uneven issue allocation',
  );
  assert.deepEqual(projectIssuedTransit({ ...input, receivedQty: 2n, confirmedLostQty: 1n }), {
    issuedQty: '3',
    deliveredQty: '0',
    returnedQty: '2',
    lostQty: '1',
    unresolvedQty: '0',
    costState: 'KNOWN',
    unresolvedCostVnd: '0',
  });
  assert.equal(
    projectIssuedTransit({
      ...input,
      receivedQty: 1n,
      ordinaryReceivedQty: 0n,
      originalLostQty: 2n,
      confirmedLostQty: 1n,
    }).unresolvedCostVnd,
    '33',
    'Finding one lost item must not reallocate its original suffix cost to the unresolved item',
  );
  assert.throws(() => projectIssuedTransit({ ...input, receivedQty: 2n, confirmedLostQty: 2n }));
});

test('TC-21: unknown issue is not zero until completely resolved; delivery does not infer a sale', () => {
  const issue = { issuedQty: 2n, issuedCostVnd: null };
  assert.deepEqual(
    projectIssuedTransit({
      ...issue,
      orderStatus: 'SHIPPING',
      receivedQty: 1n,
      confirmedLostQty: 0n,
    }),
    {
      issuedQty: '2',
      deliveredQty: '0',
      returnedQty: '1',
      lostQty: '0',
      unresolvedQty: '1',
      costState: 'INCOMPLETE',
      unresolvedCostVnd: null,
    },
  );
  assert.equal(
    projectIssuedTransit({
      ...issue,
      orderStatus: 'COMPLETED',
      receivedQty: 0n,
      confirmedLostQty: 0n,
    }).unresolvedCostVnd,
    '0',
  );
  assert.throws(() =>
    projectIssuedTransit({
      ...issue,
      orderStatus: 'COMPLETED',
      receivedQty: 1n,
      confirmedLostQty: 0n,
    }),
  );
});
