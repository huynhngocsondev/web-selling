import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import {
  canonicalizeVnpayParams,
  decodeVnpayAmount,
  encodeVnpayAmount,
  signVnpayParams,
} from './vnpay-codec.js';

export const VNPAY_SANDBOX_PAY_URL = 'https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html';
export const VNPAY_SANDBOX_QUERY_URL = 'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction';
const CODE = /^[A-Za-z0-9]{8}$/;
const REF = /^[A-Za-z0-9]{1,100}$/;
const DATE = /^\d{14}$/;

export function formatVnpayRequestTimestamp(value: Date): string {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime()))
    throw new Error('Thời điểm yêu cầu VNPAY không hợp lệ.');
  const shifted = new Date(value.getTime() + 7 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear().toString().padStart(4, '0')}${(shifted.getUTCMonth() + 1).toString().padStart(2, '0')}${shifted.getUTCDate().toString().padStart(2, '0')}${shifted.getUTCHours().toString().padStart(2, '0')}${shifted.getUTCMinutes().toString().padStart(2, '0')}${shifted.getUTCSeconds().toString().padStart(2, '0')}`;
}

export function createVnpayPayUrl(input: {
  tmnCode: string;
  hashSecret: string;
  returnUrl: string;
  attemptReference: string;
  amountVnd: bigint;
  orderCreatedAt?: Date;
  createdAt: Date;
  paymentDueAt: Date;
  now: Date;
  clientIp: string;
}): { url: string; transactionDate: string } {
  let returnUrl: URL;
  try {
    returnUrl = new URL(input.returnUrl);
  } catch {
    throw new Error('Return URL VNPAY không hợp lệ.');
  }
  const orderCreatedAt = input.orderCreatedAt ?? input.createdAt;
  if (
    !CODE.test(input.tmnCode) ||
    !input.hashSecret ||
    returnUrl.protocol !== 'https:' ||
    returnUrl.username ||
    returnUrl.password ||
    input.returnUrl.length > 255 ||
    !REF.test(input.attemptReference) ||
    !isIP(input.clientIp) ||
    !Number.isFinite(orderCreatedAt.getTime()) ||
    !Number.isFinite(input.createdAt.getTime()) ||
    !Number.isFinite(input.paymentDueAt.getTime()) ||
    !Number.isFinite(input.now.getTime()) ||
    input.createdAt.getTime() < orderCreatedAt.getTime() ||
    input.now.getTime() < input.createdAt.getTime() ||
    input.now.getTime() >= input.paymentDueAt.getTime() ||
    input.paymentDueAt.getTime() - orderCreatedAt.getTime() !== 15 * 60_000
  ) {
    throw new Error('Dữ liệu yêu cầu VNPAY không hợp lệ.');
  }
  const transactionDate = formatVnpayRequestTimestamp(input.createdAt);
  const params = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: input.tmnCode,
    vnp_Amount: encodeVnpayAmount(input.amountVnd),
    vnp_CreateDate: transactionDate,
    vnp_CurrCode: 'VND',
    vnp_IpAddr: input.clientIp,
    vnp_Locale: 'vn',
    vnp_OrderInfo: `Thanh toan ${input.attemptReference}`,
    vnp_OrderType: 'other',
    vnp_ReturnUrl: input.returnUrl,
    vnp_TxnRef: input.attemptReference,
    vnp_ExpireDate: formatVnpayRequestTimestamp(input.paymentDueAt),
  };
  return {
    url: `${VNPAY_SANDBOX_PAY_URL}?${canonicalizeVnpayParams(params)}&vnp_SecureHash=${signVnpayParams(params, input.hashSecret)}`,
    transactionDate,
  };
}

export function signVnpayPipeFields(fields: readonly string[], secret: string): string {
  if (!secret || fields.some((field) => typeof field !== 'string' || field.includes('|')))
    throw new Error('Dữ liệu checksum VNPAY không hợp lệ.');
  return createHmac('sha512', secret).update(fields.join('|'), 'utf8').digest('hex');
}

export function createVnpayQueryRequest(input: {
  requestId: string;
  tmnCode: string;
  hashSecret: string;
  txnRef: string;
  transactionDate: string;
  createDate: string;
  serverIp: string;
  orderInfo: string;
}): Record<string, string> {
  if (
    !/^[A-Za-z0-9]{1,32}$/.test(input.requestId) ||
    !CODE.test(input.tmnCode) ||
    !REF.test(input.txnRef) ||
    !DATE.test(input.transactionDate) ||
    !DATE.test(input.createDate) ||
    !isIP(input.serverIp) ||
    !input.orderInfo ||
    input.orderInfo.length > 255
  )
    throw new Error('Yêu cầu truy vấn VNPAY không hợp lệ.');
  const fields = [
    input.requestId,
    '2.1.0',
    'querydr',
    input.tmnCode,
    input.txnRef,
    input.transactionDate,
    input.createDate,
    input.serverIp,
    input.orderInfo,
  ];
  return {
    vnp_RequestId: input.requestId,
    vnp_Version: '2.1.0',
    vnp_Command: 'querydr',
    vnp_TmnCode: input.tmnCode,
    vnp_TxnRef: input.txnRef,
    vnp_TransactionDate: input.transactionDate,
    vnp_CreateDate: input.createDate,
    vnp_IpAddr: input.serverIp,
    vnp_OrderInfo: input.orderInfo,
    vnp_SecureHash: signVnpayPipeFields(fields, input.hashSecret),
  };
}

/**
 * Signature + binding only. A VNPAY query response can identify a paid transaction but its
 * PayDate is not server ingress evidence; the caller must keep settlement in reconciliation
 * until a signed IPN supplies the server-receivedAt.
 */
export function interpretVnpayQueryResponse(
  value: unknown,
  expected: { tmnCode: string; hashSecret: string; txnRef: string; amountVnd: bigint },
): {
  status: 'INVALID' | 'UNKNOWN' | 'FAILED_CONFIRMED' | 'RECONCILIATION_REQUIRED';
  rawPayDate?: string | null;
  transactionNo?: string;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { status: 'INVALID' };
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
    'vnp_PromotionCode',
    'vnp_PromotionAmount',
  ];
  if (
    names.some((name) => response[name] !== undefined && typeof response[name] !== 'string') ||
    typeof response.vnp_SecureHash !== 'string' ||
    !/^[a-f\d]{128}$/i.test(response.vnp_SecureHash)
  )
    return { status: 'INVALID' };
  let expectedSignature: string;
  try {
    expectedSignature = signVnpayPipeFields(
      names.map((name) => (response[name] as string | undefined) ?? ''),
      expected.hashSecret,
    );
  } catch {
    return { status: 'INVALID' };
  }
  if (
    !timingSafeEqual(Buffer.from(expectedSignature, 'hex'), Buffer.from(response.vnp_SecureHash, 'hex')) ||
    response.vnp_TmnCode !== expected.tmnCode ||
    response.vnp_TxnRef !== expected.txnRef ||
    decodeVnpayAmount(response.vnp_Amount) !== expected.amountVnd ||
    response.vnp_Command !== 'querydr' ||
    typeof response.vnp_ResponseId !== 'string' ||
    !/^[A-Za-z0-9]{1,32}$/.test(response.vnp_ResponseId) ||
    typeof response.vnp_ResponseCode !== 'string' ||
    !/^\d{2}$/.test(response.vnp_ResponseCode) ||
    typeof response.vnp_Message !== 'string' ||
    !response.vnp_Message ||
    typeof response.vnp_OrderInfo !== 'string' ||
    !response.vnp_OrderInfo
  )
    return { status: 'INVALID' };
  if (response.vnp_ResponseCode !== '00') return { status: 'UNKNOWN' };
  if (
    response.vnp_TransactionStatus === '02' &&
    response.vnp_TransactionType === '01' &&
    typeof response.vnp_TransactionNo === 'string' &&
    /^\d{1,15}$/.test(response.vnp_TransactionNo)
  )
    return { status: 'FAILED_CONFIRMED' };
  if (
    response.vnp_TransactionStatus !== '00' ||
    response.vnp_TransactionType !== '01' ||
    typeof response.vnp_TransactionNo !== 'string' ||
    !/^\d{1,15}$/.test(response.vnp_TransactionNo)
  )
    return { status: 'UNKNOWN' };
  if (
    (response.vnp_PayDate !== undefined &&
      response.vnp_PayDate !== '' &&
      !/^\d{14}$/.test(response.vnp_PayDate as string)) ||
    typeof response.vnp_BankCode !== 'string' ||
    !/^[A-Za-z0-9]{3,20}$/.test(response.vnp_BankCode)
  )
    return { status: 'INVALID' };
  return {
    status: 'RECONCILIATION_REQUIRED',
    transactionNo: response.vnp_TransactionNo,
    rawPayDate:
      typeof response.vnp_PayDate === 'string' && response.vnp_PayDate ? response.vnp_PayDate : null,
  };
}
