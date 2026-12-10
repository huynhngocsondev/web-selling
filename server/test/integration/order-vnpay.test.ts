import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.VNPAY_SANDBOX_ENABLED = 'true';
process.env.VNPAY_TMN_CODE = 'TEST1234';
process.env.VNPAY_HASH_SECRET = 'TEST_ONLY_VNPAY_SECRET';
process.env.VNPAY_RETURN_URL = 'https://merchant.example.test/payments/vnpay/return';
process.env.VNPAY_IPN_URL = 'https://merchant.example.test/api/payments/vnpay/ipn';
process.env.VNPAY_SERVER_IP = '127.0.0.1';

const h = await import('../helpers/checkout-api.js');
const { seedTestOnlyOrder, seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const Order = (await import('../../src/models/Order.js')).default;
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const PaymentEvent = (await import('../../src/models/PaymentEvent.js')).default;
const InventoryReservation = (await import('../../src/models/InventoryReservation.js')).default;
const { signVnpayParams } = await import('../../src/payments/providers/vnpay-codec.js');
const { ingestVnpayIpn } = await import('../../src/payments/providers/vnpay-ipn-service.js');

let customerId = '';
let customer: import('../helpers/checkout-api.js').CheckoutTestSession;
let admin: import('../helpers/checkout-api.js').CheckoutTestSession;
let adminId = '';
let shipping: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;
let transactionCounter = 100_000_000;
const nextTransaction = () => String((transactionCounter += 1));

const HASH_SECRET = 'TEST_ONLY_VNPAY_SECRET';

function signedIpn(input: {
  txnRef: string;
  amountVnd: bigint;
  orderInfo: string;
  responseCode?: string;
  transactionStatus?: string;
  transactionNo?: string;
  payDate?: string;
  tmnCode?: string;
  bankCode?: string;
}) {
  const raw: Record<string, string> = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: input.tmnCode ?? 'TEST1234',
    vnp_TxnRef: input.txnRef,
    vnp_Amount: (input.amountVnd * 100n).toString(),
    vnp_OrderInfo: input.orderInfo,
    vnp_ResponseCode: input.responseCode ?? '00',
    vnp_TransactionStatus: input.transactionStatus ?? '00',
    vnp_TransactionNo: input.transactionNo ?? nextTransaction(),
    vnp_BankCode: input.bankCode ?? 'NCB',
    vnp_PayDate: input.payDate ?? '20260101120000',
    vnp_Locale: 'vn',
    vnp_CurrCode: 'VND',
  };
  return { ...raw, vnp_SecureHash: signVnpayParams(raw, HASH_SECRET) };
}

function ipnPath(raw: Record<string, string>): string {
  return `/api/payments/vnpay/ipn?${new URLSearchParams(raw)}`;
}

before(async () => {
  await h.startCheckoutApiTest();
  const [buyer, administrator] = await Promise.all([
    h.createCheckoutUser('CUSTOMER'),
    h.createCheckoutUser('ADMIN'),
  ]);
  customerId = String(buyer._id);
  adminId = String(administrator._id);
  [customer, admin] = await Promise.all([
    h.loginCheckoutUser(buyer.email),
    h.loginCheckoutUser(administrator.email),
  ]);
  shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
});
after(h.stopCheckoutApiTest);

