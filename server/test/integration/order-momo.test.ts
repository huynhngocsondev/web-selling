import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.MOMO_SANDBOX_ENABLED = 'true';
process.env.MOMO_CONTRACT_VERIFIED = 'true';
process.env.MOMO_PARTNER_CODE = 'TESTPARTNER';
process.env.MOMO_ACCESS_KEY = 'TEST_ONLY_MOMO_ACCESS_KEY';
process.env.MOMO_SECRET_KEY = 'TEST_ONLY_MOMO_SECRET_KEY';
process.env.MOMO_RETURN_URL = 'https://merchant.example.test/payments/momo/return';
process.env.MOMO_IPN_URL = 'https://merchant.example.test/api/payments/momo/ipn';

const h = await import('../helpers/checkout-api.js');
const { seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const Order = (await import('../../src/models/Order.js')).default;
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const PaymentEvent = (await import('../../src/models/PaymentEvent.js')).default;
const InventoryReservation = (await import('../../src/models/InventoryReservation.js')).default;
const { MomoSandboxPaymentProvider } = await import('../../src/payments/providers/momo-provider.js');
const { recoverMomoAttempt } = await import('../../src/payments/providers/momo-recovery.js');
const { canonicalizeMomoCaptureResponse, canonicalizeMomoIpn, signMomoCanonicalString } = await import('../../src/payments/providers/momo-contract.js');
const { setPaymentProviderTestOverride } = await import('../../src/payments/payment-provider.js');

let customerId = ''; let customer: import('../helpers/checkout-api.js').CheckoutTestSession;
let admin: import('../helpers/checkout-api.js').CheckoutTestSession;
let shipping: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;
let transportMode: 'HANDOFF' | 'TIMEOUT' | 'HTTP_422_7000' = 'HANDOFF';
let createCalls = 0; let queryCalls = 0; let lastCreateBody: Record<string, unknown> | null = null; let lastQueryBody: Record<string, unknown> | null = null;
let restoreProvider: (() => void) | undefined;

const fakeTransport: typeof fetch = async (url, init) => {
  const target = String(url); const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
  if (target.endsWith('/create')) {
    createCalls++; lastCreateBody = body;
    if (transportMode === 'TIMEOUT') throw new Error('TEST_ONLY simulated timeout after request send');
    if (transportMode === 'HTTP_422_7000') {
      return new Response(JSON.stringify({ resultCode: 7000, message: 'TEST_ONLY request is being processed' }),
        { status: 422, headers: { 'Content-Type': 'application/json' } });
    }
    const response: Record<string, unknown> = { partnerCode: 'TESTPARTNER', requestId: body.requestId, orderId: body.orderId,
      amount: body.amount, orderInfo: body.orderInfo, extraData: body.extraData, message: 'TEST_ONLY created',
      payUrl: `https://test-payment.momo.vn/v2/gateway/pay?requestId=${encodeURIComponent(String(body.requestId))}`,
      responseTime: Date.now(), resultCode: 0 };
    const canonical = canonicalizeMomoCaptureResponse(response, 'TEST_ONLY_MOMO_ACCESS_KEY'); assert.ok(canonical);
    response.signature = signMomoCanonicalString(canonical, 'TEST_ONLY_MOMO_SECRET_KEY');
    return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (target.endsWith('/query')) {
    queryCalls++; lastQueryBody = body;
    const response: Record<string, unknown> = { partnerCode: 'TESTPARTNER', requestId: body.requestId, orderId: body.orderId, amount: Number(lastCreateBody?.amount),
      orderInfo: 'TEST_ONLY query observation', orderType: 'momo_wallet', transId: `TX-${String(body.requestId)}`,
      resultCode: 0, message: 'TEST_ONLY provider query success', payType: 'qr', responseTime: Date.now(), extraData: String(body.requestId) };
    const canonical = canonicalizeMomoIpn(response, 'TEST_ONLY_MOMO_ACCESS_KEY'); assert.ok(canonical);
    response.signature = signMomoCanonicalString(canonical, 'TEST_ONLY_MOMO_SECRET_KEY');
    return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  throw new Error(`Unexpected TEST_ONLY MoMo transport target: ${target}`);
};

before(async () => {
  await h.startCheckoutApiTest();
  const [buyer, administrator] = await Promise.all([h.createCheckoutUser('CUSTOMER'), h.createCheckoutUser('ADMIN')]);
  customerId = String(buyer._id); [customer, admin] = await Promise.all([h.loginCheckoutUser(buyer.email), h.loginCheckoutUser(administrator.email)]);
  shipping = await seedTestOnlyShippingFixture({ actorId: String(administrator._id) });
  restoreProvider = setPaymentProviderTestOverride('MOMO', new MomoSandboxPaymentProvider(fakeTransport));
});
after(async () => { restoreProvider?.(); await h.stopCheckoutApiTest(); });

async function checkoutFixture(key: string) {
  const variant = await h.createCheckoutVariant();
  const assigned = await h.checkoutApiRequest(`/api/admin/catalog/variants/${variant.variantId}`, 'PATCH', { shippingGroupId: shipping.shippingGroupId }, admin);
  assert.equal(assigned.status, 200);
  const cart = await h.addCheckoutCartLine(customerId, variant.variantId);
  const address = { expectedCartId: cart.cartId, expectedCartVersion: cart.version, recipientName: 'TEST_ONLY MoMo', phone: '0000000000',
    streetAddress: 'TEST_ONLY MoMo street', localityId: shipping.localityId, wardCode: '00004' };
  const quoteResponse = await h.checkoutApiRequest('/api/checkout/quote', 'POST', address, customer); assert.equal(quoteResponse.status, 200);
  const quote = await quoteResponse.json() as { quoteFingerprint: string };
  const response = await h.checkoutApiRequest('/api/orders', 'POST', { ...address, quoteFingerprint: quote.quoteFingerprint, method: 'MOMO', idempotencyKey: key }, customer);
  assert.ok(response.status === 201 || response.status === 200, await response.clone().text());
  const body = await response.json() as { order: { id: string; orderCode: string; status: string; paymentDueAt: string; verificationEndsAt: string };
    payment: { method: string; status: string }; handoffStatus: string; handoffUrl?: string | null };
  return { variant, cart, address, quoteFingerprint: quote.quoteFingerprint, placementPayload: { ...address, quoteFingerprint: quote.quoteFingerprint, method: 'MOMO', idempotencyKey: key },
    responseStatus: response.status, body, payment: await Payment.findOne({ orderId: body.order.id }).exec(), attempt: await PaymentAttempt.findOne({ orderId: body.order.id }).exec() };
}

function signedIpn(input: { orderId: string; requestId: string; orderCode: string; amount: number; responseTime: number; transId: string;
  partnerCode?: string; resultCode?: number; extraData?: string }) {
  const raw: Record<string, unknown> = { partnerCode: input.partnerCode ?? 'TESTPARTNER', orderId: input.orderId, requestId: input.requestId,
    amount: input.amount, orderInfo: input.orderCode, orderType: 'momo_wallet', transId: input.transId,
    resultCode: input.resultCode ?? 0, message: 'TEST_ONLY callback', payType: 'qr', responseTime: input.responseTime,
    extraData: input.extraData ?? input.requestId };
  const canonical = canonicalizeMomoIpn(raw, 'TEST_ONLY_MOMO_ACCESS_KEY'); assert.ok(canonical);
  return { ...raw, signature: signMomoCanonicalString(canonical, 'TEST_ONLY_MOMO_SECRET_KEY') };
}

test('checkout creates one MoMo captureWallet handoff after order/holds commit; signed IPN settles once and Return is status-only', async () => {
  transportMode = 'HANDOFF'; createCalls = 0; queryCalls = 0;
  const f = await checkoutFixture('TEST-MOMO-PLACE-001'); assert.ok(f.payment && f.attempt);
  assert.equal(f.responseStatus, 201); assert.equal(f.body.order.status, 'PENDING_PAYMENT');
  assert.equal(f.payment.method, 'MOMO'); assert.equal(f.payment.providerId, 'MOMO'); assert.equal(f.payment.status, 'PENDING');
  assert.equal(f.attempt.status, 'PENDING'); assert.equal(f.attempt.providerRequestReference, f.attempt.attemptId);
  assert.equal(f.body.handoffStatus, 'HANDOFF_CREATED'); assert.match(f.body.handoffUrl ?? '', /^https:\/\/test-payment\.momo\.vn\//);
  assert.equal(createCalls, 1); assert.equal(lastCreateBody?.requestType, 'captureWallet');
  assert.equal(lastCreateBody?.requestId, f.attempt.attemptId); assert.equal(lastCreateBody?.orderId, f.attempt.attemptId);
  assert.equal(String(lastCreateBody?.amount), String(f.payment.amountDueVnd));
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'HELD' }), 1);
  const returnBeforeIpn = await h.checkoutApiRequest(`/api/payments/momo/return-status?ref=${encodeURIComponent(f.attempt.attemptId)}`, 'GET', undefined, customer);
  assert.equal(returnBeforeIpn.status, 200);
  assert.equal((await Order.findById(f.body.order.id))?.status, 'PENDING_PAYMENT', 'browser Return/status lookup must not settle payment');

  const callback = signedIpn({ orderId: f.attempt.attemptId, requestId: f.attempt.attemptId, orderCode: f.body.order.orderCode,
    amount: Number(f.payment.amountDueVnd), responseTime: Date.now(), transId: `TX-${f.attempt.attemptId}` });
  const postedAt = Date.now();
  const posted = await h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', callback);
  assert.ok(Date.now() - postedAt < 15_000, 'valid JSON IPN must receive its acknowledgement within 15 seconds');
  assert.equal(posted.status, 204); assert.equal(await posted.text(), '');
  const settledOrder = await Order.findById(f.body.order.id);
  const settledEvent = await PaymentEvent.findOne({ paymentId: f.payment._id, provider: 'MOMO' }).lean();
  assert.equal(settledOrder?.status, 'CONFIRMED', JSON.stringify({ receivedAt: settledEvent?.receivedAt, dueAt: f.payment.paymentDueAt,
    verifiedAt: settledEvent?.verifiedAt, verificationEndsAt: f.payment.verificationEndsAt, provenance: settledEvent?.paidTimeProvenance,
    reason: settledEvent?.reasonCode, claimState: settledEvent?.claimState }));
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PAID');
  assert.equal((await PaymentAttempt.findById(f.attempt._id))?.status, 'SUCCEEDED_VERIFIED');
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'ALLOCATED' }), 1);
  const committedReceipts = await PaymentEvent.find({ paymentId: f.payment._id, provider: 'MOMO', eventKind: 'VERIFIED_RECEIPT' }).lean();
  assert.equal(committedReceipts.length, 1);
  assert.equal(committedReceipts[0]?.paidTimeProvenance, 'SERVER_IPN_RECEIVED');
  assert.ok(committedReceipts[0]?.receivedAt && committedReceipts[0].receivedAt.getTime() >= postedAt);
  const duplicates = await Promise.all([h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', callback), h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', callback)]);
   assert.ok(duplicates.every((response) => response.status === 204));
  assert.equal(await PaymentEvent.countDocuments({ paymentId: f.payment._id, provider: 'MOMO', eventKind: 'VERIFIED_RECEIPT' }), 1);

  const returnStatus = await h.checkoutApiRequest(`/api/payments/momo/return-status?ref=${encodeURIComponent(f.attempt.attemptId)}`, 'GET', undefined, customer);
  assert.equal(returnStatus.status, 200); assert.equal((await returnStatus.json() as { orderId: string }).orderId, f.body.order.id);
  assert.equal((await Order.findById(f.body.order.id))?.status, 'CONFIRMED', 'Return lookup itself must not settle or mutate the order.');
  assert.equal(queryCalls, 0);
});

