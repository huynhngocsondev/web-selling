import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { buildMomoCaptureWalletRequest, buildMomoQueryRequest, canonicalizeMomoIpn, canonicalizeMomoCaptureRequest, signMomoCanonicalString,
  verifyMomoCaptureResponse, verifyMomoIpnSignature, isMomoSandboxPayUrl } from '../../src/payments/providers/momo-contract.js';

const secretKey = 'TEST_ONLY_MOMO_SECRET';
const createInput = { partnerCode: 'TESTPARTNER', accessKey: 'TEST_ONLY_ACCESS', secretKey, requestId: 'ATT-0123456789ABCDEF',
  orderId: 'ATT-0123456789ABCDEF', amountVnd: 12_345n, orderInfo: 'OD-TEST-001', redirectUrl: 'https://merchant.example.test/payments/momo/return',
  ipnUrl: 'https://merchant.example.test/api/payments/momo/ipn', extraData: 'ATT-0123456789ABCDEF' };

test('captureWallet request binds exact VND amount, partner, stable attempt IDs, URLs and HMAC', () => {
  const request = buildMomoCaptureWalletRequest(createInput);
  const canonical = 'accessKey=TEST_ONLY_ACCESS&amount=12345&extraData=ATT-0123456789ABCDEF&ipnUrl=https://merchant.example.test/api/payments/momo/ipn' +
    '&orderId=ATT-0123456789ABCDEF&orderInfo=OD-TEST-001&partnerCode=TESTPARTNER&redirectUrl=https://merchant.example.test/payments/momo/return' +
    '&requestId=ATT-0123456789ABCDEF&requestType=captureWallet';
  assert.equal(canonicalizeMomoCaptureRequest({ ...createInput }), canonical);
  assert.equal(request.requestType, 'captureWallet'); assert.equal(request.amount, 12_345);
  assert.equal(request.accessKey, createInput.accessKey);
  assert.equal(request.orderId, request.requestId); assert.equal(request.autoCapture, true);
  assert.equal(request.signature, createHmac('sha256', secretKey).update(canonical).digest('hex'));
});

test('IPN signature verification binds partner/order/request/amount/result/time fields', () => {
  const payload: Record<string, unknown> = { partnerCode: 'TESTPARTNER', orderId: 'ATT-0123456789ABCDEF', requestId: 'ATT-0123456789ABCDEF',
    amount: 12_345, orderInfo: 'OD-TEST-001', orderType: 'momo_wallet', transId: 'TX-10001', resultCode: 0,
    message: 'Success', payType: 'qr', responseTime: 1_800_000_000_000, extraData: 'ATT-0123456789ABCDEF' };
  const canonical = canonicalizeMomoIpn(payload, 'TEST_ONLY_ACCESS'); assert.ok(canonical);
  const signed = { ...payload, signature: signMomoCanonicalString(canonical, secretKey) };
  assert.equal(verifyMomoIpnSignature(signed, 'TEST_ONLY_ACCESS', secretKey), true);
  assert.equal(verifyMomoIpnSignature({ ...signed, amount: 12_346 }, 'TEST_ONLY_ACCESS', secretKey), false);
  assert.equal(verifyMomoIpnSignature({ ...signed, partnerCode: 'OTHER' }, 'TEST_ONLY_ACCESS', secretKey), false);
  assert.equal(verifyMomoIpnSignature({ ...signed, signature: '0'.repeat(64) }, 'TEST_ONLY_ACCESS', secretKey), false);
});

test('query request has a distinct requestId, keeps the original orderId, and signs query fields in order', () => {
  const query = buildMomoQueryRequest({ partnerCode: 'TESTPARTNER', accessKey: 'TEST_ONLY_ACCESS', secretKey,
    requestId: 'QUERY-0123456789ABCDEF', orderId: 'ATT-0123456789ABCDEF' });
  const canonical = 'accessKey=TEST_ONLY_ACCESS&orderId=ATT-0123456789ABCDEF&partnerCode=TESTPARTNER&requestId=QUERY-0123456789ABCDEF';
  assert.equal(query.orderId, 'ATT-0123456789ABCDEF');
  assert.equal(query.requestId, 'QUERY-0123456789ABCDEF');
  assert.notEqual(query.requestId, query.orderId);
  assert.equal(query.signature, createHmac('sha256', secretKey).update(canonical).digest('hex'));
});

test('capture response must be signed and bound; only sandbox HTTPS pay links are accepted', () => {
  const response: Record<string, unknown> = { amount: 12_345, extraData: createInput.extraData, message: 'Success', orderId: createInput.orderId,
    orderInfo: createInput.orderInfo, partnerCode: createInput.partnerCode, payUrl: 'https://test-payment.momo.vn/v2/gateway/pay?token=TEST_ONLY',
    requestId: createInput.requestId, responseTime: 1_800_000_000_000, resultCode: 0 };
  const canonical = 'accessKey=TEST_ONLY_ACCESS&amount=12345&extraData=ATT-0123456789ABCDEF&message=Success&orderId=ATT-0123456789ABCDEF' +
    '&orderInfo=OD-TEST-001&partnerCode=TESTPARTNER&payUrl=https://test-payment.momo.vn/v2/gateway/pay?token=TEST_ONLY' +
    '&requestId=ATT-0123456789ABCDEF&responseTime=1800000000000&resultCode=0';
  response.signature = createHmac('sha256', secretKey).update(canonical).digest('hex');
  assert.equal(verifyMomoCaptureResponse(response, { partnerCode: createInput.partnerCode, accessKey: createInput.accessKey,
    secretKey, requestId: createInput.requestId, orderId: createInput.orderId, amountVnd: createInput.amountVnd }), true);
  assert.equal(isMomoSandboxPayUrl(response.payUrl), true);
  assert.equal(isMomoSandboxPayUrl('https://momo.example.test/pay'), false);
  assert.equal(verifyMomoCaptureResponse({ ...response, orderId: 'OTHER' }, { partnerCode: createInput.partnerCode, accessKey: createInput.accessKey,
    secretKey, requestId: createInput.requestId, orderId: createInput.orderId, amountVnd: createInput.amountVnd }), false);
});

test('captureWallet refuses VND amounts outside the exact safe integer range', () => {
  assert.throws(() => buildMomoCaptureWalletRequest({ ...createInput, amountVnd: BigInt(Number.MAX_SAFE_INTEGER) + 1n }));
});
