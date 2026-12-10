import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createVnpayPayUrl,
  createVnpayQueryRequest,
  interpretVnpayQueryResponse,
  signVnpayPipeFields,
} from '../../src/payments/providers/vnpay-contract.js';
import { signVnpayParams } from '../../src/payments/providers/vnpay-codec.js';

const hashSecret = 'TEST_ONLY_VNPAY_SECRET';
const orderCreatedAt = new Date('2026-11-06T16:55:00.000Z');
const paymentDueAt = new Date(orderCreatedAt.getTime() + 15 * 60_000);
const payInput = {
  tmnCode: 'TEST1234',
  hashSecret,
  returnUrl: 'https://merchant.example.test/return',
  attemptReference: 'ATT0123456789ABCDEF',
  amountVnd: 12_345n,
  orderCreatedAt,
  createdAt: new Date('2026-11-06T16:56:00.000Z'),
  paymentDueAt,
  now: new Date('2026-11-06T16:57:00.000Z'),
  clientIp: '127.0.0.1',
};

test('pay URL binds merchant, reference, exact amount, due date and HMAC without any form POST', () => {
  const { url, transactionDate } = createVnpayPayUrl(payInput);
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://sandbox.vnpaytest.vn');
  assert.equal(parsed.pathname, '/paymentv2/vpcpay.html');
  assert.equal(transactionDate, '20261106235600');
  assert.equal(parsed.searchParams.get('vnp_Version'), '2.1.0');
  assert.equal(parsed.searchParams.get('vnp_Command'), 'pay');
  assert.equal(parsed.searchParams.get('vnp_TmnCode'), 'TEST1234');
  assert.equal(parsed.searchParams.get('vnp_Amount'), '1234500');
  assert.equal(parsed.searchParams.get('vnp_TxnRef'), 'ATT0123456789ABCDEF');
  assert.equal(parsed.searchParams.get('vnp_ExpireDate'), '20261107001000');
  assert.equal(parsed.searchParams.get('vnp_ReturnUrl'), 'https://merchant.example.test/return');
  assert.equal(parsed.searchParams.get('vnp_IpAddr'), '127.0.0.1');
  const params: Record<string, string> = {};
  for (const [key, value] of parsed.searchParams) params[key] = value;
  assert.equal(params.vnp_SecureHash, signVnpayParams(params, hashSecret));
});

test('pay URL rejects a non-15-minute deadline, an expired request or unsafe input', () => {
  const invalid = [
    { ...payInput, paymentDueAt: new Date(paymentDueAt.getTime() + 1) },
    { ...payInput, now: paymentDueAt },
    { ...payInput, clientIp: 'not-an-ip' },
    { ...payInput, tmnCode: 'SHORT' },
    { ...payInput, attemptReference: 'bad reference' },
    { ...payInput, returnUrl: 'http://merchant.example.test/return' },
  ];
  for (const input of invalid) assert.throws(() => createVnpayPayUrl(input));
});

test('query request signs the documented pipe-delimited field order', () => {
  const request = createVnpayQueryRequest({
    requestId: 'TESTQUERY001',
    tmnCode: 'TEST1234',
    hashSecret,
    txnRef: 'ATT123',
    transactionDate: '20261106170000',
    createDate: '20261106170500',
    serverIp: '127.0.0.1',
    orderInfo: 'TEST QUERY',
  });
  assert.equal(request.vnp_Command, 'querydr');
  assert.equal(request.vnp_Amount, undefined);
  assert.equal(
    request.vnp_SecureHash,
    signVnpayPipeFields(
      [
        'TESTQUERY001',
        '2.1.0',
        'querydr',
        'TEST1234',
        'ATT123',
        '20261106170000',
        '20261106170500',
        '127.0.0.1',
        'TEST QUERY',
      ],
      hashSecret,
    ),
  );
});

function signedQuery(patch: Record<string, string> = {}) {
  const response: Record<string, string> = {
    vnp_ResponseId: 'TESTRESP01',
    vnp_Command: 'querydr',
    vnp_ResponseCode: '00',
    vnp_Message: 'Success',
    vnp_TmnCode: 'TEST1234',
    vnp_TxnRef: 'ATT123',
    vnp_Amount: '1000000',
    vnp_BankCode: 'NCB',
    vnp_PayDate: '20261106170100',
    vnp_TransactionNo: '12345',
    vnp_TransactionType: '01',
    vnp_TransactionStatus: '00',
    vnp_OrderInfo: 'TEST',
    vnp_PromotionCode: '',
    vnp_PromotionAmount: '',
    ...patch,
  };
  const names = [
    'vnp_ResponseId',
    'vnp_Command',
    'vnp_ResponseCode',
    'vnp_Message',
    'vnp_TmnCode',
    'vnp_TxnRef',
    'vnp_Amount',
    'vnp_BankCode',
    'vnp_PayDate',
    'vnp_TransactionNo',
    'vnp_TransactionType',
    'vnp_TransactionStatus',
    'vnp_OrderInfo',
    'vnp_PromotionCode',
    'vnp_PromotionAmount',
  ];
  return {
    ...response,
    vnp_SecureHash: signVnpayPipeFields(
      names.map((name) => response[name]!),
      hashSecret,
    ),
  };
}

test('query response is authenticated but paid time stays reconciliation until an IPN arrives', () => {
  const expected = { tmnCode: 'TEST1234', hashSecret, txnRef: 'ATT123', amountVnd: 10_000n };
  const result = interpretVnpayQueryResponse(signedQuery(), expected);
  assert.equal(result.status, 'RECONCILIATION_REQUIRED');
  if (result.status === 'RECONCILIATION_REQUIRED') {
    assert.equal(result.rawPayDate, '20261106170100');
    assert.equal(result.transactionNo, '12345');
  }
  assert.equal(
    interpretVnpayQueryResponse(signedQuery({ vnp_TransactionStatus: '02' }), expected).status,
    'FAILED_CONFIRMED',
  );
  assert.equal(
    interpretVnpayQueryResponse(signedQuery({ vnp_TransactionStatus: '01' }), expected).status,
    'UNKNOWN',
  );
  assert.equal(
    interpretVnpayQueryResponse(signedQuery({ vnp_ResponseCode: '24' }), expected).status,
    'UNKNOWN',
  );
  assert.equal(
    interpretVnpayQueryResponse(signedQuery({ vnp_Amount: '990000' }), expected).status,
    'INVALID',
  );
  assert.equal(interpretVnpayQueryResponse(signedQuery({ vnp_TxnRef: 'WRONG' }), expected).status, 'INVALID');
  assert.equal(
    interpretVnpayQueryResponse({ ...signedQuery(), vnp_SecureHash: '0'.repeat(128) }, expected).status,
    'INVALID',
  );
  assert.equal(
    interpretVnpayQueryResponse({ ...signedQuery(), vnp_PayDate: 'bad' }, expected).status,
    'INVALID',
  );
});
