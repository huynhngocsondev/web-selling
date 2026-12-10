import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAdminOrderFinancialSummary,
  summarizeRefundRecords,
} from '../../src/orders/order-financial-summary.ts';

const orderId = '670000000000000000000001';
const paymentId = '670000000000000000000002';
const transferId = '670000000000000000000003';

function transfer(overrides: Record<string, unknown> = {}) {
  return {
    id: transferId,
    orderId,
    paymentId,
    eventKind: 'REFUND_TRANSFER_CONFIRMED',
    amountVnd: 400n,
    currency: 'VND',
    processingStatus: 'PROCESSED',
    verifiedAt: new Date('2026-11-15T12:00:00.000Z'),
    provider: 'ADMIN_MANUAL',
    providerAccountScope: 'TEST_ONLY_SCOPE',
    providerTransactionId: null,
    bankReference: 'TEST_ONLY-REFUND-TRANSFER-0001',
    refundCaseId: '670000000000000000000010',
    returnRefundObligationId: null,
    demoOnly: false,
    ...overrides,
  };
}

function refundCase(overrides: Record<string, unknown> = {}) {
  return {
    id: '670000000000000000000010',
    orderId,
    paymentId,
    status: 'PARTIALLY_REFUNDED',
    targetAmountVnd: 1_000n,
    amountRefundedVnd: 400n,
    eventIds: [transferId],
    demoOnly: false,
    ...overrides,
  };
}

function returnObligation(overrides: Record<string, unknown> = {}) {
  return {
    id: '670000000000000000000020',
    requestId: '670000000000000000000021',
    orderId,
    paymentId,
    status: 'PARTIALLY_REFUNDED',
    targetAmountVnd: 1_000n,
    amountRefundedVnd: 400n,
    refundEventIds: [transferId],
    demoOnly: false,
    ...overrides,
  };
}

function summarize(input: {
  cases?: Array<Record<string, unknown>>;
  obligations?: Array<Record<string, unknown>>;
  transfers?: Array<Record<string, unknown>>;
}) {
  return summarizeRefundRecords({
    orderId,
    refundCases: input.cases ?? [],
    returnRefundObligations: input.obligations ?? [],
    transferEvents: input.transfers ?? [],
  });
}

test('successful reads with no refund records produce known zero totals', () => {
  assert.deepEqual(summarize({}), {
    dataState: 'NONE',
    targetAmountVnd: '0',
    refundedAmountVnd: '0',
    remainingAmountVnd: '0',
    records: [],
  });
});

test('pending refund record counts toward target but pending amount is not counted as refunded', () => {
  const summary = summarize({
    cases: [refundCase({ status: 'PENDING_REVIEW', amountRefundedVnd: 0n, eventIds: [] })],
  });
  assert.equal(summary.dataState, 'AVAILABLE');
  assert.equal(summary.targetAmountVnd, '1000');
  assert.equal(summary.refundedAmountVnd, '0');
  assert.equal(summary.remainingAmountVnd, '1000');
});

test('a confirmed transfer event referenced more than once is counted once', () => {
  const duplicateEventReference = transfer();
  const summary = summarize({
    cases: [refundCase({ eventIds: [transferId, transferId] })],
    transfers: [transfer(), duplicateEventReference],
  });
  assert.equal(summary.refundedAmountVnd, '400');
  assert.equal(summary.remainingAmountVnd, '600');
});

test('distinct event rows with the same stable manual transfer reference are deduplicated once', () => {
  const secondEvent = transfer({ id: '670000000000000000000004', amountVnd: 200n });
  const summary = summarize({
    cases: [
      refundCase({ targetAmountVnd: 500n, amountRefundedVnd: 200n, eventIds: [transferId, secondEvent.id] }),
    ],
    transfers: [transfer({ amountVnd: 200n }), secondEvent],
  });
  assert.equal(summary.dataState, 'AVAILABLE');
  assert.equal(summary.targetAmountVnd, '500');
  assert.equal(summary.refundedAmountVnd, '200');
  assert.equal(summary.remainingAmountVnd, '300');
});

