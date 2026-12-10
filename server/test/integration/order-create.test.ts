import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import Cart from '../../src/models/Cart.js';
import ShippingRate from '../../src/models/ShippingRate.js';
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
import { CheckoutError } from '../../src/checkout/checkout-errors.js';
import { createCheckoutQuote } from '../../src/checkout/quote-service.js';
import { createInternalOrder, setInternalOrderServiceTestHooks } from '../../src/orders/order-service.js';
import type { CheckoutQuoteRequest } from '../../src/checkout/checkout-validation.js';

after(stopCheckoutApiTest);

let customerId = '';
let adminSession: CheckoutTestSession;
let customerCartId = '';
let variantIds: string[] = [];
let variantSnapshots: Array<{ variantId: string; sku: string; productName: string }> = [];
let localityId = '';
let shippingGroupId = '';

before(async () => {
  await startCheckoutApiTest();
  const [customer, admin] = await Promise.all([createCheckoutUser('CUSTOMER'), createCheckoutUser('ADMIN')]);
  customerId = String(customer._id);
  adminSession = await loginCheckoutUser(admin.email);
  const shipping = await seedTestOnlyShippingFixture({
    actorId: String(admin._id),
    localityCode: '01',
    baseFeeVnd: 100_000n,
    groupSurchargeVnd: 5_000n,
  });
  localityId = shipping.localityId;
  shippingGroupId = shipping.shippingGroupId;
  const variants = await Promise.all([createCheckoutVariant(), createCheckoutVariant()]);
  variantSnapshots = variants;
  variantIds = variants.map((variant) => variant.variantId);
  for (const variantId of variantIds) {
    const response = await checkoutApiRequest(
      `/api/admin/catalog/variants/${variantId}`,
      'PATCH',
      {
        shippingGroupId: shipping.shippingGroupId,
      },
      adminSession,
    );
    assert.equal(response.status, 200);
    const cart = await addCheckoutCartLine(customerId, variantId);
    customerCartId = cart.cartId;
  }
});

function quoteRequest(version = 2): CheckoutQuoteRequest {
  return {
    expectedCartId: customerCartId,
    expectedCartVersion: version,
    recipientName: 'TEST_ONLY customer',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY street',
    localityId,
    wardCode: '00004',
  };
}

test('internal order service creates whole-cart snapshots and reservations without reducing onHand', async () => {
  const input = quoteRequest();
  const quote = await createCheckoutQuote(customerId, input);
  const result = await createInternalOrder(
    customerId,
    input,
    quote.quoteFingerprint,
    'test-order-create-key-001',
  );

  assert.equal(result.status, 'PENDING_PAYMENT');
  assert.equal(result.itemCount, 2);
  assert.equal(result.deadlinePolicyVersion, '008_V1');
  assert.equal(result.paymentDueAt?.getTime() - result.createdAt.getTime(), 15 * 60 * 1000);
  assert.equal(result.verificationEndsAt?.getTime() - result.paymentDueAt!.getTime(), 5 * 60 * 1000);
  assert.equal(result.paymentExpiresAt, undefined);
  assert.equal(await Order.countDocuments({ _id: result.id }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: result.id, status: 'HELD' }), 2);
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: result.id, expiresAt: result.verificationEndsAt }),
    2,
  );
  assert.equal(await InventoryMovement.countDocuments({ referenceId: result.id, kind: 'RESERVATION' }), 2);
  const order = await Order.findById(result.id).exec();
  assert.ok(order);
  assert.equal(String(order.customerId), customerId);
  assert.equal(order.shippingAddress.recipientName, 'TEST_ONLY customer');
  assert.equal(order.shippingAddress.phone, '0000000000');
  assert.equal(order.shippingAddress.streetAddress, 'TEST_ONLY street');
  assert.equal(order.shippingAddress.localityCode, '01');
  assert.equal(order.shippingAddress.wardCode, '00004');
  assert.equal(order.shippingAddress.wardName, 'Phường Ba Đình');
  assert.equal(order.subtotalVnd, 50_000_000n);
  assert.equal(order.shippingRateSnapshot.baseFeeVnd, 100_000n);
  assert.equal(order.shippingRateSnapshot.localityCode, '01');
  assert.equal(order.shippingFeeVnd, 120_000n);
  assert.equal(order.totalVnd, 50_120_000n);
  for (const [index, item] of order.items.entries()) {
    const expected = variantSnapshots[index]!;
    assert.equal(String(item.variantId), expected.variantId);
    assert.equal(item.sku, expected.sku);
    assert.equal(item.productName, expected.productName);
    assert.equal(item.unitPriceVnd, 12_500_000n);
    assert.equal(item.quantity, 2n);
    assert.equal(item.lineTotalVnd, 25_000_000n);
    assert.equal(item.shippingGroupSnapshot.perUnitSurchargeVnd, 5_000n);
    assert.equal(item.shippingGroupSnapshot.quantityCharged, 2n);
    assert.equal(item.shippingGroupSnapshot.surchargeTotalVnd, 10_000n);
  }
  for (const variantId of variantIds) {
    const balance = await InventoryBalance.findOne({ variantId }).lean();
    assert.equal(balance?.onHand, 10);
    assert.equal(balance?.reserved, 4);
  }
  const cart = await Cart.findById(customerCartId).lean();
  assert.equal(cart?.items.length, 0);
  assert.equal(cart?.version, 3);
});

