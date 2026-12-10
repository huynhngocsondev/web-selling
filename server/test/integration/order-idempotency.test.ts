import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Order from '../../src/models/Order.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import Cart from '../../src/models/Cart.js';
import mongoose from 'mongoose';
import {
  addCheckoutCartLine,
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';
import { createCheckoutQuote } from '../../src/checkout/quote-service.js';
import { createInternalOrder } from '../../src/orders/order-service.js';
import { cancelCustomerOrder, expirePendingOrder } from '../../src/orders/order-expiry-service.js';
import { getCustomerOrder } from '../../src/orders/order-query-service.js';
import type { CheckoutQuoteRequest } from '../../src/checkout/checkout-validation.js';
import { OrderError } from '../../src/orders/order-errors.js';

after(stopCheckoutApiTest);

let customerId = '';
let adminSession: CheckoutTestSession;
let customerCartId = '';
let customerCartVersion = 0;
let variantId = '';
let localityId = '';
let shippingGroupId = '';

before(async () => {
  await startCheckoutApiTest();
  const [customer, admin] = await Promise.all([createCheckoutUser('CUSTOMER'), createCheckoutUser('ADMIN')]);
  customerId = String(customer._id);
  adminSession = await loginCheckoutUser(admin.email);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
  localityId = shipping.localityId;
  shippingGroupId = shipping.shippingGroupId;
  const variant = await createCheckoutVariant();
  variantId = variant.variantId;
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variantId}`,
    'PATCH',
    {
      shippingGroupId: shipping.shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  const cart = await addCheckoutCartLine(customerId, variantId);
  customerCartId = cart.cartId;
  customerCartVersion = cart.version;
});

function quoteInput(): CheckoutQuoteRequest {
  return {
    expectedCartId: customerCartId,
    expectedCartVersion: customerCartVersion,
    recipientName: 'TEST_ONLY customer',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY address',
    localityId,
  };
}

test('same customer/key/fingerprint retry recovers a committed order after the first response is lost', async () => {
  const input = quoteInput();
  const quote = await createCheckoutQuote(customerId, input);
  // Treat the committed result as lost by discarding it, then retry the identical request.
  const first = await createInternalOrder(
    customerId,
    input,
    quote.quoteFingerprint,
    'same-test-order-key-001',
  );
  const retry = await createInternalOrder(
    customerId,
    input,
    quote.quoteFingerprint,
    'same-test-order-key-001',
  );
  assert.equal(first.id, retry.id);
  assert.equal(retry.idempotent, true);
  assert.equal(await Order.countDocuments({ customerId }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: first.id }), 1);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: first.id, kind: 'RESERVATION' }), 1);
});

test('concurrent same-key requests recover the unique-index winner after one transaction aborts', async () => {
  const customer = await createCheckoutUser('CUSTOMER');
  const variant = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}`,
    'PATCH',
    {
      shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  const cart = await addCheckoutCartLine(String(customer._id), variant.variantId);
  const input: CheckoutQuoteRequest = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY concurrent retry',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY concurrent retry',
    localityId,
  };
  const quote = await createCheckoutQuote(String(customer._id), input);
  const key = 'concurrent-same-order-key-001';

  const connection = mongoose.connection;
  const transactionMethod = connection.transaction;
  const originalTransaction = transactionMethod.bind(connection);
  let calls = 0;
  let releaseBarrier!: () => void;
  const bothAtTransaction = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });
  connection.transaction = (async (...args: Parameters<typeof transactionMethod>) => {
    calls += 1;
    if (calls === 2) releaseBarrier();
    if (calls <= 2) await bothAtTransaction;
    return originalTransaction(...args);
  }) as typeof transactionMethod;

  let results: Awaited<ReturnType<typeof createInternalOrder>>[];
  try {
    results = await Promise.all([
      createInternalOrder(String(customer._id), input, quote.quoteFingerprint, key),
      createInternalOrder(String(customer._id), input, quote.quoteFingerprint, key),
    ]);
  } finally {
    connection.transaction = transactionMethod;
  }

  assert.equal(calls, 2);
  assert.equal(results!.length, 2);
  assert.equal(results![0]!.id, results![1]!.id);
  assert.equal(results!.filter((result) => result.idempotent).length, 1);
  assert.equal(await Order.countDocuments({ customerId: customer._id, idempotencyKey: key }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: results![0]!.id, status: 'HELD' }), 1);
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: results![0]!.id, kind: 'RESERVATION' }),
    1,
  );
  assert.equal((await Cart.findById(cart.cartId).lean())?.items.length, 0);
  assert.equal((await InventoryBalance.findOne({ variantId: variant.variantId }).lean())?.reserved, 4);
});

