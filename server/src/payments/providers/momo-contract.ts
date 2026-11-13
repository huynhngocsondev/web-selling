import { createHmac, timingSafeEqual } from 'node:crypto';

export const MOMO_SANDBOX_CAPTURE_URL = 'https://test-payment.momo.vn/v2/gateway/api/create';
export const MOMO_SANDBOX_QUERY_URL = 'https://test-payment.momo.vn/v2/gateway/api/query';
export const MOMO_CAPTURE_REQUEST_TYPE = 'captureWallet';

export function assertMomoAmount(amountVnd: bigint): number {
  if (typeof amountVnd !== 'bigint' || amountVnd <= 0n || amountVnd > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('MoMo VND amount must be a positive safe integer.');
  }
  return Number(amountVnd);
}

export interface MomoCaptureRequestInput {
  partnerCode: string; accessKey: string; secretKey: string; requestId: string; orderId: string; amountVnd: bigint;
  orderInfo: string; redirectUrl: string; ipnUrl: string; extraData?: string;
}

export interface MomoIpnPayload {
  partnerCode: string; orderId: string; requestId: string; amount: number; orderInfo: string; orderType: string;
  transId: string; resultCode: number; message: string; payType: string; responseTime: number; extraData: string; signature: string;
}

export function signMomoCanonicalString(value: string, secretKey: string): string {
  if (!secretKey) throw new Error('MoMo secret is not configured.');
  return createHmac('sha256', secretKey).update(value, 'utf8').digest('hex');
}

function verifySignature(canonical: string, signature: unknown, secretKey: string): boolean {
  if (typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) return false;
  try {
    const expected = Buffer.from(signMomoCanonicalString(canonical, secretKey), 'hex');
    const actual = Buffer.from(signature, 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch { return false; }
}

export function canonicalizeMomoCaptureRequest(input: Omit<MomoCaptureRequestInput, 'secretKey'>): string {
  return `accessKey=${input.accessKey}&amount=${input.amountVnd.toString()}&extraData=${input.extraData ?? ''}&ipnUrl=${input.ipnUrl}` +
    `&orderId=${input.orderId}&orderInfo=${input.orderInfo}&partnerCode=${input.partnerCode}&redirectUrl=${input.redirectUrl}` +
    `&requestId=${input.requestId}&requestType=${MOMO_CAPTURE_REQUEST_TYPE}`;
}

export function buildMomoCaptureWalletRequest(input: MomoCaptureRequestInput): Record<string, string | number | boolean> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(input.partnerCode) || !input.accessKey || !input.secretKey ||
      !/^[A-Za-z0-9._:-]{1,64}$/.test(input.requestId) || !/^[A-Za-z0-9._:-]{1,64}$/.test(input.orderId) ||
      typeof input.amountVnd !== 'bigint' ||
      !input.orderInfo || input.orderInfo.length > 255 || !validHttpsUrl(input.redirectUrl) || !validHttpsUrl(input.ipnUrl) ||
      (input.extraData !== undefined && (typeof input.extraData !== 'string' || input.extraData.length > 1024))) {
    throw new Error('MoMo captureWallet request is invalid.');
  }
  const amount = assertMomoAmount(input.amountVnd);
  const unsigned = { partnerCode: input.partnerCode, accessKey: input.accessKey, requestId: input.requestId, orderId: input.orderId,
    amountVnd: input.amountVnd, orderInfo: input.orderInfo, redirectUrl: input.redirectUrl, ipnUrl: input.ipnUrl, extraData: input.extraData ?? '' };
  return { partnerCode: input.partnerCode, accessKey: input.accessKey, requestId: input.requestId, orderId: input.orderId, amount,
    orderInfo: input.orderInfo, redirectUrl: input.redirectUrl, ipnUrl: input.ipnUrl, lang: 'vi', requestType: MOMO_CAPTURE_REQUEST_TYPE,
    autoCapture: true, extraData: input.extraData ?? '', signature: signMomoCanonicalString(canonicalizeMomoCaptureRequest(unsigned), input.secretKey) };
}