test('an insufficient later cart line leaves no order, reservation, movement or partial cart cleanup', async () => {
  const cartBefore = await Cart.findById(customerCartId).lean();
  const orderCountBefore = await Order.countDocuments();
  const reservationCountBefore = await InventoryReservation.countDocuments();
  const movementCountBefore = await InventoryMovement.countDocuments();
  const firstBalanceBefore = await InventoryBalance.findOne({ variantId: variantIds[0] }).lean();
  assert.ok(cartBefore && firstBalanceBefore);
  await Cart.updateOne(
    { _id: customerCartId },
    {
      $set: {
        items: variantIds.map((variantId) => ({
          variantId,
          quantity: 2n,
          skuSnapshot: 'TEST_ONLY-SKU',
          productNameSnapshot: 'TEST_ONLY item',
          productSlugSnapshot: 'test-only-item',
          variantAttributesSnapshot: {},
          priceAtAddVnd: 1n,
        })),
      },
      $inc: { version: 1 },
    },
  );
  await InventoryBalance.updateOne({ variantId: variantIds[1] }, { $set: { onHand: 1n, reserved: 0n } });
  const currentCart = await Cart.findById(customerCartId).lean();
  assert.ok(currentCart);
  const request = quoteRequest(currentCart.version);
  const quote = await createCheckoutQuote(customerId, request).catch((error: unknown) => error);
  assert.ok(quote instanceof CheckoutError);
  assert.equal(quote.code, 'INVENTORY_CHANGED');
  assert.equal(await Order.countDocuments(), orderCountBefore);
  assert.equal(await InventoryReservation.countDocuments(), reservationCountBefore);
  assert.equal(await InventoryMovement.countDocuments(), movementCountBefore);
  assert.equal((await Cart.findById(customerCartId).lean())?.version, currentCart.version);
  assert.equal((await InventoryBalance.findOne({ variantId: variantIds[1] }).lean())?.onHand, 1);
  assert.equal((await InventoryBalance.findOne({ variantId: variantIds[1] }).lean())?.reserved, 0);
  assert.equal(
    (await InventoryBalance.findOne({ variantId: variantIds[0] }).lean())?.onHand,
    firstBalanceBefore.onHand,
  );
  assert.equal(
    (await InventoryBalance.findOne({ variantId: variantIds[0] }).lean())?.reserved,
    firstBalanceBefore.reserved,
  );
});

