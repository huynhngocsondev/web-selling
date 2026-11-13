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
const { seedTestOnlyOrder, seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const PaymentEvent = (await import('../../src/models/PaymentEvent.js')).default;
const { Types: MongooseTypes } = await import('mongoose');
let customer: import('../helpers/checkout-api.js').CheckoutTestSession;
let admin: import('../helpers/checkout-api.js').CheckoutTestSession;
let customerId = ''; let adminId = '';
let shipping: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;

before(async () => {
  await h.startCheckoutApiTest();
  const [buyer, administrator] = await Promise.all([h.createCheckoutUser('CUSTOMER'), h.createCheckoutUser('ADMIN')]);
  customerId = String(buyer._id); adminId = String(administrator._id);
  [customer, admin] = await Promise.all([h.loginCheckoutUser(buyer.email), h.loginCheckoutUser(administrator.email)]);
  shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
});
after(h.stopCheckoutApiTest);

test('new checkout advertises COD and MoMo only; VNPAY placement is rejected without writes', async () => {
  const capabilityResponse = await h.checkoutApiRequest('/api/checkout/payment-capabilities', 'GET', undefined, customer);
  assert.equal(capabilityResponse.status, 200);
  const capabilities = await capabilityResponse.json() as { methods: Array<{ method: string; available: boolean }> };
  assert.deepEqual(capabilities.methods.map((method) => method.method), ['COD', 'MOMO']);
  assert.equal(capabilities.methods.find((method) => method.method === 'COD')?.available, true);
  assert.equal(capabilities.methods.find((method) => method.method === 'MOMO')?.available, true);

  const variant = await h.createCheckoutVariant();
  const assigned = await h.checkoutApiRequest(`/api/admin/catalog/variants/${variant.variantId}`, 'PATCH', { shippingGroupId: shipping.shippingGroupId }, admin);
  assert.equal(assigned.status, 200);
  const cart = await h.addCheckoutCartLine(customerId, variant.variantId);
  const address = { expectedCartId: cart.cartId, expectedCartVersion: cart.version, recipientName: 'TEST_ONLY recipient', phone: '0000000000',
    streetAddress: 'TEST_ONLY street', localityId: shipping.localityId, wardCode: '00004' };
  const quoteResponse = await h.checkoutApiRequest('/api/checkout/quote', 'POST', address, customer); assert.equal(quoteResponse.status, 200);
  const quote = await quoteResponse.json() as { quoteFingerprint: string };
  const before = { orders: await (await import('../../src/models/Order.js')).default.countDocuments(), payments: await Payment.countDocuments(), attempts: await PaymentAttempt.countDocuments() };
  const rejected = await h.checkoutApiRequest('/api/orders', 'POST', { ...address, quoteFingerprint: quote.quoteFingerprint, method: 'VNPAY', idempotencyKey: 'TEST_ONLY_VNPAY_RETIRED' }, customer);
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json() as { error: { code: string } }).error.code, 'CHECKOUT_INVALID_INPUT');
  assert.deepEqual({ orders: await (await import('../../src/models/Order.js')).default.countDocuments(), payments: await Payment.countDocuments(), attempts: await PaymentAttempt.countDocuments() }, before);
});

test('persisted VNPAY payment/attempt/event remain available in ADMIN lookup without exposing a new checkout', async () => {
  const id = new MongooseTypes.ObjectId().toHexString(); const now = new Date();
  const order = await seedTestOnlyOrder({ customerId, orderCode: `OLDVNPAY-${id}`, idempotencyKey: `OLDVNPAY-${id}`,
    status: 'CANCELLED', reservationStatus: 'RELEASED', deadlinePolicyVersion: '008_V1', paymentDueAt: new Date(+now + 900_000), verificationEndsAt: new Date(+now + 1200_000), now,
    items: [{ variantId: new MongooseTypes.ObjectId().toHexString(), sku: id, productName: 'legacy VNPAY fixture', unitPriceVnd: 100n, quantity: 1n }],
    shippingAddress: { recipientName: 'TEST_ONLY', phone: '0000000000', streetAddress: 'TEST_ONLY', localityId: shipping.localityId, catalogVersionId: shipping.catalogVersionId },
    subtotalVnd: 100n, baseFeeVnd: 0n, groupSurchargeVnd: 0n });
  const payment = await Payment.create({ orderId: order.orderId, customerId, method: 'VNPAY', providerId: 'VNPAY', deadlinePolicyVersion: '008_V1', status: 'PAID',
    amountDueVnd: 100n, verifiedReceivedAmountVnd: 100n, paymentDueAt: new Date(+now + 900_000), verificationEndsAt: new Date(+now + 1200_000) });
  const attempt = await PaymentAttempt.create({ orderId: order.orderId, paymentId: payment._id, attemptId: `OLD-${id}`, method: 'VNPAY', providerId: 'VNPAY',
    vnpTxnRef: id, idempotencyKey: `OLD-KEY-${id}`, requestFingerprint: 'a'.repeat(64), status: 'SUCCEEDED_VERIFIED',
    createdAt: now, expiresAt: new Date(+now + 900_000), providerTransactionId: `OLDTX-${id}` });
  await PaymentEvent.create({ eventKind: 'VERIFIED_RECEIPT', provider: 'VNPAY', providerAccountScope: 'TEST_ONLY_LEGACY', providerEventId: `OLD-EVENT-${id}`,
    providerTransactionId: `OLDTX-${id}`, paymentId: payment._id, orderId: order.orderId, paymentAttemptId: attempt._id,
    amountVnd: 100n, currency: 'VND', source: 'TEST_ONLY_LEGACY', processingStatus: 'PROCESSED', claimState: 'RECONCILIATION' });
  const response = await h.checkoutApiRequest(`/api/admin/payments/${payment.id}`, 'GET', undefined, admin);
  assert.equal(response.status, 200);
  const body = await response.json() as { payment: { method: string; attempts: Array<{ attemptId: string }>; receipts: Array<{ provider: string }> } };
  assert.equal(body.payment.method, 'VNPAY'); assert.equal(body.payment.attempts[0]?.attemptId, attempt.attemptId);
  assert.equal(body.payment.receipts[0]?.provider, 'VNPAY');
});
