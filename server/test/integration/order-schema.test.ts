import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import Order from '../../src/models/Order.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import LocalityCatalogVersion from '../../src/models/LocalityCatalogVersion.js';
import Payment from '../../src/models/Payment.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';
import { dropCheckoutTestDatabase, withCheckoutTestMongo } from '../helpers/checkout-mongo.js';

const now = new Date('2026-10-28T12:00:00.000Z');

test('order and reservation schemas enforce indexes, line invariants, int64 bounds and retain history', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const [{ default: Order }, { default: InventoryReservation }] = await Promise.all([
        import('../../src/models/Order.js'),
        import('../../src/models/InventoryReservation.js'),
      ]);
      await Promise.all([Order.init(), InventoryReservation.init()]);

      const orderIndexes = await Order.collection.listIndexes().toArray();
      const reservationIndexes = await InventoryReservation.collection.listIndexes().toArray();
      assert.ok(orderIndexes.some((index) => index.unique && index.key.orderCode === 1));
      assert.ok(
        orderIndexes.some(
          (index) => index.unique && index.key.customerId === 1 && index.key.idempotencyKey === 1,
        ),
      );
      assert.ok(
        reservationIndexes.some(
          (index) => index.unique && index.key.orderId === 1 && index.key.orderItemId === 1,
        ),
      );
      assert.ok([...orderIndexes, ...reservationIndexes].every((index) => !('expireAfterSeconds' in index)));

      const customerId = new mongoose.Types.ObjectId();
      const variantId = new mongoose.Types.ObjectId();
      const localityId = new mongoose.Types.ObjectId();
      const catalogVersionId = new mongoose.Types.ObjectId();
      const orderInput = {
        orderCode: 'TEST-ORDER-SCHEMA-001',
        customerId,
        idempotencyKey: 'test-key-001',
        requestFingerprint: 'a'.repeat(64),
        items: [
          {
            _id: new mongoose.Types.ObjectId(),
            variantId,
            productName: 'TEST_ONLY chair',
            sku: 'TEST_ONLY-SKU-001',
            attributes: {},
            unitPriceVnd: 0n,
            quantity: 1n,
            lineTotalVnd: 0n,
            shippingGroupSnapshot: {
              groupCode: 'TEST_ONLY',
              groupName: 'TEST_ONLY',
              perUnitSurchargeVnd: 0n,
              quantityCharged: 1n,
              surchargeTotalVnd: 0n,
            },
          },
        ],
        shippingAddress: {
          recipientName: 'TEST_ONLY',
          phone: '0000000000',
          streetAddress: 'TEST_ONLY address',
          localityId,
          localityCode: 'TEST_ONLY',
          localityName: 'TEST_ONLY',
          catalogVersionId,
        },
        subtotalVnd: 0n,
        shippingFeeVnd: 0n,
        totalVnd: 0n,
        shippingRateSnapshot: {
          localityId,
          localityCode: 'TEST_ONLY',
          localityName: 'TEST_ONLY',
          catalogVersionId,
          baseFeeVnd: 0n,
          groupSurchargeVnd: 0n,
          totalShippingFeeVnd: 0n,
          rateRevision: 0,
          groupRevisions: [],
          assignmentRevisions: [],
        },
        status: 'PENDING_PAYMENT',
        createdAt: now,
        paymentExpiresAt: new Date(now.getTime() + 5 * 60 * 1000),
        statusHistory: [{ status: 'PENDING_PAYMENT', at: now, actorId: customerId, reason: null }],
        version: 0,
      };

      await assert.rejects(new Order({ ...orderInput, orderCode: '' }).validate());
      await assert.rejects(new Order({ ...orderInput, items: [] }).validate());
      await assert.rejects(
        new Order({
          ...orderInput,
          items: [{ ...orderInput.items[0], quantity: 0n }],
        }).validate(),
      );
      await assert.rejects(
        new Order({
          ...orderInput,
          items: [{ ...orderInput.items[0], unitPriceVnd: 9_223_372_036_854_775_808n }],
        }).validate(),
      );
      await assert.rejects(
        new Order({
          ...orderInput,
          items: [{ ...orderInput.items[0], lineTotalVnd: 1n }],
          subtotalVnd: 1n,
          totalVnd: 1n,
        }).validate(),
      );

      const order = await Order.create(orderInput);
      await assert.rejects(
        Order.create(orderInput),
        (error: unknown) =>
          typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
      );
      await assert.rejects(
        Order.create({
          ...orderInput,
          orderCode: 'TEST-ORDER-SCHEMA-002',
        }),
        (error: unknown) =>
          typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
      );

      const orderItemId = order.items[0]._id;
      const reservation = {
        orderId: order._id,
        orderItemId,
        variantId,
        quantity: 1n,
        status: 'HELD',
        expiresAt: order.paymentExpiresAt,
      };
      await InventoryReservation.create(reservation);
      await assert.rejects(
        InventoryReservation.create(reservation),
        (error: unknown) =>
          typeof error === 'object' && error !== null && 'code' in error && error.code === 11000,
      );

      const cod = new Order({
        ...orderInput,
        orderCode: 'TEST-COD-SCHEMA',
        idempotencyKey: 'test-cod-schema',
        deadlinePolicyVersion: 'COD_V1',
        paymentExpiresAt: undefined,
        status: 'CONFIRMED',
        statusHistory: [{ status: 'CONFIRMED', at: now, actorId: customerId, reason: 'COD_PLACED' }],
      });
      await cod.validate();
      assert.equal(cod.paymentExpiresAt, undefined);
      assert.equal(cod.paymentDueAt, undefined);
      assert.equal(cod.verificationEndsAt, undefined);
      await assert.rejects(
        new Order({
          ...orderInput,
          orderCode: 'TEST-COD-WRONG-EXPIRY',
          idempotencyKey: 'test-cod-wrong',
          deadlinePolicyVersion: 'COD_V1',
          status: 'CONFIRMED',
        }).validate(),
      );
      await assert.rejects(
        new Order({
          ...orderInput,
          orderCode: 'TEST-COD-PENDING',
          idempotencyKey: 'test-cod-pending',
          deadlinePolicyVersion: 'COD_V1',
          paymentExpiresAt: undefined,
        }).validate(),
      );
      const codReservation = new InventoryReservation({
        orderId: cod._id,
        orderItemId: cod.items[0]._id,
        variantId,
        quantity: 1n,
        status: 'ALLOCATED',
        deadlinePolicyVersion: 'COD_V1',
      });
      await codReservation.validate();
      assert.equal(codReservation.expiresAt, undefined);
      await assert.rejects(
        new InventoryReservation({
          orderId: cod._id,
          orderItemId: cod.items[0]._id,
          variantId,
          quantity: 1n,
          status: 'HELD',
          deadlinePolicyVersion: 'COD_V1',
        }).validate(),
      );
      const codPayment = new Payment({
        orderId: cod._id,
        customerId,
        deadlinePolicyVersion: 'COD_V1',
        method: 'COD',
        status: 'UNPAID',
        amountDueVnd: 0n,
        verifiedReceivedAmountVnd: 0n,
      });
      await codPayment.validate();
      assert.equal(codPayment.paymentDueAt, undefined);
      await assert.rejects(
        new Payment({
          orderId: cod._id,
          customerId,
          deadlinePolicyVersion: 'COD_V1',
          method: 'COD',
          status: 'UNPAID',
          amountDueVnd: 0n,
          paymentDueAt: now,
        }).validate(),
      );
      await assert.rejects(
        new Payment({
          orderId: cod._id,
          customerId,
          deadlinePolicyVersion: '008_V1',
          method: 'COD',
          status: 'UNPAID',
          amountDueVnd: 0n,
          paymentDueAt: now,
          verificationEndsAt: new Date(now.getTime() + 300_000),
        }).validate(),
      );
      await assert.rejects(
        new Payment({
          orderId: cod._id,
          customerId,
          deadlinePolicyVersion: 'COD_V1',
          method: 'COD',
          providerId: 'LOCAL_SIMULATOR',
          status: 'UNPAID',
          amountDueVnd: 0n,
        }).validate(),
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

test('checkout fixtures seed only TEST_ONLY catalogue, order and reservation data after the checkout guard', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const actorId = new mongoose.Types.ObjectId();
      const customerId = new mongoose.Types.ObjectId();
      const variantId = new mongoose.Types.ObjectId();
      const shipping = await seedTestOnlyShippingFixture({ actorId: String(actorId) });
      assert.equal(
        await LocalityCatalogVersion.countDocuments({ status: 'CURRENT', sourcePublisher: 'TEST_ONLY' }),
        1,
      );

      const created = await seedTestOnlyOrder({
        customerId: String(customerId),
        orderCode: 'FIXTURE-001',
        idempotencyKey: 'FIXTURE-001',
        items: [
          {
            variantId: String(variantId),
            sku: 'CHAIR-001',
            productName: 'Ghế fixture',
            unitPriceVnd: 10n,
            quantity: 2n,
            groupCode: 'GROUP-001',
            groupName: 'Group test',
            perUnitSurchargeVnd: 5n,
          },
        ],
        shippingAddress: {
          recipientName: 'Khách fixture',
          phone: '0000000000',
          streetAddress: 'Địa chỉ fixture',
          localityId: shipping.localityId,
          catalogVersionId: shipping.catalogVersionId,
        },
        subtotalVnd: 20n,
        baseFeeVnd: 100n,
        groupSurchargeVnd: 10n,
      });
      const fixtureOrder = await Order.findById(created.orderId).lean();
      assert.ok(fixtureOrder?.orderCode.startsWith('TEST_ONLY-'));
      assert.ok(fixtureOrder?.items[0]?.sku.startsWith('TEST_ONLY-'));
      assert.equal(
        await InventoryReservation.countDocuments({ orderId: created.orderId, status: 'HELD' }),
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

test('legacy 007 expiry is preserved while 008_V1 order and reservation persist fixed 15+5 deadlines', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const customerId = new mongoose.Types.ObjectId();
      const actorId = new mongoose.Types.ObjectId();
      const shipping = await seedTestOnlyShippingFixture({ actorId: String(actorId) });
      const variantId = new mongoose.Types.ObjectId();
      const createdAt = new Date('2026-11-02T12:00:00.000Z');
      const fixtureBase = {
        customerId: String(customerId),
        items: [
          {
            variantId: String(variantId),
            sku: 'POLICY-001',
            productName: 'Ghế policy fixture',
            unitPriceVnd: 100n,
            quantity: 1n,
          },
        ],
        shippingAddress: {
          recipientName: 'Khách policy fixture',
          phone: '0000000000',
          streetAddress: 'TEST_ONLY',
          localityId: shipping.localityId,
          catalogVersionId: shipping.catalogVersionId,
        },
        subtotalVnd: 100n,
        baseFeeVnd: 0n,
        groupSurchargeVnd: 0n,
        now: createdAt,
      };

      const legacy = await seedTestOnlyOrder({
        ...fixtureBase,
        orderCode: 'POLICY-LEGACY',
        idempotencyKey: 'POLICY-LEGACY',
      });
      const legacyOrder = await Order.findById(legacy.orderId).lean();
      const legacyReservation = await InventoryReservation.findOne({ orderId: legacy.orderId }).lean();
      assert.equal(legacyOrder?.deadlinePolicyVersion, undefined);
      assert.equal(legacyOrder?.paymentExpiresAt.toISOString(), '2026-11-02T12:05:00.000Z');
      assert.equal(legacyReservation?.expiresAt.toISOString(), '2026-11-02T12:05:00.000Z');

      const paymentDueAt = new Date('2026-11-02T12:15:00.000Z');
      const verificationEndsAt = new Date('2026-11-02T12:20:00.000Z');
      const v1Attempt = await seedTestOnlyOrder({
        ...fixtureBase,
        orderCode: 'POLICY-V1',
        idempotencyKey: 'POLICY-V1',
        deadlinePolicyVersion: '008_V1',
        paymentDueAt,
        verificationEndsAt,
      }).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      assert.ok(
        'value' in v1Attempt,
        '008_V1 order creation must accept its fixed deadline fields without requiring legacy paymentExpiresAt.',
      );
      const v1 = v1Attempt.value;
      const v1Order = await Order.findById(v1.orderId).lean();
      const v1Reservation = await InventoryReservation.findOne({ orderId: v1.orderId }).lean();
      assert.equal(v1Order?.deadlinePolicyVersion, '008_V1');
      assert.equal(v1Order?.paymentDueAt.toISOString(), paymentDueAt.toISOString());
      assert.equal(v1Order?.verificationEndsAt.toISOString(), verificationEndsAt.toISOString());
      assert.equal(v1Order?.paymentExpiresAt, undefined);
      assert.equal(v1Reservation?.expiresAt.toISOString(), verificationEndsAt.toISOString());
    } finally {
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});
