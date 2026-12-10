import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
// Old deployments may still set this variable; it must never re-enable refund submission.
process.env.VNPAY_REFUND_SANDBOX_ENABLED = 'true';
process.env.VNPAY_TMN_CODE = 'TEST1234';
process.env.VNPAY_HASH_SECRET = 'TEST_ONLY_REFUND_SECRET';
const h = await import('../helpers/checkout-api.js');
const { seedTestOnlyOrder, seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const { Types } = await import('mongoose');
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const PaymentEvent = (await import('../../src/models/PaymentEvent.js')).default;
const RefundCase = (await import('../../src/models/RefundCase.js')).default;
const RefundAttempt = (await import('../../src/models/RefundAttempt.js')).default;
const Order = (await import('../../src/models/Order.js')).default;
const ReturnRefundObligation = (await import('../../src/models/ReturnRefundObligation.js')).default;
const CustomerReturnRequest = (await import('../../src/models/CustomerReturnRequest.js')).default;
const { recordReturnRefundTransfer } = await import('../../src/payments/return-refund-service.js');
const { verifyVnpayRefundResult } = await import('../../src/payments/vnpay-refund-service.js');
const { recordRefundTransfer } = await import('../../src/payments/refund-service.js');
const { createRefundEvidenceFixture } = await import('../helpers/refund-evidence-fixture.js');
const { signVnpayPipeFields } = await import('../../src/payments/providers/vnpay-legacy-refund-contract.js');
let adminId = '';
let customerId = '';
let admin: import('../helpers/checkout-api.js').CheckoutTestSession;
let staff: import('../helpers/checkout-api.js').CheckoutTestSession;
let shipping: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;
let providerTransactionNo = 30000;
before(async () => {
  await h.startCheckoutApiTest();
  const a = await h.createCheckoutUser('ADMIN');
  const c = await h.createCheckoutUser('CUSTOMER');
  const s = await h.createCheckoutUser('STAFF');
  adminId = String(a._id);
  customerId = String(c._id);
  admin = await h.loginCheckoutUser(a.email);
  staff = await h.loginCheckoutUser(s.email);
  shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
});
after(h.stopCheckoutApiTest);

async function fixture() {
  const id = new Types.ObjectId().toHexString();
  const now = new Date();
  const order = await seedTestOnlyOrder({
    customerId,
    orderCode: `REF-${id}`,
    idempotencyKey: `REF-${id}`,
    status: 'CANCELLED',
    reservationStatus: 'RELEASED',
    items: [
      {
        variantId: new Types.ObjectId().toHexString(),
        sku: id,
        productName: 'TEST_ONLY',
        unitPriceVnd: 100n,
        quantity: 1n,
      },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY',
      localityId: shipping.localityId,
      catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 100n,
    baseFeeVnd: 0n,
    groupSurchargeVnd: 0n,
    now,
  });
  const payment = await Payment.create({
    orderId: order.orderId,
    customerId,
    method: 'VNPAY',
    providerId: 'VNPAY',
    deadlinePolicyVersion: '008_V1',
    status: 'CANCELLED',
    amountDueVnd: 100n,
    verifiedReceivedAmountVnd: 100n,
    paymentDueAt: new Date(+now + 900_000),
    verificationEndsAt: new Date(+now + 1200_000),
  });
  const original = await PaymentAttempt.create({
    orderId: order.orderId,
    paymentId: payment._id,
    attemptId: id,
    method: 'VNPAY',
    providerId: 'VNPAY',
    idempotencyKey: id,
    requestFingerprint: 'a'.repeat(64),
    vnpTxnRef: id,
    status: 'UNKNOWN',
    createdAt: now,
    expiresAt: new Date(+now + 900_000),
  });
  const receipt = await PaymentEvent.create({
    eventKind: 'VERIFIED_RECEIPT',
    provider: 'VNPAY',
    providerAccountScope: 'TEST1234',
    providerTransactionId: `${Date.now()}${id.slice(-2).replace(/[a-f]/g, '1')}`,
    paymentAttemptId: original._id,
    paymentId: payment._id,
    orderId: order.orderId,
    amountVnd: 100n,
    source: 'TEST_ONLY',
    currency: 'VND',
  });
  const entry = await RefundCase.create({
    orderId: order.orderId,
    paymentId: payment._id,
    receiptEventIds: [receipt._id],
    targetAmountVnd: 100n,
    reason: 'VNPAY_CANCELLED_UNVERIFIED_TIME',
    status: 'PENDING_REVIEW',
    createdBy: adminId,
  });
  return { payment, entry, orderId: order.orderId, id };
}

async function returnFixture() {
  const f = await fixture();
  await RefundCase.deleteOne({ _id: f.entry._id });
  await Payment.updateOne({ _id: f.payment._id }, { $set: { status: 'PAID' } });
  await Order.updateOne({ _id: f.orderId }, { $set: { cancelReason: 'PAID_CANCEL_APPROVED' } });
  const order = await Order.findById(f.orderId);
  assert.ok(order);
  const request = await CustomerReturnRequest.create({
    orderId: order._id,
    paymentId: f.payment._id,
    customerId,
    type: 'CANCEL_PAID_BEFORE_SHIPPING',
    reason: 'TEST_ONLY',
    idempotencyKey: `REQUEST-${order.id}`,
    requestFingerprint: 'b'.repeat(64),
    status: 'REFUND_PENDING',
  });
  const obligation = await ReturnRefundObligation.create({
    requestId: request._id,
    orderId: order._id,
    paymentId: f.payment._id,
    targetAmountVnd: 100n,
    lines: [{ orderItemId: order.items[0]!._id, quantity: 1n, amountVnd: 100n }],
  });
  return { ...f, request, obligation };
}

async function seedHistoricalAttempt(
  f: Awaited<ReturnType<typeof fixture>> | Awaited<ReturnType<typeof returnFixture>>,
  targetKind: 'CASE' | 'RETURN',
  targetId: string,
  amountVnd = 100n,
) {
  const original = await PaymentAttempt.findOne({ paymentId: f.payment._id });
  assert.ok(original);
  const requestId = `OLD${new Types.ObjectId().toHexString()}`;
  return RefundAttempt.create({
    paymentId: f.payment._id,
    orderId: f.orderId,
    targetKind,
    targetId: new Types.ObjectId(targetId),
    amountVnd,
    requestId,
    idempotencyKey: `OLD-KEY-${requestId}`,
    actorId: adminId,
    tmnCode: 'TEST1234',
    txnRef: original.vnpTxnRef!,
    transactionNo: `${Date.now()}`,
    transactionDate: '20261106120000',
    transactionType: '03',
    orderInfo: `Refund ${requestId}`,
    status: 'UNKNOWN',
    version: 0,
  });
}

async function signed(attemptId: string, patch: Record<string, string> = {}) {
  const attempt = await RefundAttempt.findById(attemptId);
  assert.ok(attempt);
  const raw: Record<string, string> = {
    vnp_ResponseId: attempt.requestId,
    vnp_Command: 'refund',
    vnp_ResponseCode: '00',
    vnp_Message: 'TEST_ONLY',
    vnp_TmnCode: attempt.tmnCode,
    vnp_TxnRef: attempt.txnRef,
    vnp_Amount: (attempt.amountVnd * 100n).toString(),
    vnp_BankCode: 'NCB',
    vnp_PayDate: '20261106120000',
    vnp_TransactionNo: `${providerTransactionNo++}`,
    vnp_TransactionType: attempt.transactionType,
    vnp_TransactionStatus: '00',
    vnp_OrderInfo: attempt.orderInfo,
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
  ];
  raw.vnp_SecureHash = signVnpayPipeFields(
    names.map((name) => raw[name]!),
    'TEST_ONLY_REFUND_SECRET',
  );
  return raw;
}

async function manual(f: Awaited<ReturnType<typeof fixture>>) {
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: String(f.entry._id),
    adminId,
  });
  return recordRefundTransfer({
    refundCaseId: String(f.entry._id),
    adminId,
    amountVnd: 100n,
    refundMethod: 'BANK_TRANSFER',
    evidenceIds,
    transferReference: `TEST_MANUAL_${f.entry.id}`,
    idempotencyKey: `TEST-MANUAL-${f.entry.id}`,
    expectedVersion: 0,
    now: new Date(),
    actualTransferConfirmed: true,
  });
}

