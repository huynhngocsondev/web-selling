import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Types } from 'mongoose';

const checkoutApi = await import('../helpers/checkout-api.js');
const User = (await import('../../src/models/User.js')).default;
const Order = (await import('../../src/models/Order.js')).default;
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const PaymentEvent = (await import('../../src/models/PaymentEvent.js')).default;
const RefundCase = (await import('../../src/models/RefundCase.js')).default;
const Product = (await import('../../src/models/Product.js')).default;
const Variant = (await import('../../src/models/Variant.js')).default;
const Category = (await import('../../src/models/Category.js')).default;
const InventoryBalance = (await import('../../src/models/InventoryBalance.js')).default;
const InventoryMovement = (await import('../../src/models/InventoryMovement.js')).default;
const InventoryReservation = (await import('../../src/models/InventoryReservation.js')).default;
const ShippingRate = (await import('../../src/models/ShippingRate.js')).default;
const ShippingGroup = (await import('../../src/models/ShippingGroup.js')).default;
const { seedTestOnlyShippingFixture } = await import('../helpers/checkout-fixtures.js');
const { getAdminOrder } = await import('../../src/orders/order-query-service.js');
const { getAdminPayment, getAdminRefund } = await import('../../src/payments/payment-admin-service.js');
const { transitionAdminOrder } = await import('../../src/orders/order-admin-service.js');
const { cancelCustomerOrder, expirePendingOrder } = await import('../../src/orders/order-expiry-service.js');
const { recordRefundTransfer } = await import('../../src/payments/refund-service.js');
const { reconcilePaymentReceipts } = await import('../../src/payments/payment-reconciliation-service.js');

const ORDER_CODES = [
  'DEMO-ADMIN-PENDING-01',
  'DEMO-ADMIN-PAID-01',
  'DEMO-ADMIN-LATE-PENDING-01',
  'DEMO-ADMIN-LATE-PARTIAL-01',
  'DEMO-ADMIN-LATE-FULL-01',
];

