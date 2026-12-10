import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import Cart from '../../src/models/Cart.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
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
import type { CheckoutQuoteRequest } from '../../src/checkout/checkout-validation.js';
import { createInternalOrder } from '../../src/orders/order-service.js';

after(stopCheckoutApiTest);

let customerId = '';
let customerCartId = '';
let customerCartVersion = 0;
let variantId = '';
let localityId = '';
let rateId = '';
let groupId = '';
let adminSession: CheckoutTestSession;
let customerSession: CheckoutTestSession;

before(async () => {
  await startCheckoutApiTest();
  const [customer, admin] = await Promise.all([createCheckoutUser('CUSTOMER'), createCheckoutUser('ADMIN')]);
  customerId = String(customer._id);
  [customerSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email),
    loginCheckoutUser(admin.email),
  ]);

  const shipping = await seedTestOnlyShippingFixture({
    actorId: String(admin._id),
    baseFeeVnd: 100_000n,
    groupSurchargeVnd: 5_000n,
  });
  localityId = shipping.localityId;
  rateId = shipping.shippingRateId;
  groupId = shipping.shippingGroupId;

  const variant = await createCheckoutVariant();
  variantId = variant.variantId;
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variantId}`,
    'PATCH',
    {
      shippingGroupId: groupId,
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);

  const cart = await addCheckoutCartLine(customerId, variantId);
  customerCartId = cart.cartId;
  customerCartVersion = cart.version;
});

function quoteRequest(): CheckoutQuoteRequest {
  return {
    expectedCartId: customerCartId,
    expectedCartVersion: customerCartVersion,
    recipientName: 'TEST_ONLY locality-flow recipient',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY locality-flow street',
    localityId,
    wardCode: '00004',
  };
}

test('TEST_ONLY locality → Admin rate → quote → internal order preserves D-05 snapshot and revisions', async () => {
  const rateBefore = await ShippingRate.findById(rateId).exec();
  assert.ok(rateBefore);
  assert.equal(rateBefore.baseFeeVnd, 100_000n);

  const rateResponse = await checkoutApiRequest(
    `/api/admin/shipping/rates/${rateId}`,
    'PATCH',
    {
      expectedRevision: rateBefore.revision,
      baseFeeVnd: '125000',
      isServed: true,
    },
    adminSession,
  );
  assert.equal(rateResponse.status, 200);

  const input = quoteRequest();
  const beforeUnknownLocality = {
    orders: await Order.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    cartVersion: (await Cart.findById(customerCartId).lean())?.version,
    reserved: (await InventoryBalance.findOne({ variantId }).lean())?.reserved,
  };
  const unknownLocality = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    {
      ...input,
      localityId: new mongoose.Types.ObjectId().toString(),
    },
    customerSession,
  );
  assert.equal(unknownLocality.status, 503);
  assert.equal(
    ((await unknownLocality.json()) as { error: { code: string } }).error.code,
    'SHIPPING_CONFIGURATION_UNAVAILABLE',
  );
  assert.equal(await Order.countDocuments(), beforeUnknownLocality.orders);
  assert.equal(await InventoryReservation.countDocuments(), beforeUnknownLocality.reservations);
  assert.equal((await Cart.findById(customerCartId).lean())?.version, beforeUnknownLocality.cartVersion);
  assert.equal(
    (await InventoryBalance.findOne({ variantId }).lean())?.reserved,
    beforeUnknownLocality.reserved,
  );

  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', input, {
    ...customerSession,
  });
  assert.equal(quoteResponse.status, 200);
  const quote = (await quoteResponse.json()) as {
    quoteFingerprint: string;
    subtotalVnd: string;
    baseFeeVnd: string;
    groupSurchargeVnd: string;
    shippingFeeVnd: string;
    totalVnd: string;
    revisions: {
      shippingRateRevision: number;
      shippingGroupRevisions: Record<string, number>;
      fences: Record<string, number>;
    };
  };
  assert.equal(quote.subtotalVnd, '25000000');
  assert.equal(quote.baseFeeVnd, '125000');
  assert.equal(quote.groupSurchargeVnd, '10000');
  assert.equal(quote.shippingFeeVnd, '135000');
  assert.equal(quote.totalVnd, '25135000');
  assert.equal(quote.revisions.shippingRateRevision, rateBefore.revision + 1);
  assert.equal(quote.revisions.shippingGroupRevisions[groupId], 0);
  assert.equal(quote.revisions.fences[`variant-group:${variantId}`], 1);

  const orderResult = await createInternalOrder(
    customerId,
    input,
    quote.quoteFingerprint,
    'test-locality-flow-key-001',
  );
  const order = await Order.findById(orderResult.id).exec();
  assert.ok(order);
  assert.equal(order.shippingAddress.localityCode, '01');
  assert.equal(order.shippingRateSnapshot.baseFeeVnd, 125_000n);
  assert.equal(order.shippingRateSnapshot.rateRevision, rateBefore.revision + 1);
  assert.deepEqual(order.shippingRateSnapshot.groupRevisions, [{ groupId, revision: 0 }]);
  assert.deepEqual(order.shippingRateSnapshot.assignmentRevisions, [{ variantId, revision: 1 }]);
  assert.equal(order.items[0]?.shippingGroupSnapshot.perUnitSurchargeVnd, 5_000n);
  assert.equal(order.items[0]?.shippingGroupSnapshot.quantityCharged, 2n);
  assert.equal(order.items[0]?.shippingGroupSnapshot.surchargeTotalVnd, 10_000n);
  assert.equal(order.shippingFeeVnd, 135_000n);
  assert.equal(order.totalVnd, 25_135_000n);
  assert.equal(await InventoryReservation.countDocuments({ orderId: order._id, status: 'HELD' }), 1);
  const balance = await InventoryBalance.findOne({ variantId }).exec();
  assert.equal(balance?.onHand, 10n);
  assert.equal(balance?.reserved, 4n);
});
