import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import {
  cancelCustomerOrder,
  expireDueOrdersForOwner,
  expirePendingOrder,
  runOrderExpiryBatch,
} from '../../src/orders/order-expiry-service.js';
import { listCustomerOrders } from '../../src/orders/order-query-service.js';
import { initializeOrderReadiness } from '../../src/orders/readiness.js';
import {
  isOrderExpiryWorkerRunning,
  startOrderExpiryWorker,
  stopOrderExpiryWorker,
} from '../../src/orders/order-expiry-worker.js';
import { dropCheckoutTestDatabase, withCheckoutTestMongo } from '../helpers/checkout-mongo.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';

async function seedDuePendingOrder(
  actorId: string,
  seed: string,
  shippingFixture?: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>,
) {
  const shipping = shippingFixture ?? (await seedTestOnlyShippingFixture({ actorId }));
  const variantId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const createdAt = new Date(Date.now() - 10 * 60 * 1000);
  const order = await seedTestOnlyOrder({
    customerId: String(customerId),
    orderCode: seed,
    idempotencyKey: seed,
    status: 'PENDING_PAYMENT',
    now: createdAt,
    items: [
      {
        variantId: String(variantId),
        sku: seed,
        productName: 'ghế fixture',
        unitPriceVnd: 100n,
        quantity: 2n,
      },
    ],
    shippingAddress: {
      recipientName: 'khách fixture',
      phone: '0000000000',
      streetAddress: 'địa chỉ fixture',
      localityId: shipping.localityId,
      catalogVersionId: shipping.catalogVersionId,
    },
    subtotalVnd: 200n,
    baseFeeVnd: 100n,
    groupSurchargeVnd: 0n,
  });
  await InventoryBalance.create({ variantId, onHand: 10n, reserved: 2n, openingStatus: 'OPENING_RECORDED' });
  return {
    ...order,
    variantId,
    customerId,
    createdAt,
    now: new Date(createdAt.getTime() + 5 * 60 * 1000),
    shipping,
  };
}

test('expiry batch releases a due unpaid hold once and retry/restart does not release twice', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const actorId = new mongoose.Types.ObjectId().toString();
      const fixture = await seedDuePendingOrder(actorId, 'EXPIRY-EXACT-001');
      assert.equal(await runOrderExpiryBatch(fixture.now), 1);
      assert.equal(await runOrderExpiryBatch(fixture.now), 0);
      assert.equal(await expirePendingOrder(fixture.orderId, fixture.now), false);

      const order = await Order.findById(fixture.orderId).lean();
      const reservation = await InventoryReservation.findOne({ orderId: fixture.orderId }).lean();
      const balance = await InventoryBalance.findOne({ variantId: fixture.variantId }).lean();
      assert.equal(order?.status, 'CANCELLED');
      assert.equal(order?.cancelReason, 'EXPIRED');
      assert.equal(reservation?.status, 'RELEASED');
      assert.equal(balance?.onHand, 10);
      assert.equal(balance?.reserved, 0);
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

test('partial-line release failure rolls back every ledger write and a corrected retry releases once', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const actorId = new mongoose.Types.ObjectId().toString();
      const shipping = await seedTestOnlyShippingFixture({ actorId });
      const firstVariantId = new mongoose.Types.ObjectId();
      const secondVariantId = new mongoose.Types.ObjectId();
      const createdAt = new Date(Date.now() - 10 * 60_000);
      const fixture = await seedTestOnlyOrder({
        customerId: new mongoose.Types.ObjectId().toString(),
        orderCode: 'EXPIRY-ROLLBACK-001',
        idempotencyKey: 'EXPIRY-ROLLBACK-001',
        now: createdAt,
        items: [
          {
            variantId: String(firstVariantId),
            sku: 'EXPIRY-ROLLBACK-1',
            productName: 'Ghế 1',
            unitPriceVnd: 100n,
            quantity: 2n,
          },
          {
            variantId: String(secondVariantId),
            sku: 'EXPIRY-ROLLBACK-2',
            productName: 'Ghế 2',
            unitPriceVnd: 100n,
            quantity: 2n,
          },
        ],
        shippingAddress: {
          recipientName: 'khách fixture',
          phone: '0000000000',
          streetAddress: 'địa chỉ fixture',
          localityId: shipping.localityId,
          catalogVersionId: shipping.catalogVersionId,
        },
        subtotalVnd: 400n,
        baseFeeVnd: 0n,
        groupSurchargeVnd: 0n,
      });
      const now = new Date(createdAt.getTime() + 5 * 60_000);
      await InventoryBalance.create([
        { variantId: firstVariantId, onHand: 10n, reserved: 2n, openingStatus: 'OPENING_RECORDED' },
        { variantId: secondVariantId, onHand: 10n, reserved: 0n, openingStatus: 'OPENING_RECORDED' },
      ]);

      await assert.rejects(expirePendingOrder(fixture.orderId, now), {
        status: 409,
        code: 'INVENTORY_CHANGED',
      });
      assert.equal((await Order.findById(fixture.orderId).lean())?.status, 'PENDING_PAYMENT');
      assert.deepEqual(
        (await InventoryReservation.find({ orderId: fixture.orderId }).sort({ variantId: 1 }).lean()).map(
          (row) => row.status,
        ),
        ['HELD', 'HELD'],
      );
      assert.equal((await InventoryBalance.findOne({ variantId: firstVariantId }).lean())?.reserved, 2);
      assert.equal(
        await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'RESERVATION_RELEASE' }),
        0,
      );

      await InventoryBalance.updateOne({ variantId: secondVariantId }, { $set: { reserved: 2n } });
      assert.equal(await expirePendingOrder(fixture.orderId, now), true);
      assert.equal(await expirePendingOrder(fixture.orderId, now), false);
      assert.equal((await Order.findById(fixture.orderId).lean())?.status, 'CANCELLED');
      assert.equal(
        await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'RELEASED' }),
        2,
      );
      assert.equal(
        await InventoryBalance.countDocuments({
          variantId: { $in: [firstVariantId, secondVariantId] },
          reserved: 0n,
        }),
        2,
      );
      assert.equal(
        await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'RESERVATION_RELEASE' }),
        2,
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