test('Admin financial sample CLI dry-runs, seeds linked read-only fixtures, and replays without touching inventory or shipping', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const admin = await checkoutApi.createCheckoutUser('ADMIN');
    const shippingBefore = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
    const uri = process.env.MONGODB_TEST_URI!;
    const seedEnv = {
      ...process.env,
      NODE_ENV: 'test',
      MONGODB_URI: uri,
      AUTH_TEST_DATABASE: process.env.AUTH_TEST_DATABASE!,
      ADMIN_FINANCIAL_DEMO_SEED_ADMIN_ID: String(admin._id),
      LOCAL_PAYMENT_SIMULATOR_ENABLED: 'false',
    };
    const run = (mode: '--dry-run' | '--apply') =>
      spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/admin-financial-demo-seed.ts', mode], {
        cwd: resolve(process.cwd()),
        env: seedEnv,
        encoding: 'utf8',
        timeout: 60_000,
      });
    const snapshotCounts = async () => ({
      users: await User.countDocuments(),
      categories: await Category.countDocuments(),
      products: await Product.countDocuments(),
      variants: await Variant.countDocuments(),
      orders: await Order.countDocuments(),
      payments: await Payment.countDocuments(),
      attempts: await PaymentAttempt.countDocuments(),
      events: await PaymentEvent.countDocuments(),
      refunds: await RefundCase.countDocuments(),
      balances: await InventoryBalance.countDocuments(),
      movements: await InventoryMovement.countDocuments(),
      reservations: await InventoryReservation.countDocuments(),
      rates: await ShippingRate.countDocuments(),
      groups: await ShippingGroup.countDocuments(),
    });
    const beforeDryRun = await snapshotCounts();
    const dryRun = run('--dry-run');
    assert.equal(dryRun.status, 0, dryRun.stderr || dryRun.stdout);
    assert.match(dryRun.stdout, /"result":"DRY_RUN"/);
    assert.match(dryRun.stdout, /"database":"webselling_auth_checkout_/);
    assert.doesNotMatch(dryRun.stdout, /mongodb(?:\+srv)?:\/\//i);
    assert.deepEqual(
      await snapshotCounts(),
      beforeDryRun,
      'dry-run must not write any fixture or stock/config record',
    );

    const applied = run('--apply');
    assert.equal(applied.status, 0, applied.stderr || applied.stdout);
    assert.match(applied.stdout, /"result":"CREATED"/);
    assert.doesNotMatch(applied.stdout, /mongodb(?:\+srv)?:\/\//i);
    const orders = await Order.find({ orderCode: { $in: ORDER_CODES } })
      .sort({ orderCode: 1 })
      .lean()
      .exec();
    assert.equal(orders.length, 5);
    assert.deepEqual(orders.map((order) => order.status).sort(), [
      'CANCELLED',
      'CANCELLED',
      'CANCELLED',
      'PENDING_PAYMENT',
      'PROCESSING',
    ]);
    assert.ok(orders.every((order) => order.demoOnly === true && order.simulationProviderId == null));
    const orderIds = orders.map((order) => order._id);
    const payments = await Payment.find({ orderId: { $in: orderIds } })
      .lean()
      .exec();
    const attempts = await PaymentAttempt.find({ orderId: { $in: orderIds } })
      .lean()
      .exec();
    const receipts = await PaymentEvent.find({ orderId: { $in: orderIds }, eventKind: 'VERIFIED_RECEIPT' })
      .lean()
      .exec();
    const refunds = await RefundCase.find({ orderId: { $in: orderIds } })
      .lean()
      .exec();
    const refundEvents = await PaymentEvent.find({
      orderId: { $in: orderIds },
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
    })
      .lean()
      .exec();
    assert.equal(payments.length, 5);
    assert.equal(attempts.length, 5);
    assert.equal(receipts.length, 4);
    assert.equal(refunds.length, 3);
    assert.equal(refundEvents.length, 2);
    assert.ok(
      payments.every(
        (payment) =>
          payment.demoOnly &&
          payment.method === 'ADMIN_DEMO_FIXTURE' &&
          payment.providerId === 'ADMIN_DEMO_FIXTURE',
      ),
    );
    assert.ok(
      attempts.every(
        (attempt) =>
          attempt.demoOnly &&
          attempt.method === 'ADMIN_DEMO_FIXTURE' &&
          attempt.providerId === 'ADMIN_DEMO_FIXTURE',
      ),
    );
    assert.ok(
      receipts.every(
        (event) =>
          event.demoOnly && event.provider === 'ADMIN_DEMO_FIXTURE' && event.source === 'ADMIN_DEMO_SEED',
      ),
    );
    assert.ok(
      refunds.every(
        (refund) =>
          refund.demoOnly &&
          String(refund.targetAmountVnd) === '1940000' &&
          BigInt(String(refund.targetAmountVnd)) - BigInt(String(refund.amountRefundedVnd)) >= 0n,
      ),
    );
    assert.deepEqual(refunds.map((refund) => refund.status).sort(), [
      'PARTIALLY_REFUNDED',
      'PENDING_REVIEW',
      'REFUNDED',
    ]);
    assert.ok(
      refundEvents.every(
        (event) =>
          event.demoOnly &&
          event.source === 'ADMIN_DEMO_SEED' &&
          event.provider === 'ADMIN_DEMO_FIXTURE' &&
          event.actorId == null &&
          event.verifiedAt == null,
      ),
    );
    const pending = orders.find((order) => order.status === 'PENDING_PAYMENT');
    const paid = orders.find((order) => order.orderCode === 'DEMO-ADMIN-PAID-01');
    const lateOrders = orders.filter((order) => order.status === 'CANCELLED');
    assert.ok(pending && paid && lateOrders.length === 3);
    assert.equal(
      String((await Payment.findOne({ orderId: pending._id }).lean().exec())?.verifiedReceivedAmountVnd),
      '0',
    );
    assert.equal(
      String((await Payment.findOne({ orderId: paid._id }).lean().exec())?.verifiedReceivedAmountVnd),
      '1940000',
    );
    for (const order of lateOrders) {
      const event = receipts.find((receipt) => String(receipt.orderId) === String(order._id));
      assert.ok(event);
      assert.equal(event.claimState, 'RECONCILIATION');
      assert.equal(event.receivedAt?.getTime(), order.paymentDueAt?.getTime());
    }

    const partial = refunds.find((refund) => refund.status === 'PARTIALLY_REFUNDED');
    const full = refunds.find((refund) => refund.status === 'REFUNDED');
    assert.ok(partial && full);
    assert.equal(String(partial.amountRefundedVnd), '970000');
    assert.equal(String(partial.targetAmountVnd - partial.amountRefundedVnd), '970000');
    assert.equal(full.refundConfirmedBy, null);
    assert.equal(full.refundedAt, null);
    const orderDto = await getAdminOrder(String(partial.orderId));
    const paymentDto = await getAdminPayment(String(partial.paymentId));
    const refundDto = await getAdminRefund(String(partial._id));
    assert.equal(orderDto.demoOnly, true);
    assert.equal(orderDto.status, 'CANCELLED');
    assert.equal(orderDto.paymentSummary?.demoOnly, true);
    assert.equal(orderDto.paymentSummary?.receipts[0]?.claimState, 'RECONCILIATION');
    assert.equal(paymentDto.method, 'ADMIN_DEMO_FIXTURE');
    assert.equal(paymentDto.demoOnly, true);
    assert.equal(refundDto.demoOnly, true);
    assert.equal(refundDto.transfers[0]?.demoOnly, true);
    assert.equal(refundDto.order.status, 'CANCELLED');

    const balanceBeforeReplay = await InventoryBalance.findOne({
      variantId: (await Variant.findOne({ sku: 'DEMO-ADMIN-FINANCIAL-001-V1' }).lean().exec())?._id,
    })
      .lean()
      .exec();
    assert.equal(balanceBeforeReplay, null, 'sample-only SKU has no stock balance');
    const countsBeforeReplay = await snapshotCounts();
    const replay = run('--apply');
    assert.equal(replay.status, 0, replay.stderr || replay.stdout);
    assert.match(replay.stdout, /"result":"VERIFIED"/);
    assert.deepEqual(await snapshotCounts(), countsBeforeReplay);
    assert.equal(await InventoryBalance.countDocuments(), beforeDryRun.balances);
    assert.equal(await InventoryMovement.countDocuments(), beforeDryRun.movements);
    assert.equal(await InventoryReservation.countDocuments(), beforeDryRun.reservations);
    assert.equal(await ShippingRate.countDocuments(), beforeDryRun.rates);
    assert.equal(await ShippingGroup.countDocuments(), beforeDryRun.groups);

    const sampleVariant = await Variant.findOne({ sku: 'DEMO-ADMIN-FINANCIAL-001-V1' }).lean().exec();
    assert.ok(sampleVariant);
    await InventoryBalance.create({
      variantId: sampleVariant._id,
      onHand: 0n,
      reserved: 0n,
      openingStatus: 'OPENING_PENDING',
    });
    const initializedBalanceReplay = run('--dry-run');
    assert.equal(
      initializedBalanceReplay.status,
      0,
      initializedBalanceReplay.stderr || initializedBalanceReplay.stdout,
    );
    assert.match(initializedBalanceReplay.stdout, /"operation":"KEEP"/);
    await InventoryBalance.updateOne(
      { variantId: sampleVariant._id },
      { $set: { openingStatus: 'OPENING_RECORDED' } },
    );
    const stockConflict = run('--dry-run');
    assert.notEqual(stockConflict.status, 0, 'recorded stock must fail closed');
    await InventoryBalance.updateOne(
      { variantId: sampleVariant._id },
      { $set: { openingStatus: 'OPENING_PENDING' } },
    );

    const sampleCustomer = await User.findOne({ email: 'admin-financial-sample-customer@furniture.local' })
      .lean()
      .exec();
    assert.ok(sampleCustomer);
    await assert.rejects(
      cancelCustomerOrder(String(sampleCustomer._id), String(pending._id), pending.version),
      { code: 'ORDER_DEMO_ONLY' },
    );
    assert.equal(
      await expirePendingOrder(String(pending._id), new Date(pending.verificationEndsAt!.getTime() + 1)),
      false,
    );
    await assert.rejects(
      transitionAdminOrder(String(admin._id), String(paid._id), paid.version, 'SHIPPING'),
      { code: 'ORDER_DEMO_ONLY' },
    );
    await assert.rejects(
      recordRefundTransfer({
        refundCaseId: String(partial._id),
        adminId: String(admin._id),
        amountVnd: 1n,
        refundMethod: 'CASH',
        evidenceIds: [new mongoose.Types.ObjectId().toString()],
        idempotencyKey: 'DEMO_ONLY_ATTEMPT_01',
        expectedVersion: partial.version,
        now: new Date(),
        actualTransferConfirmed: true,
      }),
      { code: 'REFUND_DEMO_ONLY' },
    );
    await assert.rejects(
      reconcilePaymentReceipts({
        orderId: String(partial.orderId),
        paymentId: String(partial.paymentId),
        adminId: String(admin._id),
        receiptEventIds: [String(partial.receiptEventIds[0])],
        configuredAccountScope: 'ADMIN_DEMO_FIXTURE',
        expectedOrderVersion: orders.find((order) => String(order._id) === String(partial.orderId))!.version,
        expectedPaymentVersion: payments.find((payment) => String(payment._id) === String(partial.paymentId))!
          .version,
        now: new Date(),
      }),
      { code: 'PAYMENT_DEMO_ONLY' },
    );
    assert.equal(
      String((await ShippingRate.findById(shippingBefore.shippingRateId).lean().exec())?.baseFeeVnd),
      '100000',
    );

    await Order.collection.updateOne({ _id: pending._id }, { $set: { demoOnly: false } });
    const beforeConflictRun = await snapshotCounts();
    const conflict = run('--dry-run');
    assert.notEqual(conflict.status, 0);
    assert.match(conflict.stderr, /không khớp|conflict/i);
    assert.deepEqual(await snapshotCounts(), beforeConflictRun);
    assert.equal(
      (await Order.findById(pending._id).lean().exec())?.demoOnly,
      false,
      'conflicting user/test state must not be overwritten',
    );
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});
