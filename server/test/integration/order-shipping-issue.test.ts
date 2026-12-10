import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import { createCheckoutUser, startCheckoutApiTest, stopCheckoutApiTest } from '../helpers/checkout-api.js';
import { seedTestOnlyOrder, seedTestOnlyShippingFixture } from '../helpers/checkout-fixtures.js';
import { fulfillOrderToShipping } from '../../src/orders/order-fulfillment-service.js';
import { OrderError } from '../../src/orders/order-errors.js';

after(stopCheckoutApiTest);

let adminId = '';
let customerId = '';
let localityId = '';
let catalogVersionId = '';

before(async () => {
  await startCheckoutApiTest();
  const [admin, customer] = await Promise.all([createCheckoutUser('ADMIN'), createCheckoutUser('CUSTOMER')]);
  adminId = String(admin._id);
  customerId = String(customer._id);
  const shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
  localityId = shipping.localityId;
  catalogVersionId = shipping.catalogVersionId;
});

async function createProcessingFixture(
  seed: string,
  options: {
    deadlineAgo?: boolean;
    badSecondLine?: boolean;
    status?: 'PENDING_PAYMENT' | 'CANCELLED' | 'PROCESSING';
  } = {},
) {
  const firstVariant = new mongoose.Types.ObjectId();
  const secondVariant = new mongoose.Types.ObjectId();
  const now = new Date(Date.now() - (options.deadlineAgo ? 10 * 60 * 1000 : 0));
  const status = options.status ?? 'PROCESSING';
  const order = await seedTestOnlyOrder({
    customerId,
    orderCode: seed,
    idempotencyKey: seed,
    status,
    reservationStatus: status === 'PROCESSING' ? 'ALLOCATED' : 'HELD',
    now,
    items: [
      {
        variantId: String(firstVariant),
        sku: `${seed}-A`,
        productName: 'Ghế A',
        unitPriceVnd: 100n,
        quantity: 2n,
        groupCode: 'A',
        groupName: 'A',
        perUnitSurchargeVnd: 5n,
      },
      {
        variantId: String(secondVariant),
        sku: `${seed}-B`,
        productName: 'Ghế B',
        unitPriceVnd: 200n,
        quantity: 1n,
        groupCode: 'B',
        groupName: 'B',
        perUnitSurchargeVnd: 5n,
      },
    ],
    shippingAddress: {
      recipientName: 'TEST_ONLY',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY',
      localityId,
      catalogVersionId,
    },
    subtotalVnd: 400n,
    baseFeeVnd: 100n,
    groupSurchargeVnd: 15n,
  });
  if (status === 'PROCESSING') {
    await Order.updateOne(
      { _id: order.orderId },
      {
        $set: {
          statusHistory: [
            {
              status: 'PENDING_PAYMENT',
              at: now,
              actorId: new mongoose.Types.ObjectId(customerId),
              reason: 'TEST_ONLY',
            },
            {
              status: 'CONFIRMED',
              at: now,
              actorId: new mongoose.Types.ObjectId(adminId),
              reason: 'TEST_ONLY_PAYMENT_CONFIRMED',
            },
            {
              status: 'PROCESSING',
              at: now,
              actorId: new mongoose.Types.ObjectId(adminId),
              reason: 'TEST_ONLY',
            },
          ],
        },
      },
    );
  }
  await InventoryBalance.create(
    [
      { variantId: firstVariant, onHand: 2n, reserved: 2n, openingStatus: 'OPENING_RECORDED' },
      {
        variantId: secondVariant,
        onHand: options.badSecondLine ? 0n : 1n,
        reserved: options.badSecondLine ? 0n : 1n,
        openingStatus: 'OPENING_RECORDED',
      },
    ],
    { ordered: true },
  );
  return { ...order, firstVariant, secondVariant };
}