test('CASE and RETURN records proven to be the same obligation count one target and one transfer but keep both links', () => {
  const summary = summarize({
    cases: [refundCase()],
    obligations: [returnObligation()],
    transfers: [transfer({ returnRefundObligationId: returnObligation().id })],
  });
  assert.equal(summary.dataState, 'AVAILABLE');
  assert.equal(summary.targetAmountVnd, '1000');
  assert.equal(summary.refundedAmountVnd, '400');
  assert.equal(summary.remainingAmountVnd, '600');
  assert.deepEqual(
    summary.records.map((record) => record.kind),
    ['CASE', 'RETURN'],
  );
});

test('equal-valued but independent obligations are not deduplicated by amount', () => {
  const secondCase = refundCase({
    id: '670000000000000000000011',
    targetAmountVnd: 1_000n,
    amountRefundedVnd: 200n,
    eventIds: ['670000000000000000000004'],
  });
  const secondTransfer = transfer({
    id: '670000000000000000000004',
    providerTransactionId: 'TEST_ONLY-TXN-0002',
    bankReference: 'TEST_ONLY-REFUND-TRANSFER-0002',
    amountVnd: 200n,
    refundCaseId: secondCase.id,
  });
  const summary = summarize({ cases: [refundCase(), secondCase], transfers: [transfer(), secondTransfer] });
  assert.equal(summary.dataState, 'AVAILABLE');
  assert.equal(summary.targetAmountVnd, '2000');
  assert.equal(summary.refundedAmountVnd, '600');
  assert.equal(summary.remainingAmountVnd, '1400');
});

test('overlapping records without a shared stable transfer identity make only totals unavailable', () => {
  const summary = summarize({
    cases: [refundCase({ amountRefundedVnd: 0n, eventIds: [] })],
    obligations: [returnObligation({ amountRefundedVnd: 0n, refundEventIds: [] })],
  });
  assert.equal(summary.dataState, 'INCOMPLETE');
  assert.equal(summary.targetAmountVnd, null);
  assert.equal(summary.refundedAmountVnd, '0');
  assert.equal(summary.remainingAmountVnd, null);
  assert.equal(summary.records.length, 2);
});

test('missing history fields mark dependent metrics incomplete instead of zero', () => {
  const summary = summarize({
    cases: [refundCase({ targetAmountVnd: undefined, amountRefundedVnd: undefined, eventIds: [] })],
  });
  assert.equal(summary.dataState, 'INCOMPLETE');
  assert.equal(summary.targetAmountVnd, null);
  assert.equal(summary.refundedAmountVnd, null);
  assert.equal(summary.remainingAmountVnd, null);
  assert.equal(summary.records[0]?.targetAmountVnd, null);
});

test('positive recorded refund without a confirmed event is not presented as actually refunded', () => {
  const summary = summarize({ cases: [refundCase({ amountRefundedVnd: 400n, eventIds: [] })] });
  assert.equal(summary.dataState, 'INCOMPLETE');
  assert.equal(summary.targetAmountVnd, '1000');
  assert.equal(summary.refundedAmountVnd, null);
  assert.equal(summary.remainingAmountVnd, null);
});

test('demo-only cumulative refund values remain visibly available without claiming a real transfer event', () => {
  const summary = summarize({
    cases: [
      refundCase({
        status: 'REFUNDED',
        amountRefundedVnd: 1_000n,
        targetAmountVnd: 1_000n,
        eventIds: [],
        demoOnly: true,
      }),
    ],
  });
  assert.equal(summary.dataState, 'AVAILABLE');
  assert.equal(summary.targetAmountVnd, '1000');
  assert.equal(summary.refundedAmountVnd, '1000');
  assert.equal(summary.remainingAmountVnd, '0');
  assert.equal(summary.records[0]?.demoOnly, true);
});