test('a transaction failure after the first reservation write rolls back the entire multi-line order', async () => {
  const customer = await createCheckoutUser('CUSTOMER');
  const rollbackVariants = await Promise.all([createCheckoutVariant(), createCheckoutVariant()]);
  for (const variant of rollbackVariants) {
    const assignment = await checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      {
        shippingGroupId,
      },
      adminSession,
    );
    assert.equal(assignment.status, 200);
  }
  const cartA = await addCheckoutCartLine(String(customer._id), rollbackVariants[0]!.variantId);
  const cartB = await addCheckoutCartLine(String(customer._id), rollbackVariants[1]!.variantId);
  assert.equal(cartA.cartId, cartB.cartId);
  const cartBefore = await Cart.findById(cartA.cartId).lean();
  assert.ok(cartBefore);
  const orderCountBefore = await Order.countDocuments();
  const reservationsBefore = await InventoryReservation.countDocuments();
  const movementsBefore = await InventoryMovement.countDocuments();
  const balancesBefore = await InventoryBalance.find({
    variantId: { $in: rollbackVariants.map((variant) => variant.variantId) },
  })
    .sort({ variantId: 1 })
    .lean();
  const input: CheckoutQuoteRequest = {
    expectedCartId: cartA.cartId,
    expectedCartVersion: cartB.version,
    recipientName: 'TEST_ONLY rollback recipient',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY rollback street',
    localityId,
  };
  const quote = await createCheckoutQuote(String(customer._id), input);
  const restoreHook = setInternalOrderServiceTestHooks({
    beforeReserveLine: ({ index }) => {
      if (index === 1) throw new Error('TEST_ONLY later-line transaction fault');
    },
  });
  try {
    await assert.rejects(
      createInternalOrder(String(customer._id), input, quote.quoteFingerprint, 'test-order-rollback-key'),
      /TEST_ONLY later-line transaction fault/,
    );
  } finally {
    restoreHook();
  }

  assert.equal(await Order.countDocuments(), orderCountBefore);
  assert.equal(await InventoryReservation.countDocuments(), reservationsBefore);
  assert.equal(await InventoryMovement.countDocuments(), movementsBefore);
  assert.deepEqual((await Cart.findById(cartA.cartId).lean())?.items, cartBefore.items);
  assert.equal((await Cart.findById(cartA.cartId).lean())?.version, cartBefore.version);
  const balancesAfter = await InventoryBalance.find({
    variantId: { $in: rollbackVariants.map((variant) => variant.variantId) },
  })
    .sort({ variantId: 1 })
    .lean();
  assert.deepEqual(balancesAfter, balancesBefore);
});

test('a competing cart mutation wins CAS and order/holds are rolled back while the new cart draft is preserved', async () => {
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
    recipientName: 'TEST_ONLY concurrent recipient',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY concurrent street',
    localityId,
  };
  const quote = await createCheckoutQuote(String(customer._id), input);
  const orderCountBefore = await Order.countDocuments();
  const reservationCountBefore = await InventoryReservation.countDocuments();
  const movementCountBefore = await InventoryMovement.countDocuments();
  const balanceBefore = await InventoryBalance.findOne({ variantId: variant.variantId }).lean();
  let cartMutationApplied = false;
  const restoreHook = setInternalOrderServiceTestHooks({
    beforeCartClear: async ({ cartId, version }) => {
      if (cartMutationApplied) return;
      const result = await Cart.updateOne(
        { _id: cartId, version },
        {
          $set: { 'items.0.quantity': 1n, updatedAt: new Date() },
          $inc: { version: 1 },
        },
      );
      assert.equal(result.modifiedCount, 1);
      cartMutationApplied = true;
    },
  });
  try {
    await assert.rejects(
      createInternalOrder(String(customer._id), input, quote.quoteFingerprint, 'test-cart-race-key-001'),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        (error.code === 'CART_CHANGED' || error.code === 'ORDER_STATE_CHANGED'),
    );
  } finally {
    restoreHook();
  }

  const cartAfter = await Cart.findById(cart.cartId).lean();
  assert.equal(cartMutationApplied, true);
  assert.equal(cartAfter?.version, cart.version + 1);
  assert.equal(cartAfter?.items[0]?.quantity, 1);
  assert.equal(await Order.countDocuments(), orderCountBefore);
  assert.equal(await InventoryReservation.countDocuments(), reservationCountBefore);
  assert.equal(await InventoryMovement.countDocuments(), movementCountBefore);
  const balanceAfter = await InventoryBalance.findOne({ variantId: variant.variantId }).lean();
  assert.equal(balanceAfter?.onHand, balanceBefore?.onHand);
  assert.equal(balanceAfter?.reserved, balanceBefore?.reserved);
});