export function buildMomoQueryRequest(input: { partnerCode: string; accessKey: string; secretKey: string; requestId: string; orderId: string }): Record<string, string> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(input.partnerCode) || !input.accessKey || !input.secretKey ||
      !/^[A-Za-z0-9._:-]{1,64}$/.test(input.requestId) || !/^[A-Za-z0-9._:-]{1,64}$/.test(input.orderId)) throw new Error('MoMo query request is invalid.');
  const canonical = `accessKey=${input.accessKey}&orderId=${input.orderId}&partnerCode=${input.partnerCode}&requestId=${input.requestId}`;
  return { partnerCode: input.partnerCode, requestId: input.requestId, orderId: input.orderId, lang: 'vi',
    signature: signMomoCanonicalString(canonical, input.secretKey) };
}

/** Query response is treated as observation only; it never supplies paid-time evidence by itself. */
export function verifyMomoQueryResponse(value: unknown, input: { partnerCode: string; accessKey: string; secretKey: string; requestId: string; orderId: string; amountVnd: bigint }): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const canonical = canonicalizeMomoIpn(value, input.accessKey);
  return canonical !== null && verifySignature(canonical, value.signature, input.secretKey) &&
    value.partnerCode === input.partnerCode && value.requestId === input.requestId && value.orderId === input.orderId &&
    value.amount === Number(input.amountVnd);
}

export function canonicalizeMomoCaptureResponse(value: Record<string, unknown>, accessKey: string): string | null {
  const fields = ['amount', 'extraData', 'message', 'orderId', 'orderInfo', 'partnerCode', 'payUrl', 'requestId', 'responseTime', 'resultCode'] as const;
  if (fields.some((field) => value[field] === undefined || value[field] === null ||
      !['string', 'number'].includes(typeof value[field]) || (typeof value[field] === 'number' && !Number.isSafeInteger(value[field])))) return null;
  return `accessKey=${accessKey}&amount=${value.amount}&extraData=${value.extraData}&message=${value.message}&orderId=${value.orderId}` +
    `&orderInfo=${value.orderInfo}&partnerCode=${value.partnerCode}&payUrl=${value.payUrl}&requestId=${value.requestId}` +
    `&responseTime=${value.responseTime}&resultCode=${value.resultCode}`;
}

export function verifyMomoCaptureResponse(value: unknown, expected: { partnerCode: string; accessKey: string; secretKey: string; requestId: string; orderId: string; amountVnd: bigint }): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const canonical = canonicalizeMomoCaptureResponse(value, expected.accessKey);
  return canonical !== null && verifySignature(canonical, value.signature, expected.secretKey) &&
    value.partnerCode === expected.partnerCode && value.requestId === expected.requestId && value.orderId === expected.orderId &&
    value.amount === Number(expected.amountVnd);
}

export function canonicalizeMomoIpn(value: Record<string, unknown>, accessKey: string): string | null {
  const fields = ['amount', 'extraData', 'message', 'orderId', 'orderInfo', 'orderType', 'partnerCode', 'payType', 'requestId', 'responseTime', 'resultCode', 'transId'] as const;
  if (fields.some((field) => value[field] === undefined || value[field] === null ||
      !['string', 'number'].includes(typeof value[field]) || (typeof value[field] === 'number' && !Number.isSafeInteger(value[field])))) return null;
  return `accessKey=${accessKey}&amount=${value.amount}&extraData=${value.extraData}&message=${value.message}&orderId=${value.orderId}` +
    `&orderInfo=${value.orderInfo}&orderType=${value.orderType}&partnerCode=${value.partnerCode}&payType=${value.payType}` +
    `&requestId=${value.requestId}&responseTime=${value.responseTime}&resultCode=${value.resultCode}&transId=${value.transId}`;
}

export function verifyMomoIpnSignature(value: unknown, accessKey: string, secretKey: string): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const canonical = canonicalizeMomoIpn(value, accessKey);
  return canonical !== null && verifySignature(canonical, value.signature, secretKey);
}

export function isMomoSandboxPayUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'test-payment.momo.vn' && !url.username && !url.password && !url.hash;
  } catch { return false; }
}

function validHttpsUrl(value: string): boolean {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.hash && value.length <= 255; }
  catch { return false; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