test('conflicting duplicate transfer identities do not become an inflated total', () => {
  const conflicting = transfer({
    id: '670000000000000000000004',
    amountVnd: 450n,
  });
  const summary = summarize({ cases: [refundCase()], transfers: [transfer(), conflicting] });
  assert.equal(summary.dataState, 'INCOMPLETE');
  assert.equal(summary.targetAmountVnd, '1000');
  assert.equal(summary.refundedAmountVnd, null);
  assert.equal(summary.remainingAmountVnd, null);
});

test('an actual refund transfer without its related refund record is incomplete, not an empty zero-refund order', () => {
  const summary = summarize({
    transfers: [transfer({ orderId, paymentId, refundCaseId: null, returnRefundObligationId: null })],
  });
  assert.equal(summary.dataState, 'INCOMPLETE');
  assert.equal(summary.targetAmountVnd, '0');
  assert.equal(summary.refundedAmountVnd, null);
  assert.equal(summary.remainingAmountVnd, null);
});
test('Admin financial projection keeps snapshot receivable and verified received separate from allocated amount', () => {
  const summary = buildAdminOrderFinancialSummary({
    orderId,
    order: { subtotalVnd: 1_000n, shippingFeeVnd: 100n, totalVnd: 1_100n },
    payment: { id: paymentId, method: 'BANK_TRANSFER', status: 'PENDING', verifiedReceivedAmountVnd: 700n },
    receipts: [
      {
        id: 'receipt-1',
        eventKind: 'VERIFIED_RECEIPT',
        amountVnd: 700n,
        currency: 'VND',
        processingStatus: 'PROCESSED',
      },
      {
        id: 'receipt-2',
        eventKind: 'VERIFIED_RECEIPT',
        amountVnd: 500n,
        currency: 'VND',
        processingStatus: 'PROCESSED',
      },
    ],
    refundCases: [],
    returnRefundObligations: [],
    transferEvents: [],
  });
  assert.deepEqual(summary.receivable, { subtotalVnd: '1000', shippingFeeVnd: '100', totalVnd: '1100' });
  assert.equal(summary.collection.receivedAmountVnd, '1200');
  assert.equal(summary.collection.allocatedAmountVnd, '700');
  assert.equal(summary.collection.dataState, 'AVAILABLE');
});

test('COD UNPAID is known zero and missing historical snapshot fields remain unknown', () => {
  const summary = buildAdminOrderFinancialSummary({
    orderId,
    order: { subtotalVnd: undefined, shippingFeeVnd: 100n, totalVnd: undefined },
    payment: { id: paymentId, method: 'COD', status: 'UNPAID', verifiedReceivedAmountVnd: undefined },
    receipts: [],
    refundCases: [],
    returnRefundObligations: [],
    transferEvents: [],
  });
  assert.deepEqual(summary.receivable, { subtotalVnd: null, shippingFeeVnd: '100', totalVnd: null });
  assert.equal(summary.collection.receivedAmountVnd, '0');
  assert.equal(summary.collection.dataState, 'INCOMPLETE');
});

test('COD UNPAID with a contradictory positive allocated amount is not reported as zero received', () => {
  const summary = buildAdminOrderFinancialSummary({
    orderId,
    order: { subtotalVnd: 1_000n, shippingFeeVnd: 100n, totalVnd: 1_100n },
    payment: { id: paymentId, method: 'COD', status: 'UNPAID', verifiedReceivedAmountVnd: 100n },
    receipts: [],
    refundCases: [],
    returnRefundObligations: [],
    transferEvents: [],
  });
  assert.equal(summary.collection.receivedAmountVnd, null);
  assert.equal(summary.collection.allocatedAmountVnd, '100');
  assert.equal(summary.collection.dataState, 'INCOMPLETE');
});