async function checkoutFixture(key: string) {
  const variant = await h.createCheckoutVariant();
  const assigned = await h.checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}`,
    'PATCH',
    { shippingGroupId: shipping.shippingGroupId },
    admin,
  );
  assert.equal(assigned.status, 200);
  const cart = await h.addCheckoutCartLine(customerId, variant.variantId);
  const address = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY VNPAY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY VNPAY street',
    localityId: shipping.localityId,
    wardCode: '00004',
  };
  const quoteResponse = await h.checkoutApiRequest('/api/checkout/quote', 'POST', address, customer);
  assert.equal(quoteResponse.status, 200);
  const quote = (await quoteResponse.json()) as { quoteFingerprint: string };
  const placementPayload = {
    ...address,
    quoteFingerprint: quote.quoteFingerprint,
    method: 'VNPAY',
    idempotencyKey: key,
  };
  const response = await h.checkoutApiRequest('/api/orders', 'POST', placementPayload, customer);
  assert.ok(response.status === 201 || response.status === 200, await response.clone().text());
  const body = (await response.json()) as {
    order: { id: string; orderCode: string; status: string; version: number };
    payment: { method: string; status: string };
    handoffStatus: string;
    handoffUrl?: string | null;
  };
  return {
    variant,
    cart,
    address,
    quoteFingerprint: quote.quoteFingerprint,
    placementPayload,
    responseStatus: response.status,
    body,
    payment: await Payment.findOne({ orderId: body.order.id }).exec(),
    attempt: await PaymentAttempt.findOne({ orderId: body.order.id }).exec(),
  };
}

test('new checkout advertises COD and VNPAY; placement creates one sandbox pay URL after holds commit; signed IPN settles once', async () => {
  const capabilityResponse = await h.checkoutApiRequest(
    '/api/checkout/payment-capabilities',
    'GET',
    undefined,
    customer,
  );
  assert.equal(capabilityResponse.status, 200);
  const capabilities = (await capabilityResponse.json()) as {
    methods: Array<{ method: string; available: boolean }>;
  };
  assert.deepEqual(
    capabilities.methods.map((method) => method.method),
    ['COD', 'VNPAY'],
  );
  assert.equal(capabilities.methods.find((method) => method.method === 'COD')?.available, true);
  assert.equal(capabilities.methods.find((method) => method.method === 'VNPAY')?.available, true);

  const f = await checkoutFixture('TEST-VNPAY-PLACE-001');
  assert.ok(f.payment && f.attempt);
  assert.equal(f.responseStatus, 201);
  assert.equal(f.body.order.status, 'PENDING_PAYMENT');
  assert.equal(f.payment.method, 'VNPAY');
  assert.equal(f.payment.providerId, 'VNPAY');
  assert.equal(f.payment.status, 'PENDING');
  assert.equal(f.attempt.status, 'PENDING');
  assert.equal(f.attempt.providerRequestReference, f.attempt.vnpTxnRef);
  assert.equal(f.body.handoffStatus, 'HANDOFF_CREATED');
  const payUrl = new URL(f.body.handoffUrl ?? '');
  assert.equal(payUrl.origin, 'https://sandbox.vnpaytest.vn');
  assert.equal(payUrl.pathname, '/paymentv2/vpcpay.html');
  assert.equal(payUrl.searchParams.get('vnp_TxnRef'), f.attempt.vnpTxnRef);
  assert.equal(payUrl.searchParams.get('vnp_Amount'), (f.payment.amountDueVnd * 100n).toString());
  assert.equal(
    payUrl.searchParams.get('vnp_ExpireDate'),
    f.attempt.providerRedirectUrl
      ? new URL(f.attempt.providerRedirectUrl).searchParams.get('vnp_ExpireDate')
      : null,
  );
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'HELD' }), 1);

  const returnBeforeIpn = await h.checkoutApiRequest(
    `/api/payments/vnpay/return-status?vnp_TxnRef=${encodeURIComponent(f.attempt.vnpTxnRef!)}`,
    'GET',
    undefined,
    customer,
  );
  assert.equal(returnBeforeIpn.status, 200);
  assert.equal(
    (await Order.findById(f.body.order.id))?.status,
    'PENDING_PAYMENT',
    'browser Return/status lookup must not settle payment',
  );

  const callback = signedIpn({
    txnRef: f.attempt.vnpTxnRef!,
    amountVnd: f.payment.amountDueVnd,
    orderInfo: f.body.order.orderCode,
    transactionNo: nextTransaction(),
  });
  const postedAt = Date.now();
  const posted = await h.checkoutApiRequest(ipnPath(callback), 'GET');
  assert.equal(posted.status, 200);
  assert.equal(((await posted.json()) as { RspCode: string }).RspCode, '00');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'CONFIRMED');
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PAID');
  assert.equal((await PaymentAttempt.findById(f.attempt._id))?.status, 'SUCCEEDED_VERIFIED');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'ALLOCATED' }),
    1,
  );
  const committedReceipts = await PaymentEvent.find({
    paymentId: f.payment._id,
    provider: 'VNPAY',
    eventKind: 'VERIFIED_RECEIPT',
  }).lean();
  assert.equal(committedReceipts.length, 1);
  assert.equal(committedReceipts[0]?.source, 'VNPAY_IPN');
  assert.equal(committedReceipts[0]?.paidTimeProvenance, 'SERVER_IPN_RECEIVED');
  assert.ok(committedReceipts[0]?.receivedAt && committedReceipts[0].receivedAt.getTime() >= postedAt);

  const duplicates = await Promise.all([
    h.checkoutApiRequest(ipnPath(callback), 'GET'),
    h.checkoutApiRequest(ipnPath(callback), 'GET'),
  ]);
  const duplicateBodies = await Promise.all(
    duplicates.map((response) => response.json() as Promise<{ RspCode: string }>),
  );
  assert.ok(duplicates.every((response) => response.status === 200));
  assert.ok(duplicateBodies.every((body) => body.RspCode === '02'));
  assert.equal(
    await PaymentEvent.countDocuments({
      paymentId: f.payment._id,
      provider: 'VNPAY',
      eventKind: 'VERIFIED_RECEIPT',
    }),
    1,
  );

  const returnStatus = await h.checkoutApiRequest(
    `/api/payments/vnpay/return-status?vnp_TxnRef=${encodeURIComponent(f.attempt.vnpTxnRef!)}`,
    'GET',
    undefined,
    customer,
  );
  assert.equal(returnStatus.status, 200);
  assert.equal(((await returnStatus.json()) as { orderId: string }).orderId, f.body.order.id);
  assert.equal(
    (await Order.findById(f.body.order.id))?.status,
    'CONFIRMED',
    'Return lookup itself must not settle or mutate the order.',
  );
});

test('replaying the same VNPAY placement returns the original attempt and pay URL without a second charge', async () => {
  const f = await checkoutFixture('TEST-VNPAY-REPLAY-001');
  assert.ok(f.payment && f.attempt);
  const firstReference = f.attempt.vnpTxnRef;
  const replay = await h.checkoutApiRequest('/api/orders', 'POST', f.placementPayload, customer);
  assert.equal(replay.status, 200);
  const body = (await replay.json()) as { order: { id: string }; handoffUrl?: string | null };
  assert.equal(body.order.id, f.body.order.id);
  assert.equal(await PaymentAttempt.countDocuments({ orderId: f.body.order.id }), 1);
  assert.equal((await PaymentAttempt.findById(f.attempt._id))?.vnpTxnRef, firstReference);
  const payUrl = new URL(body.handoffUrl ?? '');
  assert.equal(payUrl.searchParams.get('vnp_TxnRef'), firstReference);
});

test('invalid VNPAY signature, merchant and amount are rejected; a provider failure IPN stays unresolved', async () => {
  const f = await checkoutFixture('TEST-VNPAY-IPN-INVALID');
  assert.ok(f.payment && f.attempt);
  const base = {
    txnRef: f.attempt.vnpTxnRef!,
    amountVnd: f.payment.amountDueVnd,
    orderInfo: f.body.order.orderCode,
  };
  const good = signedIpn({ ...base, transactionNo: nextTransaction() });
  assert.equal(
    (await h.checkoutApiRequest(ipnPath({ ...good, vnp_SecureHash: '0'.repeat(128) }), 'GET')).status,
    200,
  );
  const badSignature = await h.checkoutApiRequest(
    ipnPath({ ...good, vnp_SecureHash: '0'.repeat(128) }),
    'GET',
  );
  assert.equal(((await badSignature.json()) as { RspCode: string }).RspCode, '97');
  const wrongMerchant = await h.checkoutApiRequest(
    ipnPath(signedIpn({ ...base, tmnCode: 'WRONG123', transactionNo: nextTransaction() })),
    'GET',
  );
  assert.equal(((await wrongMerchant.json()) as { RspCode: string }).RspCode, '01');
  assert.equal(await PaymentEvent.countDocuments({ paymentId: f.payment._id }), 0);

  const wrongAmount = await h.checkoutApiRequest(
    ipnPath(signedIpn({ ...base, amountVnd: f.payment.amountDueVnd + 1n, transactionNo: nextTransaction() })),
    'GET',
  );
  assert.equal(((await wrongAmount.json()) as { RspCode: string }).RspCode, '04');
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PENDING');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'PENDING_PAYMENT');
  const mismatchEvent = await PaymentEvent.findOne({ paymentId: f.payment._id }).lean();
  assert.equal(mismatchEvent?.claimState, 'RECONCILIATION');
  assert.equal(mismatchEvent?.reasonCode, 'VNPAY_AMOUNT_MISMATCH');

  const failed = await checkoutFixture('TEST-VNPAY-IPN-FAILED');
  assert.ok(failed.payment && failed.attempt);
  const failure = await h.checkoutApiRequest(
    ipnPath(
      signedIpn({
        txnRef: failed.attempt.vnpTxnRef!,
        amountVnd: failed.payment.amountDueVnd,
        orderInfo: failed.body.order.orderCode,
        responseCode: '13',
        transactionStatus: '02',
        transactionNo: nextTransaction(),
      }),
    ),
    'GET',
  );
  assert.equal(((await failure.json()) as { RspCode: string }).RspCode, '00');
  assert.equal((await Payment.findById(failed.payment._id))?.status, 'FAILED');
  assert.equal((await PaymentAttempt.findById(failed.attempt._id))?.status, 'FAILED_CONFIRMED');
  assert.equal((await Order.findById(failed.body.order.id))?.status, 'PENDING_PAYMENT');
});

test('VNPAY customer cancellation releases held stock once; Return and a later receipt never reopen the order', async () => {
  const f = await checkoutFixture('TEST-VNPAY-PROVIDER-CANCEL');
  assert.ok(f.payment && f.attempt);
  const base = {
    txnRef: f.attempt.vnpTxnRef!,
    amountVnd: f.payment.amountDueVnd,
    orderInfo: f.body.order.orderCode,
  };
  const cancelled = signedIpn({ ...base, responseCode: '24', transactionStatus: '02', transactionNo: '0' });
  const returnLookup = await h.checkoutApiRequest(
    `/api/payments/vnpay/return-status?vnp_TxnRef=${base.txnRef}&vnp_ResponseCode=24`,
    'GET',
    undefined,
    customer,
  );
  assert.equal(returnLookup.status, 200);
  assert.equal((await Order.findById(f.body.order.id))?.status, 'PENDING_PAYMENT');
  const wrongAmount = signedIpn({
    ...base,
    amountVnd: base.amountVnd + 1n,
    responseCode: '24',
    transactionStatus: '02',
    transactionNo: '0',
  });
  assert.equal((await ingestVnpayIpn(wrongAmount)).RspCode, '04');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'PENDING_PAYMENT');

  const [first, duplicate] = await Promise.all([ingestVnpayIpn(cancelled), ingestVnpayIpn(cancelled)]);
  assert.deepEqual([first.RspCode, duplicate.RspCode].sort(), ['00', '02']);
  const cancelledOrder = await Order.findById(f.body.order.id).exec();
  assert.equal(cancelledOrder?.status, 'CANCELLED');
  assert.equal(cancelledOrder?.cancelReason, 'VNPAY_CUSTOMER_CANCELLED');
  assert.equal(cancelledOrder!.version, f.body.order.version + 1);
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'RELEASED' }),
    1,
  );
  assert.equal((await PaymentAttempt.findById(f.attempt._id))?.status, 'FAILED_CONFIRMED');

  assert.equal(
    (await ingestVnpayIpn(signedIpn({ ...base, transactionNo: nextTransaction() }))).RspCode,
    '00',
  );
  assert.equal((await Order.findById(f.body.order.id))?.status, 'CANCELLED');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'ALLOCATED' }),
    0,
  );
  assert.equal(
    await PaymentEvent.countDocuments({
      paymentId: f.payment._id,
      eventKind: 'VERIFIED_RECEIPT',
      claimState: 'RECONCILIATION',
    }),
    1,
  );
});

test('VNPAY cancellation for a previous attempt or after settlement cannot cancel the current order', async () => {
  const f = await checkoutFixture('TEST-VNPAY-STALE-CANCEL');
  assert.ok(f.payment && f.attempt);
  const base = {
    txnRef: f.attempt.vnpTxnRef!,
    amountVnd: f.payment.amountDueVnd,
    orderInfo: f.body.order.orderCode,
  };
  assert.equal(
    (await ingestVnpayIpn(signedIpn({ ...base, responseCode: '13', transactionStatus: '02' }))).RspCode,
    '00',
  );
  const retried = await h.checkoutApiRequest(
    `/api/orders/${f.body.order.id}/payment-attempts`,
    'POST',
    { idempotencyKey: 'TEST-VNPAY-RETRY-NEW' },
    customer,
  );
  assert.equal(retried.status, 200);
  const body = (await retried.json()) as { attempt: { id: string } };
  const latest = await PaymentAttempt.findOne({ attemptId: body.attempt.id }).exec();
  assert.ok(latest?.vnpTxnRef);
  const cancelled = { ...base, responseCode: '24', transactionStatus: '02', transactionNo: '0' };
  assert.equal((await ingestVnpayIpn(signedIpn(cancelled))).RspCode, '00');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'PENDING_PAYMENT');
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PENDING');
  assert.equal(await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'HELD' }), 1);

  assert.equal((await ingestVnpayIpn(signedIpn({ ...base, txnRef: latest.vnpTxnRef }))).RspCode, '00');
  assert.equal((await ingestVnpayIpn(signedIpn({ ...cancelled, txnRef: latest.vnpTxnRef }))).RspCode, '00');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'CONFIRMED');
  assert.equal((await Payment.findById(f.payment._id))?.status, 'PAID');
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'ALLOCATED' }),
    1,
  );
});

test('VNPAY settlement uses server IPN ingress time, ignores vnp_PayDate, and enforces exact cutoff boundaries', async () => {
  const due = await checkoutFixture('TEST-VNPAY-CUTOFF-DUE');
  assert.ok(due.payment && due.attempt);
  const atDue = due.payment.paymentDueAt!;
  const duePayload = signedIpn({
    txnRef: due.attempt.vnpTxnRef!,
    amountVnd: due.payment.amountDueVnd,
    orderInfo: due.body.order.orderCode,
    payDate: '20260101115500',
    transactionNo: nextTransaction(),
  });
  const dueResult = await ingestVnpayIpn(duePayload, atDue, new Date(atDue.getTime() + 1));
  assert.equal(dueResult.RspCode, '00');
  assert.equal((await Payment.findById(due.payment._id))?.status, 'PENDING');
  assert.equal((await Order.findById(due.body.order.id))?.status, 'PENDING_PAYMENT');
  assert.equal(await InventoryReservation.countDocuments({ orderId: due.body.order.id, status: 'HELD' }), 1);
  const lateEvent = await PaymentEvent.findOne({ paymentId: due.payment._id }).lean();
  assert.equal(lateEvent?.receivedAt?.getTime(), atDue.getTime());
  assert.equal(lateEvent?.paidTimeProvenance, 'SERVER_IPN_RECEIVED');
  assert.equal(lateEvent?.rawProviderPaidAt, '20260101115500');
  assert.equal(lateEvent?.claimState, 'RECONCILIATION');
  assert.equal(lateEvent?.reasonCode, 'VNPAY_RECEIVED_AT_OR_AFTER_PAYMENT_DUE');

  const beforeDue = await checkoutFixture('TEST-VNPAY-CUTOFF-INGRESS-BEFORE');
  assert.ok(beforeDue.payment && beforeDue.attempt);
  const paymentBefore = await Payment.findById(beforeDue.payment._id).exec();
  assert.ok(paymentBefore);
  const receiptIngress = new Date(paymentBefore.paymentDueAt!.getTime() - 1);
  const timelyIpn = signedIpn({
    txnRef: beforeDue.attempt.vnpTxnRef!,
    amountVnd: paymentBefore.amountDueVnd,
    orderInfo: beforeDue.body.order.orderCode,
    payDate: '20261231235959',
    transactionNo: nextTransaction(),
  });
  const timelyResult = await ingestVnpayIpn(
    timelyIpn,
    receiptIngress,
    new Date(receiptIngress.getTime() + 1),
  );
  assert.equal(timelyResult.RspCode, '00');
  assert.equal(
    (await Order.findById(beforeDue.body.order.id))?.status,
    'CONFIRMED',
    'server ingress before cutoff qualifies even when vnp_PayDate is later',
  );
  assert.equal((await Payment.findById(paymentBefore._id))?.status, 'PAID');
  const timelyEvent = await PaymentEvent.findOne({
    paymentId: paymentBefore._id,
    eventKind: 'VERIFIED_RECEIPT',
  }).lean();
  assert.equal(timelyEvent?.receivedAt?.getTime(), receiptIngress.getTime());
  assert.equal(timelyEvent?.paidTimeProvenance, 'SERVER_IPN_RECEIVED');
  assert.equal(timelyEvent?.rawProviderPaidAt, '20261231235959');

  const end = await checkoutFixture('TEST-VNPAY-CUTOFF-VERIFY');
  assert.ok(end.payment && end.attempt);
  const payment = await Payment.findById(end.payment._id).exec();
  assert.ok(payment);
  const verificationEnd = payment.verificationEndsAt!;
  const timely = signedIpn({
    txnRef: end.attempt.vnpTxnRef!,
    amountVnd: payment.amountDueVnd,
    orderInfo: end.body.order.orderCode,
    transactionNo: nextTransaction(),
  });
  const endResult = await ingestVnpayIpn(
    timely,
    new Date(payment.paymentDueAt!.getTime() - 1),
    verificationEnd,
  );
  assert.equal(endResult.RspCode, '00');
  assert.equal((await Payment.findById(payment._id))?.status, 'PENDING');
  assert.equal((await Order.findById(end.body.order.id))?.status, 'PENDING_PAYMENT');
  const atVerificationEnd = await PaymentEvent.findOne({ paymentId: payment._id }).lean();
  assert.equal(atVerificationEnd?.receivedAt?.getTime(), payment.paymentDueAt!.getTime() - 1);
  assert.equal(atVerificationEnd?.claimState, 'RECONCILIATION');
  assert.equal(atVerificationEnd?.reasonCode, 'VNPAY_VERIFIED_AT_OR_AFTER_VERIFICATION_END');
});

test('VNPAY IPN after CUSTOMER cancellation is recorded for reconciliation and does not reopen or re-reserve', async () => {
  const f = await checkoutFixture('TEST-VNPAY-LATE-CANCEL');
  assert.ok(f.payment && f.attempt);
  const cancelled = await h.checkoutApiRequest(
    `/api/orders/${f.body.order.id}/cancel`,
    'POST',
    { expectedVersion: f.body.order.version },
    customer,
  );
  assert.equal(cancelled.status, 200);
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'RELEASED' }),
    1,
  );
  const callback = signedIpn({
    txnRef: f.attempt.vnpTxnRef!,
    amountVnd: f.payment.amountDueVnd,
    orderInfo: f.body.order.orderCode,
    transactionNo: nextTransaction(),
  });
  const result = await h.checkoutApiRequest(ipnPath(callback), 'GET');
  assert.equal(result.status, 200);
  assert.equal(((await result.json()) as { RspCode: string }).RspCode, '00');
  assert.equal((await Order.findById(f.body.order.id))?.status, 'CANCELLED');
  assert.equal(
    (await Payment.findById(f.payment._id))?.status,
    'PENDING',
    'Order cancellation does not pretend that provider payment was reversed.',
  );
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'RELEASED' }),
    1,
  );
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: f.body.order.id, status: 'ALLOCATED' }),
    0,
  );
  assert.equal(
    await PaymentEvent.countDocuments({
      paymentId: f.payment._id,
      provider: 'VNPAY',
      eventKind: 'VERIFIED_RECEIPT',
      claimState: 'RECONCILIATION',
    }),
    1,
  );
});

test('VNPAY timely IPN and CUSTOMER cancellation race commit one terminal outcome without duplicate stock effects', async () => {
  const f = await checkoutFixture('TEST-VNPAY-CANCEL-RACE');
  assert.ok(f.payment && f.attempt);
  const callback = signedIpn({
    txnRef: f.attempt.vnpTxnRef!,
    amountVnd: f.payment.amountDueVnd,
    orderInfo: f.body.order.orderCode,
    transactionNo: nextTransaction(),
  });
  const [cancelResponse, ipnResponse] = await Promise.all([
    h.checkoutApiRequest(
      `/api/orders/${f.body.order.id}/cancel`,
      'POST',
      { expectedVersion: f.body.order.version },
      customer,
    ),
    h.checkoutApiRequest(ipnPath(callback), 'GET'),
  ]);
  assert.equal(ipnResponse.status, 200);
  assert.ok(cancelResponse.status === 200 || cancelResponse.status === 409);
  const order = await Order.findById(f.body.order.id).lean();
  const payment = await Payment.findById(f.payment._id).lean();
  assert.ok(order && payment);
  const reservations = await InventoryReservation.find({ orderId: f.body.order.id }).lean();
  assert.equal(reservations.length, 1);
  if (order.status === 'CONFIRMED') {
    assert.equal(cancelResponse.status, 409);
    assert.equal(payment.status, 'PAID');
    assert.equal(reservations[0]?.status, 'ALLOCATED');
  } else {
    assert.equal(order.status, 'CANCELLED');
    assert.equal(cancelResponse.status, 200);
    assert.equal(payment.status, 'PENDING');
    assert.equal(reservations[0]?.status, 'RELEASED');
    assert.equal(
      await PaymentEvent.countDocuments({
        paymentId: f.payment._id,
        provider: 'VNPAY',
        claimState: 'RECONCILIATION',
      }),
      1,
    );
  }
  assert.equal(
    await PaymentEvent.countDocuments({
      paymentId: f.payment._id,
      provider: 'VNPAY',
      eventKind: 'VERIFIED_RECEIPT',
    }),
    1,
  );
});

test('persisted legacy VNPAY payment/attempt/event remain available in ADMIN lookup', async () => {
  const { Types: MongooseTypes } = await import('mongoose');
  const id = new MongooseTypes.ObjectId().toHexString();
  const now = new Date();
  const order = await seedTestOnlyOrder({
    customerId,
    orderCode: `OLDVNPAY-${id}`,
    idempotencyKey: `OLDVNPAY-${id}`,
    status: 'CANCELLED',
    reservationStatus: 'RELEASED',
    deadlinePolicyVersion: '008_V1',
    paymentDueAt: new Date(+now + 900_000),
    verificationEndsAt: new Date(+now + 1200_000),
    now,
    items: [
      {
        variantId: new MongooseTypes.ObjectId().toHexString(),
        sku: id,
        productName: 'legacy VNPAY fixture',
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
  });
  const payment = await Payment.create({
    orderId: order.orderId,
    customerId,
    method: 'VNPAY',
    providerId: 'VNPAY',
    deadlinePolicyVersion: '008_V1',
    status: 'PAID',
    amountDueVnd: 100n,
    verifiedReceivedAmountVnd: 100n,
    paymentDueAt: new Date(+now + 900_000),
    verificationEndsAt: new Date(+now + 1200_000),
  });
  const attempt = await PaymentAttempt.create({
    orderId: order.orderId,
    paymentId: payment._id,
    attemptId: `OLD-${id}`,
    method: 'VNPAY',
    providerId: 'VNPAY',
    vnpTxnRef: id,
    idempotencyKey: `OLD-KEY-${id}`,
    requestFingerprint: 'a'.repeat(64),
    status: 'SUCCEEDED_VERIFIED',
    createdAt: now,
    expiresAt: new Date(+now + 900_000),
    providerTransactionId: `OLDTX-${id}`,
  });
  await PaymentEvent.create({
    eventKind: 'VERIFIED_RECEIPT',
    provider: 'VNPAY',
    providerAccountScope: 'TEST_ONLY_LEGACY',
    providerEventId: `OLD-EVENT-${id}`,
    providerTransactionId: `OLDTX-${id}`,
    paymentId: payment._id,
    orderId: order.orderId,
    paymentAttemptId: attempt._id,
    amountVnd: 100n,
    currency: 'VND',
    source: 'TEST_ONLY_LEGACY',
    processingStatus: 'PROCESSED',
    claimState: 'RECONCILIATION',
  });
  const response = await h.checkoutApiRequest(`/api/admin/payments/${payment.id}`, 'GET', undefined, admin);
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    payment: {
      method: string;
      attempts: Array<{ attemptId: string }>;
      receipts: Array<{ provider: string }>;
    };
  };
  assert.equal(body.payment.method, 'VNPAY');
  assert.equal(body.payment.attempts[0]?.attemptId, attempt.attemptId);
  assert.equal(body.payment.receipts[0]?.provider, 'VNPAY');
});
