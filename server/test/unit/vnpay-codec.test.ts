import assert from 'node:assert/strict';
import test from 'node:test';
import {
  interpretVnpayRefundResponse,
  signVnpayPipeFields,
} from '../../src/payments/providers/vnpay-legacy-refund-contract.js';

test('legacy VNPAY refund verifier preserves terminal/history response validation without a checkout SDK', () => {
  const secret = 'TEST_ONLY_LEGACY_SECRET';
  const response = {
    vnp_ResponseId: 'TESTRESP02',
    vnp_Command: 'refund',
    vnp_ResponseCode: '00',
    vnp_Message: 'Success',
    vnp_TmnCode: 'TEST1234',
    vnp_TxnRef: 'ATT123',
    vnp_Amount: '500000',
    vnp_BankCode: 'NCB',
    vnp_PayDate: '',
    vnp_TransactionNo: '45678',
    vnp_TransactionType: '03',
    vnp_TransactionStatus: '05',
    vnp_OrderInfo: 'Historical refund',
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
  ] as const;
  const expected = {
    tmnCode: 'TEST1234',
    hashSecret: secret,
    txnRef: 'ATT123',
    amountVnd: 5_000n,
    transactionType: '03' as const,
  };
  const sign = (value: typeof response) => ({
    ...value,
    vnp_SecureHash: signVnpayPipeFields(
      names.map((name) => value[name]),
      secret,
    ),
  });
  assert.equal(interpretVnpayRefundResponse(sign(response), expected), 'PENDING');
  assert.equal(
    interpretVnpayRefundResponse(sign({ ...response, vnp_TransactionStatus: '09' }), expected),
    'FAILED_CONFIRMED',
  );
  assert.equal(
    interpretVnpayRefundResponse(sign({ ...response, vnp_TransactionStatus: '00' }), expected),
    'SUCCEEDED_VERIFIED',
  );
  assert.equal(
    interpretVnpayRefundResponse(sign({ ...response, vnp_Amount: '500100' }), expected),
    'INVALID',
  );
  assert.equal(
    interpretVnpayRefundResponse({ ...sign(response), vnp_SecureHash: '0'.repeat(128) }, expected),
    'INVALID',
  );
});
