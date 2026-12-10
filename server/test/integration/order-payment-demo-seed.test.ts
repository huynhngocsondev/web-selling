import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Types } from 'mongoose';

const checkoutApi = await import('../helpers/checkout-api.js');
const AdministrativeLocality = (await import('../../src/models/AdministrativeLocality.js')).default;
const Category = (await import('../../src/models/Category.js')).default;
const InventoryBalance = (await import('../../src/models/InventoryBalance.js')).default;
const InventoryMovement = (await import('../../src/models/InventoryMovement.js')).default;
const InventoryReceipt = (await import('../../src/models/InventoryReceipt.js')).default;
const InventoryReservation = (await import('../../src/models/InventoryReservation.js')).default;
const LocalityCatalogVersion = (await import('../../src/models/LocalityCatalogVersion.js')).default;
const Order = (await import('../../src/models/Order.js')).default;
const Payment = (await import('../../src/models/Payment.js')).default;
const PaymentAttempt = (await import('../../src/models/PaymentAttempt.js')).default;
const PaymentEvent = (await import('../../src/models/PaymentEvent.js')).default;
const Product = (await import('../../src/models/Product.js')).default;
const RefundCase = (await import('../../src/models/RefundCase.js')).default;
const ShippingGroup = (await import('../../src/models/ShippingGroup.js')).default;
const ShippingRate = (await import('../../src/models/ShippingRate.js')).default;
const Variant = (await import('../../src/models/Variant.js')).default;
const { DECISION_19_PROVINCE_CATALOGUE } = await import('../../src/shipping/locality-import.js');
const { recordRefundTransfer } = await import('../../src/payments/refund-service.js');
const { getAdminPayment, getAdminRefund } = await import('../../src/payments/payment-admin-service.js');
const { getAdminOrder } = await import('../../src/orders/order-query-service.js');