test('invalid MoMo signature/partner/amount are rejected; non-success IPN stays unresolved', async () => {
  transportMode = 'HANDOFF';
  const f = await checkoutFixture('TEST-MOMO-IPN-INVALID'); assert.ok(f.payment && f.attempt);
  const base = { orderId: f.attempt.attemptId, requestId: f.attempt.attemptId, orderCode: f.body.order.orderCode,
    amount: Number(f.payment.amountDueVnd), responseTime: Date.now(), transId: `BAD-${f.attempt.attemptId}` };
  const badSignature = { ...signedIpn(base), signature: '0'.repeat(64) };
  assert.equal((await h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', badSignature)).status, 400);
  assert.equal((await h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', signedIpn({ ...base, partnerCode: 'WRONG' }))).status, 400);
  assert.equal((await h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', signedIpn({ ...base, amount: base.amount + 1 }))).status, 400);
  assert.equal((await h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', signedIpn({ ...base, extraData: 'WRONG_ATTEMPT' }))).status, 400);
  assert.equal(await PaymentEvent.countDocuments({ paymentId: f.payment._id }), 0);
  const failure = await h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', signedIpn({ ...base, resultCode: 1001 }));
   assert.equal(failure.status, 204);
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PENDING');
  assert.equal((await PaymentAttempt.findById(f.attempt._id))?.status, 'UNKNOWN');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'PENDING_PAYMENT');
});

test('MoMo settlement uses server IPN ingress time, ignores provider responseTime, and enforces exact cutoff boundaries', async () => {
  transportMode = 'HANDOFF';
  const due = await checkoutFixture('TEST-MOMO-CUTOFF-DUE'); assert.ok(due.payment && due.attempt);
  const atDue = due.payment.paymentDueAt!;
  const duePayload = signedIpn({ orderId: due.attempt.attemptId, requestId: due.attempt.attemptId, orderCode: due.body.order.orderCode,
    amount: Number(due.payment.amountDueVnd), responseTime: atDue.getTime() - 60_000, transId: `DUE-${due.attempt.attemptId}` });
  const { ingestMomoIpn } = await import('../../src/payments/providers/momo-ipn-service.js');
  const dueResult = await ingestMomoIpn(duePayload, atDue, new Date(atDue.getTime() + 1));
  assert.equal(dueResult.status, 'ACK');
  assert.equal((await Payment.findById(due.payment._id))?.status, 'PENDING');
  assert.equal((await Order.findById(due.body.order.id))?.status, 'PENDING_PAYMENT');
  assert.equal(await InventoryReservation.countDocuments({ orderId: due.body.order.id, status: 'HELD' }), 1);
  const lateEvent = await PaymentEvent.findOne({ paymentId: due.payment._id, providerTransactionId: `DUE-${due.attempt.attemptId}` }).lean();
  assert.equal(lateEvent?.receivedAt?.getTime(), atDue.getTime());
  assert.equal(lateEvent?.paidTimeProvenance, 'SERVER_IPN_RECEIVED');
  assert.equal(lateEvent?.rawProviderPaidAt, String(atDue.getTime() - 60_000));

  const beforeDue = await checkoutFixture('TEST-MOMO-CUTOFF-INGRESS-BEFORE'); assert.ok(beforeDue.payment && beforeDue.attempt);
  const paymentBefore = await Payment.findById(beforeDue.payment._id).exec(); assert.ok(paymentBefore);
  const receiptIngress = new Date(paymentBefore.paymentDueAt!.getTime() - 1);
  const futureProviderTime = paymentBefore.paymentDueAt!.getTime() + 60_000;
  const timelyIpn = signedIpn({ orderId: beforeDue.attempt.attemptId, requestId: beforeDue.attempt.attemptId,
    orderCode: beforeDue.body.order.orderCode, amount: Number(paymentBefore.amountDueVnd), responseTime: futureProviderTime,
    transId: `INGRESS-${beforeDue.attempt.attemptId}` });
  const timelyResult = await ingestMomoIpn(timelyIpn, receiptIngress, new Date(receiptIngress.getTime() + 1));
  assert.equal(timelyResult.status, 'ACK');
  assert.equal((await Order.findById(beforeDue.body.order.id))?.status, 'CONFIRMED', 'server ingress before cutoff qualifies even when provider responseTime is later');
  assert.equal((await Payment.findById(paymentBefore._id))?.status, 'PAID');
  const timelyEvent = await PaymentEvent.findOne({ paymentId: paymentBefore._id, providerTransactionId: `INGRESS-${beforeDue.attempt.attemptId}` }).lean();
  assert.equal(timelyEvent?.receivedAt?.getTime(), receiptIngress.getTime());
  assert.equal(timelyEvent?.paidTimeProvenance, 'SERVER_IPN_RECEIVED');
  assert.equal(timelyEvent?.rawProviderPaidAt, String(futureProviderTime));

  const end = await checkoutFixture('TEST-MOMO-CUTOFF-VERIFY'); assert.ok(end.payment && end.attempt);
  const payment = await Payment.findById(end.payment._id).exec(); assert.ok(payment);
  const verificationEnd = payment.verificationEndsAt!;
  const timely = signedIpn({ orderId: end.attempt.attemptId, requestId: end.attempt.attemptId, orderCode: end.body.order.orderCode,
    amount: Number(payment.amountDueVnd), responseTime: payment.paymentDueAt!.getTime() + 60_000, transId: `END-${end.attempt.attemptId}` });
  const endResult = await ingestMomoIpn(timely, new Date(payment.paymentDueAt!.getTime() - 1), verificationEnd);
  assert.equal(endResult.status, 'ACK');
  assert.equal((await Payment.findById(payment._id))?.status, 'PENDING');
  assert.equal((await Order.findById(end.body.order.id))?.status, 'PENDING_PAYMENT');
  const atVerificationEnd = await PaymentEvent.findOne({ paymentId: payment._id, providerTransactionId: `END-${end.attempt.attemptId}` }).lean();
  assert.equal(atVerificationEnd?.receivedAt?.getTime(), payment.paymentDueAt!.getTime() - 1);
  assert.equal(atVerificationEnd?.claimState, 'RECONCILIATION');
});

test('MoMo IPN after CUSTOMER cancellation is recorded for reconciliation and does not reopen or re-reserve', async () => {
  transportMode = 'HANDOFF';
  const f = await checkoutFixture('TEST-MOMO-LATE-CANCEL'); assert.ok(f.payment && f.attempt);
  const cancelled = await h.checkoutApiRequest(`/api/orders/${f.body.order.id}/cancel`, 'POST', { expectedVersion: f.body.order.version }, customer);
  assert.equal(cancelled.status, 200);
  const before = await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'RELEASED' }); assert.equal(before, 1);
  const callback = signedIpn({ orderId: f.attempt.attemptId, requestId: f.attempt.attemptId, orderCode: f.body.order.orderCode,
    amount: Number(f.payment.amountDueVnd), responseTime: Date.now(), transId: `CANCEL-${f.attempt.attemptId}` });
  const result = await h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', callback);
   assert.equal(result.status, 204);
  assert.equal((await Order.findById(f.body.order.id))?.status, 'CANCELLED');
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PENDING', 'Order cancellation does not pretend that provider payment was reversed.');
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'RELEASED' }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'ALLOCATED' }), 0);
  assert.equal(await PaymentEvent.countDocuments({ paymentId: f.payment._id, provider: 'MOMO', eventKind: 'VERIFIED_RECEIPT', claimState: 'RECONCILIATION' }), 1);
});

test('MoMo timely IPN and CUSTOMER cancellation race commit one terminal outcome without duplicate stock effects', async () => {
  transportMode = 'HANDOFF';
  const f = await checkoutFixture('TEST-MOMO-CANCEL-RACE'); assert.ok(f.payment && f.attempt);
  const callback = signedIpn({ orderId: f.attempt.attemptId, requestId: f.attempt.attemptId, orderCode: f.body.order.orderCode,
    amount: Number(f.payment.amountDueVnd), responseTime: Date.now(), transId: `RACE-${f.attempt.attemptId}` });
  const [cancelResponse, ipnResponse] = await Promise.all([
    h.checkoutApiRequest(`/api/orders/${f.body.order.id}/cancel`, 'POST', { expectedVersion: f.body.order.version }, customer),
    h.checkoutApiRequest('/api/payments/momo/ipn', 'POST', callback),
  ]);
   assert.equal(ipnResponse.status, 204);
  assert.ok(cancelResponse.status === 200 || cancelResponse.status === 409);
  const order = await Order.findById(f.body.order.id).lean(); const payment = await Payment.findById(f.payment._id).lean(); assert.ok(order && payment);
  const reservations = await InventoryReservation.find({ orderId: f.body.order.id }).lean();
  assert.equal(reservations.length, 1);
  if (order.status === 'CONFIRMED') {
    assert.equal(cancelResponse.status, 409); assert.equal(payment.status, 'PAID');
    assert.equal(reservations[0]?.status, 'ALLOCATED');
  } else {
    assert.equal(order.status, 'CANCELLED'); assert.equal(cancelResponse.status, 200); assert.equal(payment.status, 'PENDING');
    assert.equal(reservations[0]?.status, 'RELEASED');
    assert.equal(await PaymentEvent.countDocuments({ paymentId: f.payment._id, provider: 'MOMO', claimState: 'RECONCILIATION' }), 1);
  }
  assert.equal(await PaymentEvent.countDocuments({ paymentId: f.payment._id, provider: 'MOMO', eventKind: 'VERIFIED_RECEIPT' }), 1);
});

test('lost MoMo create response retains one UNKNOWN attempt; replay does not submit another charge and status query uses same IDs', async () => {
  transportMode = 'TIMEOUT'; createCalls = 0; queryCalls = 0;
  const f = await checkoutFixture('TEST-MOMO-TIMEOUT-001'); assert.ok(f.payment && f.attempt);
  const originalCreatePayload = structuredClone(lastCreateBody);
  assert.equal(f.body.handoffStatus, 'UNKNOWN'); assert.equal(f.attempt.status, 'UNKNOWN'); assert.equal(createCalls, 1);
  assert.equal(f.attempt.providerRequestReference, f.attempt.attemptId);
  const replay = await h.checkoutApiRequest('/api/orders', 'POST', f.placementPayload, customer);
  assert.equal(replay.status, 200); assert.equal(createCalls, 1); assert.deepEqual(lastCreateBody, originalCreatePayload);
  await PaymentAttempt.updateOne({ _id: f.attempt._id }, { $set: { nextStatusCheckAt: new Date(Date.now() - 1) } });
  transportMode = 'HANDOFF';
  const recovered = await recoverMomoAttempt(f.attempt.attemptId, new Date(), fakeTransport);
  assert.equal(recovered, 'OBSERVED_PROVIDER_SUCCESS'); assert.equal(queryCalls, 1); assert.equal(createCalls, 1);
  assert.equal(lastQueryBody?.orderId, f.attempt.attemptId); assert.notEqual(lastQueryBody?.requestId, f.attempt.attemptId);
  const directResubmit = await new MomoSandboxPaymentProvider(fakeTransport).submit({ orderId: String(f.body.order.id), paymentId: String(f.payment._id),
    attemptId: f.attempt.attemptId, method: 'MOMO', amountVnd: String(f.payment.amountDueVnd), paymentDueAt: f.payment.paymentDueAt! });
  assert.equal(directResubmit.status, 'UNKNOWN'); assert.equal(createCalls, 1, 'an already-unknown attempt must not submit a new create request');
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PENDING', 'query observation must not become PAID without IPN paid-time evidence');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'PENDING_PAYMENT');
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'HELD' }), 1);
});