test('eligible payment-confirmed PROCESSING order ships atomically once; retry returns existing issue', async () => {
  const fixture = await createProcessingFixture('D06-SUCCESS-001', { deadlineAgo: true });
  const first = await fulfillOrderToShipping(adminId, fixture.orderId, 0);
  assert.equal(first.status, 'SHIPPING');
  assert.equal(first.issue.status, 'POSTED');
  assert.equal(first.issue.lineCount, 2);
  assert.equal(await Order.findById(fixture.orderId).then((order) => order?.status), 'SHIPPING');
  assert.equal(await InventoryIssue.countDocuments({ orderId: fixture.orderId, status: 'POSTED' }), 1);
  assert.equal(
    await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'CONSUMED' }),
    2,
  );
  assert.equal(await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'ISSUE' }), 2);
  assert.equal((await InventoryBalance.findOne({ variantId: fixture.firstVariant }).lean())?.onHand, 0);
  assert.equal((await InventoryBalance.findOne({ variantId: fixture.firstVariant }).lean())?.reserved, 0);

  const counts = {
    issues: await InventoryIssue.countDocuments({ orderId: fixture.orderId }),
    movements: await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'ISSUE' }),
    reservations: await InventoryReservation.countDocuments({ orderId: fixture.orderId, status: 'CONSUMED' }),
  };
  const retry = await fulfillOrderToShipping(adminId, fixture.orderId, 0);
  assert.equal(retry.issue.id, first.issue.id);
  assert.deepEqual(
    {
      issues: await InventoryIssue.countDocuments({ orderId: fixture.orderId }),
      movements: await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'ISSUE' }),
      reservations: await InventoryReservation.countDocuments({
        orderId: fixture.orderId,
        status: 'CONSUMED',
      }),
    },
    counts,
  );
});

test('ineligible status and later-line conflict leave order, issue, movements, reservations and balances unchanged', async () => {
  const ineligible = await createProcessingFixture('D06-PENDING-001', { status: 'PENDING_PAYMENT' });
  const invalidBefore = {
    order: await Order.findById(ineligible.orderId).lean(),
    balances: await InventoryBalance.find({
      variantId: { $in: [ineligible.firstVariant, ineligible.secondVariant] },
    })
      .sort({ variantId: 1 })
      .lean(),
  };
  await assert.rejects(fulfillOrderToShipping(adminId, ineligible.orderId, 0), OrderError);
  assert.equal(await InventoryIssue.countDocuments({ orderId: ineligible.orderId }), 0);
  assert.deepEqual(await Order.findById(ineligible.orderId).lean(), invalidBefore.order);
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: [ineligible.firstVariant, ineligible.secondVariant] } })
      .sort({ variantId: 1 })
      .lean(),
    invalidBefore.balances,
  );

  for (const [label, options] of [
    ['cancelled', { status: 'CANCELLED' as const }],
    ['expired-unpaid', { status: 'PENDING_PAYMENT' as const, deadlineAgo: true }],
  ] as const) {
    const ineligibleState = await createProcessingFixture(`D06-${label.toUpperCase()}`, options);
    const orderBefore = await Order.findById(ineligibleState.orderId).lean();
    const balancesBefore = await InventoryBalance.find({
      variantId: { $in: [ineligibleState.firstVariant, ineligibleState.secondVariant] },
    })
      .sort({ variantId: 1 })
      .lean();
    const reservationsBefore = await InventoryReservation.find({ orderId: ineligibleState.orderId })
      .sort({ orderItemId: 1 })
      .lean();
    await assert.rejects(fulfillOrderToShipping(adminId, ineligibleState.orderId, 0), OrderError);
    assert.equal(await InventoryIssue.countDocuments({ orderId: ineligibleState.orderId }), 0);
    assert.equal(
      await InventoryMovement.countDocuments({ referenceId: ineligibleState.orderId, kind: 'ISSUE' }),
      0,
    );
    assert.deepEqual(await Order.findById(ineligibleState.orderId).lean(), orderBefore);
    assert.deepEqual(
      await InventoryBalance.find({
        variantId: { $in: [ineligibleState.firstVariant, ineligibleState.secondVariant] },
      })
        .sort({ variantId: 1 })
        .lean(),
      balancesBefore,
    );
    assert.deepEqual(
      await InventoryReservation.find({ orderId: ineligibleState.orderId }).sort({ orderItemId: 1 }).lean(),
      reservationsBefore,
    );
  }

  const laterConflict = await createProcessingFixture('D06-LATER-FAIL-001', { badSecondLine: true });
  const before = {
    order: await Order.findById(laterConflict.orderId).lean(),
    balances: await InventoryBalance.find({
      variantId: { $in: [laterConflict.firstVariant, laterConflict.secondVariant] },
    })
      .sort({ variantId: 1 })
      .lean(),
    reservations: await InventoryReservation.find({ orderId: laterConflict.orderId })
      .sort({ orderItemId: 1 })
      .lean(),
  };
  await assert.rejects(fulfillOrderToShipping(adminId, laterConflict.orderId, 0), OrderError);
  assert.equal(await InventoryIssue.countDocuments({ orderId: laterConflict.orderId }), 0);
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: laterConflict.orderId, kind: 'ISSUE' }),
    0,
  );
  assert.deepEqual(await Order.findById(laterConflict.orderId).lean(), before.order);
  assert.deepEqual(
    await InventoryBalance.find({
      variantId: { $in: [laterConflict.firstVariant, laterConflict.secondVariant] },
    })
      .sort({ variantId: 1 })
      .lean(),
    before.balances,
  );
  assert.deepEqual(
    await InventoryReservation.find({ orderId: laterConflict.orderId }).sort({ orderItemId: 1 }).lean(),
    before.reservations,
  );
});