test('new VNPAY refund submission is unavailable even with the legacy enable flag', async () => {
  const f = await fixture();
  const path = `/api/admin/refund-attempts/CASE/${f.entry.id}`;
  assert.equal((await h.checkoutApiRequest(path, 'GET')).status, 401);
  assert.equal((await h.checkoutApiRequest(path, 'GET', undefined, staff)).status, 403);
  const read = await h.checkoutApiRequest(path, 'GET', undefined, admin);
  assert.equal(read.status, 200);
  const dto = (await read.json()) as { manualOnly: boolean; pendingAmountVnd: string; attempts: unknown[] };
  assert.equal(dto.manualOnly, true);
  assert.equal(dto.pendingAmountVnd, '0');
  assert.deepEqual(dto.attempts, []);
  assert.equal((await h.checkoutApiRequest(path, 'POST', {}, { ...admin, csrfToken: '' })).status, 403);
  const send = await h.checkoutApiRequest(path, 'POST', {}, admin);
  assert.equal(send.status, 409);
  assert.equal(((await send.json()) as { error: { code: string } }).error.code, 'VNPAY_REFUND_MANUAL_ONLY');
  assert.equal(await RefundAttempt.countDocuments({ paymentId: f.payment._id }), 0);
});

test('historical UNKNOWN refund stays held and blocks manual refund without changing ledger', async () => {
  const f = await fixture();
  const old = await seedHistoricalAttempt(f, 'CASE', String(f.entry._id), 40n);
  await assert.rejects(manual(f), { code: 'REFUND_RESULT_UNKNOWN' });
  assert.equal((await RefundCase.findById(f.entry._id))?.amountRefundedVnd, 0n);
  assert.equal((await RefundAttempt.findById(old._id))?.status, 'UNKNOWN');
  const response = await h.checkoutApiRequest(
    `/api/admin/refund-attempts/CASE/${f.entry.id}`,
    'GET',
    undefined,
    admin,
  );
  const dto = (await response.json()) as { pendingAmountVnd: string; manualOnly: boolean };
  assert.equal(dto.pendingAmountVnd, '40');
  assert.equal(dto.manualOnly, true);
});