test('competing expiry workers commit one cancellation/release; paid-confirmed order is ignored', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const actorId = new mongoose.Types.ObjectId().toString();
      const fixture = await seedDuePendingOrder(actorId, 'EXPIRY-RACE-001');
      const paidFixture = await seedTestOnlyOrder({
        customerId: String(fixture.customerId),
        orderCode: 'EXPIRY-PAID-IGNORED',
        idempotencyKey: 'EXPIRY-PAID-IGNORED',
        status: 'CONFIRMED',
        reservationStatus: 'ALLOCATED',
        now: fixture.createdAt,
        items: [
          {
            variantId: String(new mongoose.Types.ObjectId()),
            sku: 'PAID-IGNORED',
            productName: 'ghế fixture',
            unitPriceVnd: 100n,
            quantity: 1n,
          },
        ],
        shippingAddress: {
          recipientName: 'khách fixture',
          phone: '0000000000',
          streetAddress: 'địa chỉ fixture',
          localityId: fixture.shipping.localityId,
          catalogVersionId: fixture.shipping.catalogVersionId,
        },
        subtotalVnd: 100n,
        baseFeeVnd: 0n,
        groupSurchargeVnd: 0n,
      });

      const outcomes = await Promise.all([
        expirePendingOrder(fixture.orderId, fixture.now),
        expirePendingOrder(fixture.orderId, fixture.now),
      ]);
      assert.equal(outcomes.filter(Boolean).length, 1);
      assert.equal(
        await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'RESERVATION_RELEASE' }),
        1,
      );
      assert.equal((await Order.findById(paidFixture.orderId).lean())?.status, 'CONFIRMED');
      assert.equal(
        (await InventoryReservation.findOne({ orderId: paidFixture.orderId }).lean())?.status,
        'ALLOCATED',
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

test('customer cancel racing expiry and an order-list request release due holds exactly once', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    try {
      const actorId = new mongoose.Types.ObjectId().toString();
      const shipping = await seedTestOnlyShippingFixture({ actorId });
      const racing = await seedDuePendingOrder(actorId, 'EXPIRY-CANCEL-RACE-001', shipping);
      const [cancelOutcome, expiryOutcome] = await Promise.all([
        cancelCustomerOrder(String(racing.customerId), racing.orderId, 0, racing.now),
        expirePendingOrder(racing.orderId, racing.now),
      ]);
      assert.equal(cancelOutcome.status, 'CANCELLED');
      assert.ok(cancelOutcome.reason === 'EXPIRED' || cancelOutcome.reason === 'CUSTOMER_REQUEST');
      assert.ok(typeof expiryOutcome === 'boolean');
      assert.equal((await Order.findById(racing.orderId).lean())?.status, 'CANCELLED');
      assert.equal(
        (await InventoryReservation.findOne({ orderId: racing.orderId }).lean())?.status,
        'RELEASED',
      );
      assert.equal(
        await InventoryMovement.countDocuments({ referenceId: racing.orderId, kind: 'RESERVATION_RELEASE' }),
        1,
      );
      assert.equal((await InventoryBalance.findOne({ variantId: racing.variantId }).lean())?.onHand, 10);
      assert.equal((await InventoryBalance.findOne({ variantId: racing.variantId }).lean())?.reserved, 0);

      const requestTriggered = await seedDuePendingOrder(actorId, 'EXPIRY-READ-TRIGGER-001', shipping);
      const readResult = await listCustomerOrders(String(requestTriggered.customerId));
      assert.equal(
        readResult.orders.some(
          (order) => order.id === requestTriggered.orderId && order.status === 'CANCELLED',
        ),
        true,
      );
      assert.equal((await Order.findById(requestTriggered.orderId).lean())?.cancelReason, 'EXPIRED');
      assert.equal(
        (await InventoryReservation.findOne({ orderId: requestTriggered.orderId }).lean())?.status,
        'RELEASED',
      );
      assert.equal(
        await InventoryMovement.countDocuments({
          referenceId: requestTriggered.orderId,
          kind: 'RESERVATION_RELEASE',
        }),
        1,
      );
      assert.equal(
        (await InventoryBalance.findOne({ variantId: requestTriggered.variantId }).lean())?.onHand,
        10,
      );
      assert.equal(
        (await InventoryBalance.findOne({ variantId: requestTriggered.variantId }).lean())?.reserved,
        0,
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

test('worker startup catches backlog, shutdown stops polling, and restart catches newly overdue orders', async () => {
  await withCheckoutTestMongo(async (connection, target) => {
    let stopWorker: (() => void) | undefined;
    try {
      const readiness = await initializeOrderReadiness();
      assert.equal(readiness.indexesReady, true);
      assert.equal(readiness.transactionsSupported, true);
      const actorId = new mongoose.Types.ObjectId().toString();
      const backlog = await seedDuePendingOrder(actorId, 'EXPIRY-RESTART-A');

      stopWorker = startOrderExpiryWorker(1_000);
      assert.equal(isOrderExpiryWorkerRunning(), true);
      for (
        let attempt = 0;
        attempt < 40 && (await Order.findById(backlog.orderId).lean())?.status !== 'CANCELLED';
        attempt += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal((await Order.findById(backlog.orderId).lean())?.status, 'CANCELLED');
      stopWorker();
      stopWorker = undefined;
      assert.equal(isOrderExpiryWorkerRunning(), false);

      const restarted = await seedTestOnlyOrder({
        customerId: String(backlog.customerId),
        orderCode: 'EXPIRY-RESTART-B',
        idempotencyKey: 'EXPIRY-RESTART-B',
        status: 'PENDING_PAYMENT',
        now: new Date(Date.now() - 10 * 60 * 1000),
        items: [
          {
            variantId: String(new mongoose.Types.ObjectId()),
            sku: 'EXPIRY-RESTART-B',
            productName: 'Ghế fixture',
            unitPriceVnd: 100n,
            quantity: 1n,
          },
        ],
        shippingAddress: {
          recipientName: 'TEST_ONLY',
          phone: '0000000000',
          streetAddress: 'TEST_ONLY',
          localityId: backlog.shipping.localityId,
          catalogVersionId: backlog.shipping.catalogVersionId,
        },
        subtotalVnd: 100n,
        baseFeeVnd: 100n,
        groupSurchargeVnd: 0n,
      });
      const restartedItem = (await Order.findById(restarted.orderId).lean())!.items[0]!;
      await InventoryReservation.updateOne({ orderId: restarted.orderId }, { $set: { status: 'HELD' } });
      await InventoryBalance.create({
        variantId: restartedItem.variantId,
        onHand: 1n,
        reserved: 1n,
        openingStatus: 'OPENING_RECORDED',
      });
      stopWorker = startOrderExpiryWorker(1_000);
      for (
        let attempt = 0;
        attempt < 40 && (await Order.findById(restarted.orderId).lean())?.status !== 'CANCELLED';
        attempt += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal((await Order.findById(restarted.orderId).lean())?.status, 'CANCELLED');
      assert.equal(
        await InventoryMovement.countDocuments({
          referenceId: restarted.orderId,
          kind: 'RESERVATION_RELEASE',
        }),
        1,
      );
    } finally {
      stopWorker?.();
      try {
        await dropCheckoutTestDatabase(connection, target);
      } finally {
        await mongoose.disconnect();
      }
    }
  });
});