test('missing, mismatched, or non-ALLOCATED reservation on any line rejects without stock or issue writes', async () => {
  for (const failure of ['missing', 'mismatch', 'held'] as const) {
    const fixture = await createProcessingFixture(`D06-RES-${failure.toUpperCase()}`);
    const firstReservation = await InventoryReservation.findOne({ orderId: fixture.orderId })
      .sort({ orderItemId: 1 })
      .exec();
    assert.ok(firstReservation);
    if (failure === 'missing') await InventoryReservation.deleteOne({ _id: firstReservation._id });
    if (failure === 'mismatch')
      await InventoryReservation.updateOne({ _id: firstReservation._id }, { $set: { quantity: 9n } });
    if (failure === 'held')
      await InventoryReservation.updateOne({ _id: firstReservation._id }, { $set: { status: 'HELD' } });

    const balancesBefore = await InventoryBalance.find({
      variantId: { $in: [fixture.firstVariant, fixture.secondVariant] },
    })
      .sort({ variantId: 1 })
      .lean();
    const reservationsBefore = await InventoryReservation.find({ orderId: fixture.orderId })
      .sort({ orderItemId: 1 })
      .lean();
    await assert.rejects(fulfillOrderToShipping(adminId, fixture.orderId, 0), OrderError);
    assert.equal((await Order.findById(fixture.orderId).lean())?.status, 'PROCESSING');
    assert.equal(await InventoryIssue.countDocuments({ orderId: fixture.orderId }), 0);
    assert.equal(await InventoryMovement.countDocuments({ referenceId: fixture.orderId, kind: 'ISSUE' }), 0);
    assert.deepEqual(
      await InventoryBalance.find({ variantId: { $in: [fixture.firstVariant, fixture.secondVariant] } })
        .sort({ variantId: 1 })
        .lean(),
      balancesBefore,
    );
    assert.deepEqual(
      await InventoryReservation.find({ orderId: fixture.orderId }).sort({ orderItemId: 1 }).lean(),
      reservationsBefore,
    );
  }
});
