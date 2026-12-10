import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateBankReceiptMatch,
  type PaymentMatchOrder,
  type VerifiedReceiptCandidate,
} from '../../src/payments/payment-matching-service.js';

const paymentDueAt = new Date('2026-11-03T12:15:00.000Z');
const verificationEndsAt = new Date('2026-11-03T12:20:00.000Z');
const now = new Date('2026-11-03T12:00:00.000Z');

function order(overrides: Partial<PaymentMatchOrder> = {}): PaymentMatchOrder {
  return {
    orderId: 'TEST_ONLY_ORDER_001',
    orderCode: 'TEST_ONLY-ORDER-001',
    method: 'BANK_TRANSFER',
    status: 'PENDING_PAYMENT',
    amountDueVnd: 25_110_000n,
    paymentDueAt,
    verificationEndsAt,
    ...overrides,
  };
}

function receipt(overrides: Partial<VerifiedReceiptCandidate> = {}): VerifiedReceiptCandidate {
  return {
    eventId: 'TEST_ONLY_EVENT_001',
    eventKind: 'VERIFIED_RECEIPT',
    providerAccountScope: 'TEST_ONLY_ACCOUNT_SCOPE',
    receivingAccountScope: 'TEST_ONLY_RECEIVING_ACCOUNT',
    providerTransactionId: 'TEST_ONLY_TRANSACTION_001',
    orderMemo: 'TEST_ONLY-ORDER-001',
    amountVnd: 25_110_000n,
    currency: 'VND',
    receivedAt: new Date(paymentDueAt.getTime() - 1),
    verifiedAt: new Date(verificationEndsAt.getTime() - 1),
    claimState: 'UNCLAIMED',
    ...overrides,
  };
}

test('one authenticated normalized receipt is an eligible single-match candidate only with exact account, memo, amount and times', () => {
  assert.deepEqual(evaluateBankReceiptMatch(order(), [receipt()], 'TEST_ONLY_RECEIVING_ACCOUNT'), {
    status: 'ELIGIBLE_SINGLE_MATCH',
    receiptEventId: 'TEST_ONLY_EVENT_001',
  });
});

test('partial, excess, missing/wrong memo, account, currency, identity or prior claim require reconciliation', () => {
  const cases: Array<[string, Partial<VerifiedReceiptCandidate>]> = [
    ['short amount', { amountVnd: 25_109_999n }],
    ['excess amount', { amountVnd: 25_110_001n }],
    ['missing memo', { orderMemo: null }],
    ['wrong memo', { orderMemo: 'TEST_ONLY-OTHER_ORDER' }],
    ['wrong receiving account', { receivingAccountScope: 'TEST_ONLY_OTHER_ACCOUNT' }],
    ['missing source account', { providerAccountScope: null }],
    ['wrong currency', { currency: 'USD' }],
    ['missing transaction identity', { providerTransactionId: null }],
    ['already claimed receipt', { claimState: 'CLAIMED', claimedOrderId: 'TEST_ONLY_OTHER_ORDER' }],
    ['non-receipt event kind', { eventKind: 'PROVIDER_STATUS' }],
  ];
  for (const [label, changes] of cases) {
    const result = evaluateBankReceiptMatch(order(), [receipt(changes)], 'TEST_ONLY_RECEIVING_ACCOUNT');
    assert.equal(result.status, 'RECONCILIATION', label);
  }
});

test('multiple receipts never auto-sum and an ineligible/cancelled order is not auto-settled', () => {
  const second = receipt({
    eventId: 'TEST_ONLY_EVENT_002',
    providerTransactionId: 'TEST_ONLY_TRANSACTION_002',
  });
  assert.deepEqual(evaluateBankReceiptMatch(order(), [receipt(), second], 'TEST_ONLY_RECEIVING_ACCOUNT'), {
    status: 'RECONCILIATION',
    reason: 'MULTIPLE_RECEIPTS',
  });
  assert.equal(
    evaluateBankReceiptMatch(order({ status: 'CANCELLED' }), [receipt()], 'TEST_ONLY_RECEIVING_ACCOUNT')
      .status,
    'RECONCILIATION',
  );
  assert.equal(
    evaluateBankReceiptMatch(order({ method: 'VNPAY' }), [receipt()], 'TEST_ONLY_RECEIVING_ACCOUNT').status,
    'RECONCILIATION',
  );
});

test('receivedAt and verifiedAt use strict independent cutoff comparisons', () => {
  assert.equal(
    evaluateBankReceiptMatch(
      order(),
      [receipt({ receivedAt: new Date(paymentDueAt.getTime() - 1) })],
      'TEST_ONLY_RECEIVING_ACCOUNT',
    ).status,
    'ELIGIBLE_SINGLE_MATCH',
  );
  assert.deepEqual(
    evaluateBankReceiptMatch(order(), [receipt({ receivedAt: paymentDueAt })], 'TEST_ONLY_RECEIVING_ACCOUNT'),
    {
      status: 'RECONCILIATION',
      reason: 'RECEIPT_LATE',
    },
  );
  assert.deepEqual(
    evaluateBankReceiptMatch(
      order(),
      [receipt({ verifiedAt: verificationEndsAt })],
      'TEST_ONLY_RECEIVING_ACCOUNT',
    ),
    {
      status: 'RECONCILIATION',
      reason: 'VERIFICATION_LATE',
    },
  );
  assert.equal(
    evaluateBankReceiptMatch(order(), [receipt({ receivedAt: null })], 'TEST_ONLY_RECEIVING_ACCOUNT').status,
    'RECONCILIATION',
  );
  assert.equal(
    evaluateBankReceiptMatch(
      order(),
      [receipt({ verifiedAt: new Date(now.getTime() - 1) })],
      'TEST_ONLY_RECEIVING_ACCOUNT',
    ).status,
    'ELIGIBLE_SINGLE_MATCH',
  );
});
