import { createHmac, timingSafeEqual } from 'node:crypto';

/** Compatibility-only verifier for terminal responses to VNPAY refunds submitted historically. */
export function signVnpayPipeFields(fields: readonly string[], secret: string): string {
  if (!secret || fields.some((field) => typeof field !== 'string' || field.includes('|')))
    throw new Error('Invalid legacy VNPAY signature input.');
  return createHmac('sha512', secret).update(fields.join('|'), 'utf8').digest('hex');
}

function decodeLegacyVnpayAmount(value: unknown): bigint | null {
  if (typeof value !== 'string' || !/^[1-9]\d{0,11}$/.test(value)) return null;
  const amount = BigInt(value);
  return amount % 100n === 0n ? amount / 100n : null;
}

export function interpretVnpayRefundResponse(
  value: unknown,
  expected: {
    tmnCode: string;
    hashSecret: string;
    txnRef: string;
    amountVnd: bigint;
    transactionType: '02' | '03';
  },
): 'INVALID' | 'UNKNOWN' | 'PENDING' | 'FAILED_CONFIRMED' | 'SUCCEEDED_VERIFIED' {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'INVALID';
  const response = value as Record<string, unknown>;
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
  ];
  if (
    names.some((name) => response[name] !== undefined && typeof response[name] !== 'string') ||
    typeof response.vnp_SecureHash !== 'string' ||
    !/^[a-f\d]{128}$/i.test(response.vnp_SecureHash)
  )
    return 'INVALID';
  let signature: string;
  try {
    signature = signVnpayPipeFields(
      names.map((name) => (response[name] as string | undefined) ?? ''),
      expected.hashSecret,
    );
  } catch {
    return 'INVALID';
  }
  const actual = Buffer.from(signature, 'hex');
  const supplied = Buffer.from(response.vnp_SecureHash, 'hex');
  if (
    actual.length !== supplied.length ||
    !timingSafeEqual(actual, supplied) ||
    response.vnp_Command !== 'refund' ||
    response.vnp_TmnCode !== expected.tmnCode ||
    response.vnp_TxnRef !== expected.txnRef ||
    decodeLegacyVnpayAmount(response.vnp_Amount) !== expected.amountVnd ||
    response.vnp_TransactionType !== expected.transactionType ||
    typeof response.vnp_ResponseId !== 'string' ||
    !/^[A-Za-z0-9]{1,32}$/.test(response.vnp_ResponseId) ||
    typeof response.vnp_ResponseCode !== 'string' ||
    !/^\d{2}$/.test(response.vnp_ResponseCode) ||
    typeof response.vnp_Message !== 'string' ||
    !response.vnp_Message ||
    typeof response.vnp_OrderInfo !== 'string' ||
    !response.vnp_OrderInfo
  )
    return 'INVALID';
  if (response.vnp_ResponseCode !== '00') return response.vnp_ResponseCode === '94' ? 'PENDING' : 'UNKNOWN';
  if (
    typeof response.vnp_TransactionNo !== 'string' ||
    !/^\d{1,15}$/.test(response.vnp_TransactionNo) ||
    typeof response.vnp_BankCode !== 'string' ||
    !/^[A-Za-z0-9]{3,20}$/.test(response.vnp_BankCode) ||
    (response.vnp_PayDate !== undefined &&
      response.vnp_PayDate !== '' &&
      !/^\d{14}$/.test(response.vnp_PayDate as string))
  )
    return 'INVALID';
  if (response.vnp_TransactionStatus === '05' || response.vnp_TransactionStatus === '06') return 'PENDING';
  if (response.vnp_TransactionStatus === '09') return 'FAILED_CONFIRMED';
  if (response.vnp_TransactionStatus === '00') return 'SUCCEEDED_VERIFIED';
  return 'UNKNOWN';
}