test('HTTP 422/resultCode 7000 keeps the same attempt unresolved and recovery queries it without another create', async () => {
  transportMode = 'HTTP_422_7000'; createCalls = 0; queryCalls = 0;
  const f = await checkoutFixture('TEST-MOMO-422-7000'); assert.ok(f.payment && f.attempt);
  const originalCreatePayload = structuredClone(lastCreateBody);
  assert.equal(f.body.handoffStatus, 'UNKNOWN'); assert.equal(f.attempt.status, 'UNKNOWN'); assert.equal(createCalls, 1);
  assert.equal(f.attempt.providerRequestReference, f.attempt.attemptId);
  assert.equal(lastCreateBody?.requestId, f.attempt.providerRequestReference);
  assert.equal(lastCreateBody?.orderId, f.attempt.providerRequestReference);

  const replay = await h.checkoutApiRequest('/api/orders', 'POST', f.placementPayload, customer);
  assert.equal(replay.status, 200); assert.equal(createCalls, 1); assert.deepEqual(lastCreateBody, originalCreatePayload);
  await PaymentAttempt.updateOne({ _id: f.attempt._id }, { $set: { nextStatusCheckAt: new Date(Date.now() - 1) } });
  transportMode = 'HANDOFF';
  const recovered = await recoverMomoAttempt(f.attempt.attemptId, new Date(), fakeTransport);
  assert.equal(recovered, 'OBSERVED_PROVIDER_SUCCESS');
  assert.equal(queryCalls, 1); assert.equal(createCalls, 1);
  assert.equal(lastQueryBody?.orderId, f.attempt.attemptId); assert.notEqual(lastQueryBody?.requestId, f.attempt.attemptId);
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PENDING');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'PENDING_PAYMENT');
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'HELD' }), 1);
});