test('signed historical provider success commits a return refund once and completes its request', async () => {
  const f = await returnFixture();
  const old = await seedHistoricalAttempt(f, 'RETURN', String(f.obligation._id));
  const raw = await signed(String(old._id));
  const results = await Promise.all([
    verifyVnpayRefundResult(String(old._id), raw),
    verifyVnpayRefundResult(String(old._id), raw),
  ]);
  assert.ok(results.every((result) => result.status === 'SUCCEEDED_VERIFIED'));
  assert.equal((await ReturnRefundObligation.findById(f.obligation._id))?.amountRefundedVnd, 100n);
  assert.equal((await CustomerReturnRequest.findById(f.request._id))?.status, 'COMPLETED');
  assert.equal(
    await PaymentEvent.countDocuments({
      returnRefundObligationId: f.obligation._id,
      eventKind: 'PROVIDER_REFUND_CONFIRMED',
    }),
    1,
  );
});

test('unverified historical outcomes retain the hold; confirmed failure releases it for evidenced manual refund', async () => {
  const f = await fixture();
  const old = await seedHistoricalAttempt(f, 'CASE', String(f.entry._id), 40n);
  for (const patch of [
    { vnp_TransactionStatus: '05' },
    { vnp_TransactionStatus: '06' },
    { vnp_ResponseCode: '94' },
    { vnp_Amount: '9900' },
    { vnp_TxnRef: 'WRONG' },
    { vnp_OrderInfo: 'Refund another' },
  ]) {
    const result = await verifyVnpayRefundResult(String(old._id), await signed(String(old._id), patch));
    assert.ok(['PENDING', 'UNKNOWN'].includes(result.status));
    await assert.rejects(manual(f), { code: 'REFUND_RESULT_UNKNOWN' });
  }
  const invalidSignature = { ...(await signed(String(old._id))), vnp_SecureHash: '0'.repeat(128) };
  assert.equal((await verifyVnpayRefundResult(String(old._id), invalidSignature)).status, 'UNKNOWN');
  assert.equal(
    (
      await verifyVnpayRefundResult(
        String(old._id),
        await signed(String(old._id), { vnp_TransactionStatus: '09' }),
      )
    ).status,
    'FAILED_CONFIRMED',
  );
  await assert.rejects(
    recordRefundTransfer({
      refundCaseId: String(f.entry._id),
      adminId,
      amountVnd: 100n,
      refundMethod: 'BANK_TRANSFER',
      evidenceIds: [],
      transferReference: `TEST_MANUAL_${f.entry.id}`,
      idempotencyKey: `TEST-MANUAL-${f.entry.id}`,
      expectedVersion: 0,
      now: new Date(),
      actualTransferConfirmed: true,
    }),
    /thông tin/i,
  );
  const completed = await manual(f);
  assert.equal(completed.status, 'REFUNDED');
  const event = await PaymentEvent.findOne({
    refundCaseId: f.entry._id,
    eventKind: 'REFUND_TRANSFER_CONFIRMED',
  });
  assert.equal(event?.refundMethod, 'BANK_TRANSFER');
  assert.equal(event?.refundEvidenceIds.length, 1);
  assert.equal((await RefundAttempt.findById(old._id))?.status, 'FAILED_CONFIRMED');
});