test('stale shipping configuration aborts the full order and preserves cart and stock', async () => {
  const customer = await createCheckoutUser('CUSTOMER');
  const variant = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}`,
    'PATCH',
    { shippingGroupId },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { onHand: 10n, reserved: 0n, openingStatus: 'OPENING_RECORDED' } },
  );
  const cart = await addCheckoutCartLine(String(customer._id), variant.variantId);
  const input: CheckoutQuoteRequest = { ...quoteRequest(cart.version), expectedCartId: cart.cartId };
  const quote = await createCheckoutQuote(String(customer._id), input);
  const rate = await ShippingRate.findOne({ localityId }).exec();
  assert.ok(rate);
  const before = {
    orders: await Order.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
    cart: await Cart.findById(cart.cartId).lean(),
    balance: await InventoryBalance.findOne({ variantId: variant.variantId }).exec(),
  };
  assert.ok(before.balance);
  const update = await checkoutApiRequest(
    `/api/admin/shipping/rates/${rate._id}`,
    'PATCH',
    {
      expectedRevision: rate.revision,
      baseFeeVnd: '125000',
      isServed: true,
    },
    adminSession,
  );
  assert.equal(update.status, 200);

  await assert.rejects(
    createInternalOrder(String(customer._id), input, quote.quoteFingerprint, 'stale-config-order-key-001'),
    (error: unknown) => error instanceof CheckoutError && error.code === 'QUOTE_STALE',
  );
  assert.equal(await Order.countDocuments(), before.orders);
  assert.equal(await InventoryReservation.countDocuments(), before.reservations);
  assert.equal(await InventoryMovement.countDocuments(), before.movements);
  assert.deepEqual(await Cart.findById(cart.cartId).lean(), before.cart);
  const balanceAfter = await InventoryBalance.findOne({ variantId: variant.variantId }).exec();
  assert.equal(balanceAfter?.onHand, before.balance.onHand);
  assert.equal(balanceAfter?.reserved, before.balance.reserved);
});

test('OPENING_PENDING at commit aborts every order write and keeps the saved cart', async () => {
  const customer = await createCheckoutUser('CUSTOMER');
  const variant = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}`,
    'PATCH',
    { shippingGroupId },
    adminSession,
  );
  assert.equal(assignment.status, 200);
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { onHand: 10n, reserved: 0n, openingStatus: 'OPENING_RECORDED' } },
  );
  const cart = await addCheckoutCartLine(String(customer._id), variant.variantId);
  const input: CheckoutQuoteRequest = { ...quoteRequest(cart.version), expectedCartId: cart.cartId };
  const quote = await createCheckoutQuote(String(customer._id), input);
  const beforeCounts = {
    orders: await Order.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
  };
  const balanceBefore = await InventoryBalance.findOne({ variantId: variant.variantId }).exec();
  assert.ok(balanceBefore);
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { openingStatus: 'OPENING_PENDING' } },
  );

  await assert.rejects(
    createInternalOrder(String(customer._id), input, quote.quoteFingerprint, 'opening-pending-order-key-001'),
    (error: unknown) => error instanceof CheckoutError && error.code === 'INVENTORY_CHANGED',
  );
  assert.equal(await Order.countDocuments(), beforeCounts.orders);
  assert.equal(await InventoryReservation.countDocuments(), beforeCounts.reservations);
  assert.equal(await InventoryMovement.countDocuments(), beforeCounts.movements);
  assert.equal((await Cart.findById(cart.cartId).lean())?.items.length, 1);
  const balanceAfter = await InventoryBalance.findOne({ variantId: variant.variantId }).exec();
  assert.equal(balanceAfter?.onHand, balanceBefore.onHand);
  assert.equal(balanceAfter?.reserved, balanceBefore.reserved);
  assert.equal(balanceAfter?.openingStatus, 'OPENING_PENDING');
});
