import assert from 'node:assert/strict';
import test from 'node:test';
import { needsPaymentReconciliation } from '../src/payments/payment-review';

test('cancelled paid order with claimed receipt does not require payment reconciliation', () => {
  assert.equal(
    needsPaymentReconciliation({
      orderStatus: 'CANCELLED',
      receipts: [{ claimState: 'CLAIMED' }],
      reconciliations: [],
    }),
    false,
  );
  assert.equal(
    needsPaymentReconciliation({
      orderStatus: 'CANCELLED',
      receipts: [],
      reconciliations: [],
    }),
    false,
  );
});

test('unclaimed or exception receipts on a cancelled order still need review', () => {
  for (const claimState of ['UNCLAIMED', 'RECONCILIATION']) {
    assert.equal(
      needsPaymentReconciliation({
        orderStatus: 'CANCELLED',
        receipts: [{ claimState }],
        reconciliations: [],
      }),
      true,
    );
  }
  for (const status of ['OPEN', 'LATE_REFUND_REQUIRED', 'SURPLUS_REFUND_REQUIRED']) {
    assert.equal(
      needsPaymentReconciliation({
        orderStatus: 'CANCELLED',
        receipts: [{ claimState: 'CLAIMED' }],
        reconciliations: [{ status }],
      }),
      true,
    );
  }
  assert.equal(
    needsPaymentReconciliation({
      orderStatus: 'CANCELLED',
      receipts: [{ claimState: 'CLAIMED' }],
      reconciliations: [{ status: 'CLOSED_NO_MATCH' }],
    }),
    false,
  );
});
