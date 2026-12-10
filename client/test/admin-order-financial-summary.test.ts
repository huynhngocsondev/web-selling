import assert from 'node:assert/strict';
import test from 'node:test';
import { isAdminOrderFinancialSummaryDto } from '../src/orders/admin-financial-dto.ts';

function emptySummary() {
  return {
    receivable: { subtotalVnd: '1000', shippingFeeVnd: '100', totalVnd: '1100' },
    collection: {
      paymentId: 'payment-1',
      method: 'COD',
      status: 'UNPAID',
      receivedAmountVnd: '0',
      allocatedAmountVnd: '0',
      providerId: null,
      demoOnly: false,
      dataState: 'AVAILABLE',
    },
    refund: {
      dataState: 'NONE',
      targetAmountVnd: '0',
      refundedAmountVnd: '0',
      remainingAmountVnd: '0',
      records: [],
    },
  };
}

test('accepts known-empty and COD-unpaid financial summary as zero', () => {
  assert.equal(isAdminOrderFinancialSummaryDto(emptySummary()), true);
});

test('accepts incomplete history as null for only uncomputable financial indicators', () => {
  assert.equal(
    isAdminOrderFinancialSummaryDto({
      ...emptySummary(),
      receivable: { subtotalVnd: null, shippingFeeVnd: '100', totalVnd: null },
      refund: {
        dataState: 'INCOMPLETE',
        targetAmountVnd: null,
        refundedAmountVnd: '0',
        remainingAmountVnd: null,
        records: [],
      },
    }),
    true,
  );
});

test('rejects zero totals when source state is incomplete and rejects malformed VND values', () => {
  assert.equal(
    isAdminOrderFinancialSummaryDto({
      ...emptySummary(),
      refund: {
        dataState: 'INCOMPLETE',
        targetAmountVnd: '0',
        refundedAmountVnd: '0',
        remainingAmountVnd: '0',
        records: [],
      },
    }),
    false,
  );
  assert.equal(
    isAdminOrderFinancialSummaryDto({
      ...emptySummary(),
      receivable: { subtotalVnd: '1.5', shippingFeeVnd: '100', totalVnd: '1100' },
    }),
    false,
  );
});

test('requires CASE records not to claim a return request and tolerates missing legacy RETURN link identity', () => {
  const record = {
    kind: 'RETURN',
    id: 'obligation-1',
    requestId: 'request-1',
    paymentId: 'payment-1',
    status: 'PENDING',
    targetAmountVnd: '500',
    refundedAmountVnd: '0',
    remainingAmountVnd: '500',
    demoOnly: false,
  };
  assert.equal(
    isAdminOrderFinancialSummaryDto({
      ...emptySummary(),
      refund: {
        dataState: 'AVAILABLE',
        targetAmountVnd: '500',
        refundedAmountVnd: '0',
        remainingAmountVnd: '500',
        records: [record],
      },
    }),
    true,
  );
  assert.equal(
    isAdminOrderFinancialSummaryDto({
      ...emptySummary(),
      refund: {
        dataState: 'AVAILABLE',
        targetAmountVnd: '500',
        refundedAmountVnd: '0',
        remainingAmountVnd: '500',
        records: [{ ...record, requestId: null }],
      },
    }),
    true,
  );
  assert.equal(
    isAdminOrderFinancialSummaryDto({
      ...emptySummary(),
      refund: {
        dataState: 'AVAILABLE',
        targetAmountVnd: '500',
        refundedAmountVnd: '0',
        remainingAmountVnd: '500',
        records: [{ ...record, kind: 'CASE' }],
      },
    }),
    false,
  );
});

test('rejects an empty state with non-zero totals or records', () => {
  assert.equal(
    isAdminOrderFinancialSummaryDto({
      ...emptySummary(),
      refund: {
        dataState: 'NONE',
        targetAmountVnd: '100',
        refundedAmountVnd: '0',
        remainingAmountVnd: '100',
        records: [],
      },
    }),
    false,
  );
});
