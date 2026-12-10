import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

after(stopCheckoutApiTest);

let customerId = '';
let customerSession: CheckoutTestSession;
let activeOrderId = '';
let expiredOrderId = '';
let confirmedOrderId = '';
let activeVariantId = '';
let expiredVariantId = '';
let confirmedVariantId = '';

before(async () => {
  await startCheckoutApiTest();
  const customer = await createCheckoutUser('CUSTOMER');
  customerId = String(customer._id);
  customerSession = await loginCheckoutUser(customer.email);
  const shipping = await seedTestOnlyShippingFixture({ actorId: customerId });
  const activeVariant = new mongoose.Types.ObjectId();
  const expiredVariant = new mongoose.Types.ObjectId();
  const confirmedVariant = new mongoose.Types.ObjectId();
  activeVariantId = String(activeVariant);
  expiredVariantId = String(expiredVariant);
  confirmedVariantId = String(confirmedVariant);

  activeOrderId = (
    await seedTestOnlyOrder({
      customerId,
      orderCode: 'CANCEL-ACTIVE',
      idempotencyKey: 'CANCEL-ACTIVE',
      items: [
        {
          variantId: activeVariantId,
          sku: 'CANCEL-ACTIVE',
          productName: 'Ghế',
          unitPriceVnd: 100n,
          quantity: 2n,
        },
      ],
      shippingAddress: {
        recipientName: 'Khách',
        phone: '0000000000',
        streetAddress: 'Địa chỉ',
        localityId: shipping.localityId,
        catalogVersionId: shipping.catalogVersionId,
      },
      subtotalVnd: 200n,
      baseFeeVnd: 0n,
      groupSurchargeVnd: 0n,
    })
  ).orderId;
  expiredOrderId = (
    await seedTestOnlyOrder({
      customerId,
      orderCode: 'CANCEL-EXPIRED',
      idempotencyKey: 'CANCEL-EXPIRED',
      now: new Date(Date.now() - 10 * 60 * 1000),
      items: [
        {
          variantId: expiredVariantId,
          sku: 'CANCEL-EXPIRED',
          productName: 'Ghế',
          unitPriceVnd: 100n,
          quantity: 2n,
        },
      ],
      shippingAddress: {
        recipientName: 'Khách',
        phone: '0000000000',
        streetAddress: 'Địa chỉ',
        localityId: shipping.localityId,
        catalogVersionId: shipping.catalogVersionId,
      },
      subtotalVnd: 200n,
      baseFeeVnd: 0n,
      groupSurchargeVnd: 0n,
    })
  ).orderId;
  confirmedOrderId = (
    await seedTestOnlyOrder({
      customerId,
      orderCode: 'CANCEL-CONFIRMED',
      idempotencyKey: 'CANCEL-CONFIRMED',
      status: 'CONFIRMED',
      reservationStatus: 'ALLOCATED',
      items: [
        {
          variantId: confirmedVariantId,
          sku: 'CANCEL-CONFIRMED',
          productName: 'Ghế',
          unitPriceVnd: 100n,
          quantity: 2n,
        },
      ],
      shippingAddress: {
        recipientName: 'Khách',
        phone: '0000000000',
        streetAddress: 'Địa chỉ',
        localityId: shipping.localityId,
        catalogVersionId: shipping.catalogVersionId,
      },
      subtotalVnd: 200n,
      baseFeeVnd: 0n,
      groupSurchargeVnd: 0n,
    })
  ).orderId;
  await InventoryBalance.create(
    [
      { variantId: activeVariant, onHand: 10n, reserved: 2n, openingStatus: 'OPENING_RECORDED' },
      { variantId: expiredVariant, onHand: 10n, reserved: 2n, openingStatus: 'OPENING_RECORDED' },
      { variantId: confirmedVariant, onHand: 10n, reserved: 2n, openingStatus: 'OPENING_RECORDED' },
    ],
    { ordered: true },
  );
});

test('CUSTOMER cancels own unpaid order and retry releases reservations/movements only once', async () => {
  const response = await checkoutApiRequest(
    `/api/orders/${activeOrderId}/cancel`,
    'POST',
    { expectedVersion: 0 },
    customerSession,
  );
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { idempotent: boolean }).idempotent, false);

  const retry = await checkoutApiRequest(
    `/api/orders/${activeOrderId}/cancel`,
    'POST',
    { expectedVersion: 0 },
    customerSession,
  );
  assert.equal(retry.status, 200);
  assert.equal(((await retry.json()) as { idempotent: boolean }).idempotent, true);
  assert.equal((await Order.findById(activeOrderId).lean())?.cancelReason, 'CUSTOMER_REQUEST');
  assert.equal((await InventoryReservation.findOne({ orderId: activeOrderId }).lean())?.status, 'RELEASED');
  assert.equal((await InventoryBalance.findOne({ variantId: activeVariantId }).lean())?.onHand, 10);
  assert.equal((await InventoryBalance.findOne({ variantId: activeVariantId }).lean())?.reserved, 0);
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: activeOrderId, kind: 'RESERVATION_RELEASE' }),
    1,
  );
});

test('cancel request at/after deadline expires and releases instead of extending payment time', async () => {
  const response = await checkoutApiRequest(
    `/api/orders/${expiredOrderId}/cancel`,
    'POST',
    { expectedVersion: 0 },
    customerSession,
  );
  assert.equal(response.status, 409);
  assert.equal((await Order.findById(expiredOrderId).lean())?.cancelReason, 'EXPIRED');
  assert.equal((await InventoryReservation.findOne({ orderId: expiredOrderId }).lean())?.status, 'RELEASED');
  assert.equal((await InventoryBalance.findOne({ variantId: expiredVariantId }).lean())?.reserved, 0);
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: expiredOrderId, kind: 'RESERVATION_RELEASE' }),
    1,
  );
});

test('paid-confirmed and foreign orders cannot be canceled or release stock', async () => {
  const before = await InventoryBalance.findOne({ variantId: confirmedVariantId }).lean();
  const confirmed = await checkoutApiRequest(
    `/api/orders/${confirmedOrderId}/cancel`,
    'POST',
    { expectedVersion: 0 },
    customerSession,
  );
  assert.equal(confirmed.status, 409);
  const foreign = await checkoutApiRequest(
    `/api/orders/${new mongoose.Types.ObjectId()}/cancel`,
    'POST',
    { expectedVersion: 0 },
    customerSession,
  );
  assert.equal(foreign.status, 404);
  assert.equal((await Order.findById(confirmedOrderId).lean())?.status, 'CONFIRMED');
  assert.equal(
    (await InventoryReservation.findOne({ orderId: confirmedOrderId }).lean())?.status,
    'ALLOCATED',
  );
  assert.equal(
    (await InventoryBalance.findOne({ variantId: confirmedVariantId }).lean())?.reserved,
    before?.reserved,
  );
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: confirmedOrderId, kind: 'RESERVATION_RELEASE' }),
    0,
  );
});
