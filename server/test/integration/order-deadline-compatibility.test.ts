import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import mongoose from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import {
  cancelCustomerOrder,
  expirePendingOrder,
  expireDueOrdersForOwner,
} from '../../src/orders/order-expiry-service.js';
import { getCustomerOrder } from '../../src/orders/order-query-service.js';
import { getAdminPayment } from '../../src/payments/payment-admin-service.js';
import { dropCheckoutTestDatabase, withCheckoutTestMongo } from '../helpers/checkout-mongo.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

after(async () => {
  await mongoose.disconnect().catch(() => undefined);
});

test('a confirmed COD order has no online expiry and retains its allocated reservation', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const customerId = new mongoose.Types.ObjectId().toString();
      const shipping = await seedTestOnlyShippingFixture({
        actorId: new mongoose.Types.ObjectId().toString(),
      });
      const variantId = new mongoose.Types.ObjectId().toString();
      const fixture = await seedTestOnlyOrder({
        customerId,
        orderCode: 'COD-NO-EXPIRY',
        idempotencyKey: 'COD-NO-EXPIRY',
        items: [
          {
            variantId,
            sku: 'COD-NO-EXPIRY',
            productName: 'Ghế COD fixture',
            unitPriceVnd: 100n,
            quantity: 1n,
          },
        ],
        shippingAddress: {
          recipientName: 'Khách COD fixture',
          phone: '0000000000',
          streetAddress: 'TEST_ONLY',
          localityId: shipping.localityId,
          catalogVersionId: shipping.catalogVersionId,
        },
        subtotalVnd: 100n,
        baseFeeVnd: 0n,
        groupSurchargeVnd: 0n,
        now: new Date('2026-11-02T12:00:00.000Z'),
      });
      await Order.collection.updateOne(
        { _id: new mongoose.Types.ObjectId(fixture.orderId) },
        {
          $set: { deadlinePolicyVersion: 'COD_V1', status: 'CONFIRMED' },
          $unset: { paymentExpiresAt: '' },
        },
      );
      await InventoryReservation.collection.updateOne(
        { orderId: new mongoose.Types.ObjectId(fixture.orderId) },
        {
          $set: { status: 'ALLOCATED', deadlinePolicyVersion: 'COD_V1' },
          $unset: { expiresAt: '' },
        },
      );
      const payment = await Payment.create({
        orderId: fixture.orderId,
        customerId,
        deadlinePolicyVersion: 'COD_V1',
        method: 'COD',
        status: 'UNPAID',
        amountDueVnd: 100n,
        verifiedReceivedAmountVnd: 0n,
      });
      const longAfter = new Date('2027-11-02T12:00:00.000Z');
      assert.equal(await expirePendingOrder(fixture.orderId, longAfter), false);
      assert.equal(await expireDueOrdersForOwner(customerId, longAfter), 0);
      assert.equal(
        (await Order.collection.findOne({ _id: new mongoose.Types.ObjectId(fixture.orderId) }))?.status,
        'CONFIRMED',
      );
      assert.equal(
        (await InventoryReservation.findOne({ orderId: fixture.orderId }).lean())?.status,
        'ALLOCATED',
      );
      const result = await getCustomerOrder(customerId, fixture.orderId);
      assert.equal(result.deadlinePolicyVersion, 'COD_V1');
      assert.equal(result.paymentExpiresAt, null);
      assert.equal(result.paymentDueAt, null);
      assert.equal(result.verificationEndsAt, null);
      assert.equal(result.paymentSummary?.method, 'COD');
      assert.equal(result.paymentSummary?.paymentDueAt, null);
      assert.equal(result.paymentSummary?.verificationEndsAt, null);
      const adminPayment = await getAdminPayment(String(payment._id));
      assert.equal(adminPayment.method, 'COD');
      assert.equal(adminPayment.paymentDueAt, null);
      assert.equal(adminPayment.verificationEndsAt, null);
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('008_V1 keeps the hold at paymentDueAt and releases once at verificationEndsAt', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const actorId = new mongoose.Types.ObjectId().toString();
      const customerId = new mongoose.Types.ObjectId().toString();
      const shipping = await seedTestOnlyShippingFixture({ actorId });
      const variantId = new mongoose.Types.ObjectId().toString();
      const createdAt = new Date('2026-11-02T12:00:00.000Z');
      const paymentDueAt = new Date('2026-11-02T12:15:00.000Z');
      const verificationEndsAt = new Date('2026-11-02T12:20:00.000Z');
      const fixture = await seedTestOnlyOrder({
        customerId,
        orderCode: 'DEADLINE-V1-RACE',
        idempotencyKey: 'DEADLINE-V1-RACE',
        items: [
          {
            variantId,
            sku: 'DEADLINE-V1',
            productName: 'Ghế deadline fixture',
            unitPriceVnd: 100n,
            quantity: 2n,
          },
        ],
        shippingAddress: {
          recipientName: 'Khách deadline fixture',
          phone: '0000000000',
          streetAddress: 'TEST_ONLY',
          localityId: shipping.localityId,
          catalogVersionId: shipping.catalogVersionId,
        },
        subtotalVnd: 200n,
        baseFeeVnd: 0n,
        groupSurchargeVnd: 0n,
        now: createdAt,
      });

      // Seed a V1-shaped persisted record without invoking the not-yet-implemented schema policy.
      // The only writes here are TEST_ONLY records in the guarded *_test database.
      await Order.collection.updateOne(
        { _id: new mongoose.Types.ObjectId(fixture.orderId) },
        {
          $set: { deadlinePolicyVersion: '008_V1', paymentDueAt, verificationEndsAt },
          $unset: { paymentExpiresAt: '' },
        },
      );
      await InventoryReservation.collection.updateOne(
        { orderId: new mongoose.Types.ObjectId(fixture.orderId) },
        {
          $set: { expiresAt: verificationEndsAt },
        },
      );
      await InventoryBalance.create({
        variantId: new mongoose.Types.ObjectId(variantId),
        onHand: 10n,
        reserved: 2n,
        openingStatus: 'OPENING_RECORDED',
      });

      const dueOutcome = await expirePendingOrder(fixture.orderId, paymentDueAt).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      assert.equal(
        dueOutcome.error,
        undefined,
        'the V1 expiry path must not dereference legacy paymentExpiresAt',
      );
      assert.equal(dueOutcome.value, false, 'paymentDueAt starts grace; it does not expire the order');
      assert.equal(
        (await Order.collection.findOne({ _id: new mongoose.Types.ObjectId(fixture.orderId) }))?.status,
        'PENDING_PAYMENT',
      );
      assert.equal((await InventoryReservation.findOne({ orderId: fixture.orderId }).lean())?.status, 'HELD');
      assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.reserved, 2);

      const expiryOutcome = await expirePendingOrder(fixture.orderId, verificationEndsAt).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      assert.equal(expiryOutcome.error, undefined);
      assert.equal(expiryOutcome.value, true, 'verificationEndsAt expires an unpaid V1 order');
      assert.equal(await expirePendingOrder(fixture.orderId, verificationEndsAt), false);
      assert.equal(
        (await Order.collection.findOne({ _id: new mongoose.Types.ObjectId(fixture.orderId) }))?.status,
        'CANCELLED',
      );
      assert.equal(
        (await InventoryReservation.findOne({ orderId: fixture.orderId }).lean())?.status,
        'RELEASED',
      );
      assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.onHand, 10);
      assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.reserved, 0);
      assert.equal(
        await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'RESERVATION_RELEASE' }),
        1,
      );
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});

