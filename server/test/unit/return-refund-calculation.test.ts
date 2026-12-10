import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateReturnRefundAllocation } from '../../src/orders/return-refund-calculation.js';

const lineA = '000000000000000000000001';
const lineB = '000000000000000000000002';
const base = {
  lines: [
    {
      orderItemId: lineA,
      deliveredQty: 2n,
      unitPaidVnd: 500n,
      previouslyAcceptedQty: 1n,
      acceptedNowQty: 1n,
    },
    {
      orderItemId: lineB,
      deliveredQty: 1n,
      unitPaidVnd: 700n,
      previouslyAcceptedQty: 0n,
      acceptedNowQty: 0n,
    },
  ],
  shippingPaidVnd: 100n,
  shippingAllocatedVnd: 0n,
  previouslyAllocatedVnd: 500n,
  collectedVnd: 1800n,
  allAcceptedStoreFault: true,
};
test('partial return uses paid snapshot and does not automatically refund shipping', () => {
  const result = calculateReturnRefundAllocation(base);
  assert.equal(result.lines[0]!.amountVnd, 500n);
  assert.equal(result.shippingAmountVnd, 0n);
  assert.equal(result.targetAmountVnd, 500n);
});
test('last store-fault line across requests includes remaining original shipping exactly once', () => {
  const result = calculateReturnRefundAllocation({
    ...base,
    lines: [base.lines[0]!, { ...base.lines[1]!, acceptedNowQty: 1n }],
  });
  assert.equal(result.shippingAmountVnd, 100n);
  assert.equal(result.targetAmountVnd, 1300n);
  const alreadyAllocated = calculateReturnRefundAllocation({
    ...base,
    shippingAllocatedVnd: 100n,
    previouslyAllocatedVnd: 600n,
    lines: [base.lines[0]!, { ...base.lines[1]!, acceptedNowQty: 1n }],
  });
  assert.equal(alreadyAllocated.shippingAmountVnd, 0n);
  const notStoreFault = calculateReturnRefundAllocation({
    ...base,
    allAcceptedStoreFault: false,
    lines: [base.lines[0]!, { ...base.lines[1]!, acceptedNowQty: 1n }],
  });
  assert.equal(notStoreFault.shippingAmountVnd, 0n);
});
test('manual shipping adjustment requires reason and cannot exceed remaining shipping', () => {
  assert.throws(() =>
    calculateReturnRefundAllocation({ ...base, manualShippingVnd: 20n, manualShippingReason: '' }),
  );
  assert.throws(() =>
    calculateReturnRefundAllocation({
      ...base,
      manualShippingVnd: 101n,
      manualShippingReason: 'TEST reason',
    }),
  );
  const result = calculateReturnRefundAllocation({
    ...base,
    manualShippingVnd: 20n,
    manualShippingReason: 'TEST reason',
  });
  assert.equal(result.shippingAmountVnd, 20n);
  assert.equal(result.targetAmountVnd, 520n);
});
test('rejects duplicate rows, quantities beyond delivered and totals over collected', () => {
  assert.throws(() => calculateReturnRefundAllocation({ ...base, lines: [base.lines[0]!, base.lines[0]!] }));
  assert.throws(() =>
    calculateReturnRefundAllocation({ ...base, lines: [{ ...base.lines[0]!, acceptedNowQty: 2n }] }),
  );
  assert.throws(() => calculateReturnRefundAllocation({ ...base, collectedVnd: 999n }));
  assert.throws(() => calculateReturnRefundAllocation({ ...base, shippingAllocatedVnd: 101n }));
});