test('manual payment demo seed targets guarded _test, labels fixtures and is idempotent', async () => {
  await checkoutApi.startCheckoutApiTest();
  try {
    const admin = await checkoutApi.createCheckoutUser('ADMIN');
    const catalogVersionId = new Types.ObjectId();
    await LocalityCatalogVersion.create({
      _id: catalogVersionId,
      sourceUrl: DECISION_19_PROVINCE_CATALOGUE.sourceUrl,
      sourcePublisher: DECISION_19_PROVINCE_CATALOGUE.sourcePublisher,
      sourceDocumentId: DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId,
      sourceVersion: DECISION_19_PROVINCE_CATALOGUE.sourceVersion,
      effectiveDate: DECISION_19_PROVINCE_CATALOGUE.effectiveDate,
      format: DECISION_19_PROVINCE_CATALOGUE.format,
      checksumSha256: 'a'.repeat(64),
      status: 'CURRENT',
      downloadedAt: new Date(),
      importedAt: new Date(),
      importedBy: admin._id,
    });
    await AdministrativeLocality.insertMany(
      Array.from({ length: DECISION_19_PROVINCE_CATALOGUE.expectedProvinceCount }, (_, index) => ({
        catalogVersionId,
        sourceLocalityCode: `TEST_ONLY_${String(index + 1).padStart(2, '0')}`,
        name: `TEST_ONLY demo locality ${String(index + 1).padStart(2, '0')}`,
        level: 'TEST_ONLY',
      })),
    );

    const targetUri = process.env.MONGODB_TEST_URI!;
    const serverDirectory = resolve(process.cwd());
    const childEnvironment = {
      ...process.env,
      NODE_ENV: 'test',
      PAYMENT_DEMO_MONGODB_URI: targetUri,
      MONGODB_URI: targetUri,
      LOCAL_PAYMENT_SIMULATOR_ENABLED: 'true',
      PAYMENT_DEMO_ADMIN_ID: String(admin._id),
      AUTH_TEST_DATABASE: process.env.AUTH_TEST_DATABASE!,
    };
    const runSeed = () =>
      spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/payment-demo-seed.ts', '--apply'], {
        cwd: serverDirectory,
        env: childEnvironment,
        encoding: 'utf8',
        timeout: 60_000,
      });

    const first = runSeed();
    assert.equal(first.status, 0, `first guarded seed failed: ${first.stderr || first.stdout}`);
    assert.match(first.stdout, /"mode":"TEST_ONLY"/);
    assert.match(first.stdout, /"demoOnly":true/);
    assert.doesNotMatch(first.stdout, /mongodb(?:\+srv)?:\/\//i);

    const fixtureOrders = await Order.find({ idempotencyKey: /^payment-demo-admin-ux-v1-/ })
      .sort({ idempotencyKey: 1 })
      .lean()
      .exec();
    assert.equal(fixtureOrders.length, 5);
    assert.deepEqual(fixtureOrders.map((order) => order.status).sort(), [
      'CANCELLED',
      'CANCELLED',
      'CANCELLED',
      'PENDING_PAYMENT',
      'PROCESSING',
    ]);
    assert.ok(
      fixtureOrders.every(
        (order) =>
          order.simulationProviderId === 'LOCAL_SIMULATOR' && order.deadlinePolicyVersion === '008_V1',
      ),
    );
    const orderIds = fixtureOrders.map((order) => order._id);
    const payments = await Payment.find({ orderId: { $in: orderIds } })
      .lean()
      .exec();
    const attempts = await PaymentAttempt.find({ orderId: { $in: orderIds } })
      .lean()
      .exec();
    const receipts = await PaymentEvent.find({ orderId: { $in: orderIds }, eventKind: 'VERIFIED_RECEIPT' })
      .lean()
      .exec();
    const refundCases = await RefundCase.find({ orderId: { $in: orderIds }, demoOnly: true })
      .lean()
      .exec();
    const demoRefundTransfers = await PaymentEvent.find({
      orderId: { $in: orderIds },
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      demoOnly: true,
    })
      .lean()
      .exec();
    assert.equal(payments.length, 5);
    assert.ok(
      payments.every(
        (payment) => payment.method === 'LOCAL_SIMULATOR' && payment.providerId === 'LOCAL_SIMULATOR',
      ),
    );
    assert.equal(attempts.length, 5);
    assert.equal(receipts.length, 4, 'one successful receipt and three late receipts');
    assert.equal(
      receipts.filter(
        (receipt) => receipt.claimState === 'RECONCILIATION' && receipt.reasonCode === 'ORDER_TERMINAL',
      ).length,
      3,
    );
    assert.ok(
      receipts
        .filter((receipt) => receipt.reasonCode === 'ORDER_TERMINAL')
        .every((receipt) => {
          const order = fixtureOrders.find((candidate) => String(candidate._id) === String(receipt.orderId));
          return (
            order?.status === 'CANCELLED' &&
            receipt.receivedAt &&
            order.paymentDueAt &&
            receipt.receivedAt.getTime() >= order.paymentDueAt.getTime()
          );
        }),
    );
    assert.deepEqual(refundCases.map((refund) => refund.status).sort(), [
      'PARTIALLY_REFUNDED',
      'PENDING_REVIEW',
      'REFUNDED',
    ]);
    assert.equal(demoRefundTransfers.length, 2);
    assert.ok(
      demoRefundTransfers.every(
        (event) => event.provider === 'LOCAL_SIMULATOR' && event.source === 'LOCAL_SIMULATOR_DEMO_SEED',
      ),
    );
    const partialRefund = refundCases.find((refund) => refund.status === 'PARTIALLY_REFUNDED');
    assert.ok(partialRefund);
    const refundDto = await getAdminRefund(String(partialRefund._id));
    assert.equal(refundDto.demoOnly, true);
    assert.equal(refundDto.order.status, 'CANCELLED');
    assert.equal(refundDto.transfers.length, 1);
    assert.equal(refundDto.transfers[0]?.demoOnly, true);
    const paymentDto = await getAdminPayment(String(partialRefund.paymentId));
    assert.equal(paymentDto.method, 'LOCAL_SIMULATOR');
    assert.equal(paymentDto.order.status, 'CANCELLED');
    assert.equal(paymentDto.receipts.length, 1);
    assert.equal(paymentDto.receipts[0]?.claimState, 'RECONCILIATION');
    assert.equal(
      paymentDto.refunds.find((refund) => refund.id === String(partialRefund._id))?.demoOnly,
      true,
    );
    assert.equal(paymentDto.refundTransfers.length, 1);
    assert.equal(paymentDto.refundTransfers[0]?.demoOnly, true);
    const orderDto = await getAdminOrder(String(partialRefund.orderId));
    assert.equal(orderDto.status, 'CANCELLED');
    assert.equal(orderDto.paymentSummary?.receipts[0]?.claimState, 'RECONCILIATION');
    assert.equal(orderDto.refundSummary?.cases[0]?.demoOnly, true);
    assert.equal(orderDto.refundSummary?.transfers[0]?.demoOnly, true);
    await assert.rejects(
      recordRefundTransfer({
        refundCaseId: String(partialRefund._id),
        adminId: String(admin._id),
        amountVnd: 1n,
        refundMethod: 'CASH',
        evidenceIds: [new Types.ObjectId().toString()],
        idempotencyKey: 'TEST_ONLY_DEMO_REFUND_ATTEMPT',
        expectedVersion: partialRefund.version,
        now: new Date(),
        actualTransferConfirmed: true,
      }),
      { code: 'REFUND_DEMO_ONLY' },
    );
    assert.equal(
      await PaymentEvent.countDocuments({
        refundCaseId: partialRefund._id,
        eventKind: 'REFUND_TRANSFER_CONFIRMED',
      }),
      1,
    );
    const demoVariantBeforeReplay = await Variant.findOne({ sku: 'DEMO-PAYMENT-SIM-001-V1' }).lean().exec();
    assert.ok(demoVariantBeforeReplay);
    const balanceBeforeReplay = await InventoryBalance.findOne({ variantId: demoVariantBeforeReplay._id })
      .lean()
      .exec();
    const reservationCountBeforeReplay = await InventoryReservation.countDocuments({
      orderId: { $in: orderIds },
    });
    const movementCountBeforeReplay = await InventoryMovement.countDocuments({
      referenceId: { $in: orderIds },
    });
    assert.equal(String(balanceBeforeReplay?.onHand), '10');
    assert.equal(String(balanceBeforeReplay?.reserved), '2');
    assert.equal(reservationCountBeforeReplay, 5);

    const second = runSeed();
    assert.equal(second.status, 0, `idempotent guarded seed failed: ${second.stderr || second.stdout}`);
    const fixtureOrdersAfterReplay = await Order.find({ idempotencyKey: /^payment-demo-admin-ux-v1-/ })
      .lean()
      .exec();
    const orderIdsAfterReplay = fixtureOrdersAfterReplay.map((order) => order._id);
    assert.equal(fixtureOrdersAfterReplay.length, 5);
    assert.equal(await Payment.countDocuments({ orderId: { $in: orderIds } }), 5);
    assert.equal(await PaymentAttempt.countDocuments({ orderId: { $in: orderIds } }), 5);
    assert.equal(
      await PaymentEvent.countDocuments({ orderId: { $in: orderIds }, eventKind: 'VERIFIED_RECEIPT' }),
      4,
    );
    assert.equal(await RefundCase.countDocuments({ orderId: { $in: orderIds }, demoOnly: true }), 3);
    assert.equal(
      await PaymentEvent.countDocuments({
        orderId: { $in: orderIds },
        eventKind: 'REFUND_TRANSFER_CONFIRMED',
        demoOnly: true,
      }),
      2,
    );
    assert.equal(
      await InventoryReservation.countDocuments({
        orderId: { $in: orderIds },
        status: { $in: ['HELD', 'ALLOCATED'] },
      }),
      2,
    );
    assert.equal(
      await InventoryMovement.countDocuments({ referenceId: { $in: orderIds } }),
      movementCountBeforeReplay,
    );
    assert.deepEqual(orderIdsAfterReplay.map(String).sort(), orderIds.map(String).sort());
    const balanceAfterReplay = await InventoryBalance.findOne({ variantId: demoVariantBeforeReplay._id })
      .lean()
      .exec();
    assert.equal(balanceAfterReplay?.onHand, balanceBeforeReplay?.onHand);
    assert.equal(balanceAfterReplay?.reserved, balanceBeforeReplay?.reserved);
    assert.equal(await Category.countDocuments({ name: 'Nội thất thanh toán mô phỏng (Demo)' }), 1);
    assert.equal(await Product.countDocuments({ productCode: 'DEMO-PAYMENT-SIM-001' }), 1);
    assert.equal(await Variant.countDocuments({ sku: 'DEMO-PAYMENT-SIM-001-V1' }), 1);
    assert.equal(await ShippingGroup.countDocuments({ code: 'demo-payment-simulator', demoOnly: true }), 1);
    assert.equal(await ShippingRate.countDocuments({ demoOnly: true, baseFeeVnd: 35_000n }), 1);
    assert.equal(
      await InventoryReceipt.countDocuments({
        kind: 'OPENING_BALANCE',
        note: { $regex: /\[payment-demo:payment-simulator-v1\]/ },
      }),
      1,
    );
    assert.equal(await InventoryMovement.countDocuments({ kind: 'OPENING_BALANCE' }), 1);
    const variant = await Variant.findOne({ sku: 'DEMO-PAYMENT-SIM-001-V1' }).lean().exec();
    assert.ok(variant);
    const balance = await InventoryBalance.findOne({ variantId: variant._id }).lean().exec();
    assert.equal(balance?.openingStatus, 'OPENING_RECORDED');
    assert.equal(String(balance?.onHand), '10');
    assert.equal(String(balance?.reserved), '2');
  } finally {
    await checkoutApi.stopCheckoutApiTest();
  }
});