test('CUSTOMER may cancel during V1 verification grace and cancel/expiry race releases once', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const actorId = new mongoose.Types.ObjectId().toString();
      const customerId = new mongoose.Types.ObjectId().toString();
      const shipping = await seedTestOnlyShippingFixture({ actorId });
      const createdAt = new Date('2026-11-02T12:00:00.000Z');
      const paymentDueAt = new Date('2026-11-02T12:15:00.000Z');
      const verificationEndsAt = new Date('2026-11-02T12:20:00.000Z');

      async function seedV1(orderCode: string) {
        const variantId = new mongoose.Types.ObjectId();
        const fixture = await seedTestOnlyOrder({
          customerId,
          orderCode,
          idempotencyKey: orderCode,
          items: [
            {
              variantId: String(variantId),
              sku: orderCode,
              productName: 'Ghế cancel fixture',
              unitPriceVnd: 100n,
              quantity: 1n,
            },
          ],
          shippingAddress: {
            recipientName: 'Khách cancel fixture',
            phone: '0000000000',
            streetAddress: 'TEST_ONLY',
            localityId: shipping.localityId,
            catalogVersionId: shipping.catalogVersionId,
          },
          subtotalVnd: 100n,
          baseFeeVnd: 0n,
          groupSurchargeVnd: 0n,
          now: createdAt,
        });
        await Order.collection.updateOne(
          { _id: new mongoose.Types.ObjectId(fixture.orderId) },
          {
            $set: { deadlinePolicyVersion: '008_V1', paymentDueAt, verificationEndsAt },
            $unset: { paymentExpiresAt: '' },
          },
        );
        await InventoryReservation.collection.updateOne(
          { orderId: new mongoose.Types.ObjectId(fixture.orderId) },
          {
            $set: { expiresAt: verificationEndsAt },
          },
        );
        await InventoryBalance.create({
          variantId,
          onHand: 5n,
          reserved: 1n,
          openingStatus: 'OPENING_RECORDED',
        });
        return { ...fixture, variantId: String(variantId) };
      }

      const cancelledDuringGrace = await seedV1('DEADLINE-CANCEL-GRACE');
      const cancelResult = await cancelCustomerOrder(
        customerId,
        cancelledDuringGrace.orderId,
        0,
        paymentDueAt,
      ).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      assert.equal(
        cancelResult.error,
        undefined,
        'a pending unpaid V1 order remains cancellable during the verification grace',
      );
      assert.equal(cancelResult.value?.reason, 'CUSTOMER_REQUEST');
      assert.equal(
        (await Order.collection.findOne({ _id: new mongoose.Types.ObjectId(cancelledDuringGrace.orderId) }))
          ?.status,
        'CANCELLED',
      );
      assert.equal(
        (await InventoryReservation.findOne({ orderId: cancelledDuringGrace.orderId }).lean())?.status,
        'RELEASED',
      );
      assert.equal(
        (await InventoryBalance.findOne({ variantId: cancelledDuringGrace.variantId }).lean())?.reserved,
        0,
      );
      assert.equal(
        await InventoryMovement.countDocuments({
          referenceId: cancelledDuringGrace.orderId,
          kind: 'RESERVATION_RELEASE',
        }),
        1,
      );

      const racing = await seedV1('DEADLINE-CANCEL-EXPIRY-RACE');
      const outcomes = await Promise.allSettled([
        cancelCustomerOrder(customerId, racing.orderId, 0, verificationEndsAt),
        expirePendingOrder(racing.orderId, verificationEndsAt),
      ]);
      assert.equal(outcomes.filter((result) => result.status === 'rejected').length, 0);
      assert.equal(
        (await Order.collection.findOne({ _id: new mongoose.Types.ObjectId(racing.orderId) }))?.status,
        'CANCELLED',
      );
      assert.equal(
        (await InventoryReservation.findOne({ orderId: racing.orderId }).lean())?.status,
        'RELEASED',
      );
      assert.equal((await InventoryBalance.findOne({ variantId: racing.variantId }).lean())?.reserved, 0);
      assert.equal(
        await InventoryMovement.countDocuments({ referenceId: racing.orderId, kind: 'RESERVATION_RELEASE' }),
        1,
      );
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});