test('same customer/key with changed confirmed address conflicts without another order', async () => {
  const nextVariant = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${nextVariant.variantId}`,
    'PATCH',
    {
      shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  const cart = await addCheckoutCartLine(customerId, nextVariant.variantId);
  customerCartVersion = cart.version;
  const input = quoteInput();
  const quote = await createCheckoutQuote(customerId, input);
  const first = await createInternalOrder(
    customerId,
    input,
    quote.quoteFingerprint,
    'same-test-order-key-002',
  );
  const changed = { ...input, recipientName: 'TEST_ONLY changed recipient' };
  await assert.rejects(
    createInternalOrder(customerId, changed, quote.quoteFingerprint, 'same-test-order-key-002'),
    (error: unknown) => error instanceof OrderError && error.code === 'IDEMPOTENCY_KEY_REUSED',
  );
  assert.equal(await Order.countDocuments({ customerId, idempotencyKey: 'same-test-order-key-002' }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: first.id }), 1);
});

test('different idempotency keys cannot reserve the same final available quantity', async () => {
  const [customerA, customerB] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
  ]);
  const sharedVariant = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${sharedVariant.variantId}`,
    'PATCH',
    {
      shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  await InventoryBalance.updateOne(
    { variantId: sharedVariant.variantId },
    { $set: { onHand: 2n, reserved: 0n } },
  );
  const cartA = await addCheckoutCartLine(String(customerA._id), sharedVariant.variantId);
  const cartB = await addCheckoutCartLine(String(customerB._id), sharedVariant.variantId);
  const inputA: CheckoutQuoteRequest = {
    expectedCartId: cartA.cartId,
    expectedCartVersion: cartA.version,
    recipientName: 'TEST_ONLY A',
    phone: '0000000001',
    streetAddress: 'TEST_ONLY A',
    localityId,
  };
  const inputB: CheckoutQuoteRequest = {
    expectedCartId: cartB.cartId,
    expectedCartVersion: cartB.version,
    recipientName: 'TEST_ONLY B',
    phone: '0000000002',
    streetAddress: 'TEST_ONLY B',
    localityId,
  };
  const [quoteA, quoteB] = await Promise.all([
    createCheckoutQuote(String(customerA._id), inputA),
    createCheckoutQuote(String(customerB._id), inputB),
  ]);
  assert.equal(quoteA.lines[0]?.availableQuantity, '2');
  assert.equal(quoteB.lines[0]?.availableQuantity, '2');

  const results = await Promise.allSettled([
    createInternalOrder(String(customerA._id), inputA, quoteA.quoteFingerprint, 'final-unit-key-customer-a'),
    createInternalOrder(String(customerB._id), inputB, quoteB.quoteFingerprint, 'final-unit-key-customer-b'),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(await Order.countDocuments({ customerId: { $in: [customerA._id, customerB._id] } }), 1);
  assert.equal(await InventoryReservation.countDocuments({ variantId: sharedVariant.variantId }), 1);
  assert.equal(
    await InventoryMovement.countDocuments({ variantId: sharedVariant.variantId, kind: 'RESERVATION' }),
    1,
  );
  const balance = await InventoryBalance.findOne({ variantId: sharedVariant.variantId }).lean();
  assert.equal(balance?.onHand, 2);
  assert.equal(balance?.reserved, 2);
  assert.ok(balance && balance.reserved <= balance.onHand);
  assert.equal(
    await Cart.countDocuments({ _id: { $in: [cartA.cartId, cartB.cartId] }, items: { $size: 0 } }),
    1,
  );
});

test('same-key replay after CUSTOMER cancellation returns current terminal Order without recreating stock effects', async () => {
  const customer = await createCheckoutUser('CUSTOMER');
  const variant = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}`,
    'PATCH',
    {
      shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  const cart = await addCheckoutCartLine(String(customer._id), variant.variantId);
  const input: CheckoutQuoteRequest = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY replay cancel',
    phone: '0000000001',
    streetAddress: 'TEST_ONLY replay',
    localityId,
  };
  const quote = await createCheckoutQuote(String(customer._id), input);
  const key = 'cancel-replay-order-key-01';
  const first = await createInternalOrder(String(customer._id), input, quote.quoteFingerprint, key);
  const paymentDueAt = first.paymentDueAt;
  const verificationEndsAt = first.verificationEndsAt;
  const cancelled = await cancelCustomerOrder(String(customer._id), first.id, 0);
  assert.equal(cancelled.status, 'CANCELLED');

  const replay = await createInternalOrder(String(customer._id), input, quote.quoteFingerprint, key);
  assert.equal(String(replay.status), 'CANCELLED');
  assert.equal(replay.id, first.id);
  assert.equal(replay.deadlinePolicyVersion, '008_V1');
  assert.equal(replay.paymentDueAt?.getTime(), paymentDueAt?.getTime());
  assert.equal(replay.verificationEndsAt?.getTime(), verificationEndsAt?.getTime());
  const readResult = await getCustomerOrder(String(customer._id), first.id).then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  assert.equal(
    readResult.error,
    undefined,
    'Order read must serialize V1 deadlines without requiring legacy paymentExpiresAt',
  );
  const readOrder = readResult.value as unknown as Record<string, unknown> | undefined;
  assert.equal(readOrder?.status, 'CANCELLED');
  assert.equal(readOrder?.deadlinePolicyVersion, '008_V1');
  assert.equal(readOrder?.paymentDueAt, paymentDueAt?.toISOString());
  assert.equal(readOrder?.verificationEndsAt, verificationEndsAt?.toISOString());
  assert.equal(await Order.countDocuments({ customerId: customer._id, idempotencyKey: key }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: first.id }), 1);
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: first.id, kind: 'RESERVATION_RELEASE' }),
    1,
  );
});

test('same-key replay after legacy expiry preserves the stored deadline and never recreates a hold', async () => {
  const customer = await createCheckoutUser('CUSTOMER');
  const variant = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}`,
    'PATCH',
    {
      shippingGroupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  const cart = await addCheckoutCartLine(String(customer._id), variant.variantId);
  const input: CheckoutQuoteRequest = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY replay expiry',
    phone: '0000000002',
    streetAddress: 'TEST_ONLY replay',
    localityId,
  };
  const quote = await createCheckoutQuote(String(customer._id), input);
  const key = 'expiry-replay-order-key-01';
  const first = await createInternalOrder(String(customer._id), input, quote.quoteFingerprint, key);
  const legacyPaymentExpiresAt = new Date(first.createdAt.getTime() + 5 * 60 * 1000);
  await Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(first.id) },
    {
      $unset: { deadlinePolicyVersion: '', paymentDueAt: '', verificationEndsAt: '' },
      $set: { paymentExpiresAt: legacyPaymentExpiresAt },
    },
  );
  await InventoryReservation.collection.updateMany(
    { orderId: new mongoose.Types.ObjectId(first.id) },
    {
      $set: { expiresAt: legacyPaymentExpiresAt },
    },
  );
  const expiryNow = legacyPaymentExpiresAt;
  assert.equal(await expirePendingOrder(first.id, expiryNow), true);

  const replay = await createInternalOrder(String(customer._id), input, quote.quoteFingerprint, key);
  assert.equal(String(replay.status), 'CANCELLED');
  assert.equal(replay.id, first.id);
  assert.equal(replay.deadlinePolicyVersion, undefined);
  assert.equal(replay.paymentExpiresAt?.getTime(), legacyPaymentExpiresAt.getTime());
  assert.equal(await Order.countDocuments({ customerId: customer._id, idempotencyKey: key }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: first.id }), 1);
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: first.id, kind: 'RESERVATION_RELEASE' }),
    1,
  );
});