test('manual VNPAY refund replay is idempotent and same evidence is required', async () => {
  const f = await fixture();
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: String(f.entry._id),
    adminId,
  });
  const input = {
    refundCaseId: String(f.entry._id),
    adminId,
    amountVnd: 100n,
    transferReference: `TEST_MANUAL_${f.entry.id}`,
    refundMethod: 'BANK_TRANSFER' as const,
    evidenceIds,
    idempotencyKey: `TEST-MANUAL-${f.entry.id}`,
    expectedVersion: 0,
    now: new Date(),
    actualTransferConfirmed: true,
  };
  const first = await recordRefundTransfer(input);
  assert.equal(first.status, 'REFUNDED');
  const replay = await recordRefundTransfer(input);
  assert.equal(replay.status, 'REPLAY');
  await assert.rejects(recordRefundTransfer({ ...input, evidenceIds: [new Types.ObjectId().toString()] }), {
    code: 'REFUND_IDEMPOTENCY_KEY_REUSED',
  });
  assert.equal(
    await PaymentEvent.countDocuments({ refundCaseId: f.entry._id, eventKind: 'REFUND_TRANSFER_CONFIRMED' }),
    1,
  );
  assert.equal(await RefundAttempt.countDocuments({ paymentId: f.payment._id }), 0);
});

test('manual return refund requires evidence and exposes it in the return history event', async () => {
  const f = await returnFixture();
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(f.obligation._id),
    adminId,
  });
  const input = {
    adminId,
    obligationId: String(f.obligation._id),
    expectedVersion: 0,
    amountVnd: 100n,
    transferReference: 'TEST_RETURN_MANUAL',
    refundMethod: 'BANK_TRANSFER' as const,
    evidenceIds,
    idempotencyKey: 'TEST-RETURN-MANUAL',
    actualTransferConfirmed: true,
    now: new Date(),
  };
  const completed = await recordReturnRefundTransfer(input);
  assert.equal(completed.status, 'REFUNDED');
  const event = await PaymentEvent.findOne({
    returnRefundObligationId: f.obligation._id,
    eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED',
  });
  assert.equal(event?.refundMethod, 'BANK_TRANSFER');
  assert.equal(event?.refundEvidenceIds.length, 1);
});
