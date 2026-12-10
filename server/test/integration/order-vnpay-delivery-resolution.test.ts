import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import mongoose from 'mongoose';
import sharp from 'sharp';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import DeliveryLossBatch from '../../src/models/DeliveryLossBatch.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import VnpayDeliveryResolution from '../../src/models/VnpayDeliveryResolution.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import { allocateIssuedCost } from '../../src/inventory/cost-calculation.js';
import { readOrderInTransit } from '../../src/inventory/in-transit-read-service.js';
import {
  readVnpayDeliveryResolution,
  recordVnpayDeliveryRefundTransfer,
  resolveVnpayDelivery,
} from '../../src/orders/vnpay-delivery-resolution-service.js';
import { readRefundEvidence, storeAdminRefundEvidence } from '../../src/payments/refund-evidence-service.js';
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

let uploadDir = '';
let adminId = '';
let customerId = '';
let otherCustomerId = '';
let staffId = '';
let admin: CheckoutTestSession;
let customer: CheckoutTestSession;
let shipping: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;
let partialOrderId = '';
let partialItemId = '';
let partialUnitVnd = 0n;
let partialShippingVnd = 0n;
let allFailedOrderId = '';
let allFailedItemId = '';
let allFailedUnitVnd = 0n;
let allFailedShippingVnd = 0n;

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(
      error && typeof error === 'object' && 'code' in error,
      `Expected an OrderError, got ${String(error)}`,
    );
    assert.equal((error as { code: string }).code, code);
    return true;
  });
}

async function createPaidShippingOrder(idempotencyKey: string) {
  const variant = await createCheckoutVariant();
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        {
          shippingGroupId: shipping.shippingGroupId,
        },
        admin,
      )
    ).status,
    200,
  );
  await InventoryCostBalance.create({
    variantId: variant.variantId,
    onHandQuantitySnapshot: 10n,
    onHandCostVnd: 2_000_000n,
    costState: 'KNOWN',
    version: 1,
  });
  const cart = await addCheckoutCartLine(customerId, variant.variantId);
  const address = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: shipping.localityId,
    wardCode: '00004',
  };
  const quote = await checkoutApiRequest('/api/checkout/quote', 'POST', address, customer);
  assert.equal(quote.status, 200);
  const { quoteFingerprint } = (await quote.json()) as { quoteFingerprint: string };
  const placed = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...address,
      quoteFingerprint,
      method: 'COD',
      idempotencyKey,
    },
    customer,
  );
  assert.equal(placed.status, 201);
  const {
    order: { id },
  } = (await placed.json()) as { order: { id: string } };
  // TEST_ONLY conversion: a real placed order becomes a PAID VNPAY record with
  // no provider call; this is not evidence of sandbox settlement.
  const original = await Order.findById(id);
  assert.ok(original);
  await Order.collection.updateOne(
    { _id: original._id },
    {
      $set: {
        deadlinePolicyVersion: '008_V1',
        paymentDueAt: new Date(original.createdAt.getTime() + 15 * 60_000),
        verificationEndsAt: new Date(original.createdAt.getTime() + 20 * 60_000),
      },
    },
  );
  await Payment.collection.updateOne(
    { orderId: original._id },
    {
      $set: {
        method: 'VNPAY',
        providerId: 'VNPAY',
        status: 'PAID',
        verifiedReceivedAmountVnd: original.totalVnd,
        paymentDueAt: new Date(original.createdAt.getTime() + 15 * 60_000),
        verificationEndsAt: new Date(original.createdAt.getTime() + 20 * 60_000),
      },
    },
  );
  for (const [version, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
  ] as const) {
    assert.equal(
      (
        await checkoutApiRequest(
          `/api/admin/orders/${id}/status`,
          'PATCH',
          {
            expectedVersion: version,
            toStatus,
          },
          admin,
        )
      ).status,
      200,
    );
  }
  const shipped = (await Order.findById(id))!;
  return {
    id,
    itemId: String(shipped.items[0]?._id),
    unitVnd: shipped.items[0]!.unitPriceVnd,
    shippingVnd: shipped.shippingFeeVnd,
    version: shipped.version,
  };
}

async function confirmLoss(orderId: string, itemId: string, version: number, quantity: bigint, key: string) {
  const response = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/delivery-losses`,
    'POST',
    {
      expectedOrderVersion: version,
      idempotencyKey: key,
      lines: [
        {
          orderItemId: itemId,
          quantity: quantity.toString(),
          reason: 'TEST_ONLY chưa giao',
          evidenceReference: 'TEST_ONLY biên bản thất lạc',
        },
      ],
    },
    admin,
  );
  assert.equal(response.status, 201);
  return (await Order.findById(orderId))!.version;
}

before(async () => {
  uploadDir = await mkdtemp(join(tmpdir(), 'webselling-vnpay-resolution-test-'));
  process.env.REFUND_EVIDENCE_UPLOAD_DIR = uploadDir;
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
  await Promise.all([
    BusinessEvent.init(),
    DeliveryLossBatch.init(),
    InventoryCostBalance.init(),
    VnpayDeliveryResolution.init(),
    PaymentEvent.init(),
  ]);
  const [administrator, buyer, other, employee] = await Promise.all([
    createCheckoutUser('ADMIN'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
  ]);
  adminId = String(administrator._id);
  customerId = String(buyer._id);
  otherCustomerId = String(other._id);
  staffId = String(employee._id);
  [admin, customer] = await Promise.all([
    loginCheckoutUser(administrator.email),
    loginCheckoutUser(buyer.email),
  ]);
  shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
});

after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  delete process.env.REFUND_EVIDENCE_UPLOAD_DIR;
  await stopCheckoutApiTest();
  await rm(uploadDir, { recursive: true, force: true });
});

test('OD-28 VNPAY partial delivery records the obligation before COMPLETED and books only delivered SALE/COGS', async () => {
  const fixture = await createPaidShippingOrder('TEST_VNPAY_RESOLUTION_PARTIAL_ORDER');
  partialOrderId = fixture.id;
  partialItemId = fixture.itemId;
  partialUnitVnd = fixture.unitVnd;
  partialShippingVnd = fixture.shippingVnd;
  const version = await confirmLoss(
    partialOrderId,
    partialItemId,
    fixture.version,
    1n,
    'TEST_VNPAY_RESOLUTION_PARTIAL_LOSS',
  );
  const line = {
    orderItemId: partialItemId,
    orderedQty: '2',
    deliveredQty: '1',
    failedQty: '1',
    storeFault: false,
    unitPaidVnd: partialUnitVnd.toString(),
    evidenceReference: 'TEST_ONLY biên bản giao một phần',
  };
  await expectCode(
    resolveVnpayDelivery(adminId, partialOrderId, {
      expectedOrderVersion: version,
      idempotencyKey: 'TEST_VNPAY_RESOLUTION_BAD_REASON',
      lines: [line],
      shippingRefundVnd: '1000',
    }),
    'VNPAY_SHIPPING_REASON_REQUIRED',
  );
  await expectCode(
    resolveVnpayDelivery(adminId, partialOrderId, {
      expectedOrderVersion: version,
      idempotencyKey: 'TEST_VNPAY_RESOLUTION_BAD_LOSS',
      lines: [{ ...line, failedQty: '2', deliveredQty: '0' }],
    }),
    'VNPAY_DELIVERY_LOSS_MISMATCH',
  );
  await expectCode(
    resolveVnpayDelivery(staffId, partialOrderId, {
      expectedOrderVersion: version,
      idempotencyKey: 'TEST_VNPAY_RESOLUTION_STAFF',
      lines: [line],
    }),
    'FORBIDDEN',
  );
  await expectCode(
    resolveVnpayDelivery(customerId, partialOrderId, {
      expectedOrderVersion: version,
      idempotencyKey: 'TEST_VNPAY_RESOLUTION_CUSTOMER',
      lines: [line],
    }),
    'FORBIDDEN',
  );

  const resolved = await resolveVnpayDelivery(adminId, partialOrderId, {
    expectedOrderVersion: version,
    idempotencyKey: 'TEST_VNPAY_RESOLUTION_PARTIAL',
    lines: [line],
  });
  assert.equal(resolved.idempotent, false);
  assert.equal(resolved.mode, 'PARTIAL');
  assert.equal(resolved.terminalStatus, 'COMPLETED');
  assert.equal(resolved.obligationVnd, partialUnitVnd.toString(), 'non-store fault does not refund shipping');
  const replay = await resolveVnpayDelivery(adminId, partialOrderId, {
    expectedOrderVersion: version,
    idempotencyKey: 'TEST_VNPAY_RESOLUTION_PARTIAL',
    lines: [line],
  });
  assert.equal(replay.idempotent, true);
  assert.equal(replay.id, resolved.id);
  assert.equal(await VnpayDeliveryResolution.countDocuments({ orderId: partialOrderId }), 1);
  await expectCode(
    resolveVnpayDelivery(adminId, partialOrderId, {
      expectedOrderVersion: version,
      idempotencyKey: 'TEST_VNPAY_RESOLUTION_PARTIAL',
      lines: [{ ...line, storeFault: true }],
    }),
    'IDEMPOTENCY_KEY_REUSED',
  );

  const order = (await Order.findById(partialOrderId))!;
  assert.equal(order.status, 'COMPLETED');
  assert.ok(order.deliveredAt);
  assert.equal((await Payment.findOne({ orderId: partialOrderId }))?.status, 'PAID', 'Payment stays PAID');
  const sale = await BusinessEvent.findOne({ orderId: partialOrderId, kind: 'SALE' });
  const cogs = await BusinessEvent.findOne({ orderId: partialOrderId, kind: 'COGS' });
  assert.equal(sale?.quantity, 1n, 'only the delivered unit is a sale');
  assert.equal(sale?.amountVnd, partialUnitVnd);
  assert.equal(cogs?.quantity, 1n);
  const snapshot = (await IssuedLineCostSnapshot.findOne({ orderId: partialOrderId }))!;
  assert.equal(
    cogs?.amountVnd,
    allocateIssuedCost(snapshot.allocatedCostVnd!, snapshot.quantity, 1n),
    'COGS is the pro-rata cost of the delivered unit',
  );
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: partialOrderId, kind: { $in: ['SALE', 'COGS'] } }),
    2,
  );

  const projection = await readOrderInTransit(adminId, partialOrderId);
  assert.equal(projection.items[0]?.deliveredQty, '1');
  assert.equal(projection.items[0]?.lostQty, '1');
  assert.equal(projection.items[0]?.unresolvedQty, '0');
  const summary = await readVnpayDeliveryResolution(customerId, resolved.id);
  assert.equal(summary.targetVnd, partialUnitVnd.toString());
  assert.equal(summary.amountTransferredVnd, '0');
  assert.equal(summary.orderStatus, 'COMPLETED');
  await expectCode(readVnpayDeliveryResolution(otherCustomerId, resolved.id), 'FORBIDDEN');
});

test('OD-28 VNPAY all lines failed cancels the VNPAY order, keeps payment PAID, and never auto-marks a refund', async () => {
  const fixture = await createPaidShippingOrder('TEST_VNPAY_RESOLUTION_ALL_FAILED_ORDER');
  allFailedOrderId = fixture.id;
  allFailedItemId = fixture.itemId;
  allFailedUnitVnd = fixture.unitVnd;
  allFailedShippingVnd = fixture.shippingVnd;
  const version = await confirmLoss(
    allFailedOrderId,
    allFailedItemId,
    fixture.version,
    2n,
    'TEST_VNPAY_RESOLUTION_ALL_FAILED_LOSS',
  );
  const line = {
    orderItemId: allFailedItemId,
    orderedQty: '2',
    deliveredQty: '0',
    failedQty: '2',
    storeFault: false,
    unitPaidVnd: allFailedUnitVnd.toString(),
    evidenceReference: 'TEST_ONLY toàn bộ giao thất bại',
  };
  const resolved = await resolveVnpayDelivery(adminId, allFailedOrderId, {
    expectedOrderVersion: version,
    idempotencyKey: 'TEST_VNPAY_RESOLUTION_ALL_FAILED',
    lines: [line],
  });
  assert.equal(resolved.mode, 'ALL_FAILED');
  assert.equal(resolved.terminalStatus, 'CANCELLED');
  assert.equal(
    resolved.obligationVnd,
    (allFailedUnitVnd * 2n + allFailedShippingVnd).toString(),
    'all-failed refunds goods and the entire shipping fee',
  );
  const order = (await Order.findById(allFailedOrderId))!;
  assert.equal(order.status, 'CANCELLED');
  assert.equal(order.cancelReason, 'DELIVERY_FAILED');
  assert.equal((await Payment.findOne({ orderId: allFailedOrderId }))?.status, 'PAID');
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: allFailedOrderId, kind: { $in: ['SALE', 'COGS'] } }),
    0,
  );
  const summary = await readVnpayDeliveryResolution(adminId, resolved.id);
  assert.equal(summary.amountTransferredVnd, '0');
  assert.equal(summary.remainingVnd, summary.targetVnd);
});

test('OD-28 VNPAY manual refund evidence is attached once, replay is safe, and over-target transfer is blocked', async () => {
  const resolution = (await VnpayDeliveryResolution.findOne({ orderId: partialOrderId }))!;
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fafafa' } })
    .png()
    .toBuffer();
  await expectCode(
    storeAdminRefundEvidence(staffId, 'VNPAY_DELIVERY', String(resolution._id), [
      { bytes: png, mime: 'image/png' },
    ]),
    'FORBIDDEN',
  );
  const uploaded = await storeAdminRefundEvidence(adminId, 'VNPAY_DELIVERY', String(resolution._id), [
    { bytes: png, mime: 'image/png' },
  ]);
  assert.equal(uploaded.length, 1);
  const transfer = await recordVnpayDeliveryRefundTransfer(adminId, String(resolution._id), {
    expectedVersion: 0,
    amountVnd: partialUnitVnd.toString(),
    refundMethod: 'CASH',
    evidenceIds: [uploaded[0]!.id],
    idempotencyKey: 'TEST_VNPAY_RESOLUTION_TRANSFER',
    refundNote: 'TEST_ONLY tiền mặt ngoài ứng dụng',
    actualTransferConfirmed: true,
  });
  assert.equal(transfer.idempotent, false);
  assert.equal(transfer.status, 'REFUNDED');
  assert.equal(
    await PaymentEvent.countDocuments({
      eventKind: 'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
      orderId: partialOrderId,
    }),
    1,
  );
  assert.equal((await Payment.findOne({ orderId: partialOrderId }))?.status, 'PAID');
  assert.equal((await Order.findById(partialOrderId))?.status, 'COMPLETED');
  assert.equal((await readRefundEvidence(customerId, 'CUSTOMER', uploaded[0]!.id)).contentType, 'image/png');
  const replay = await recordVnpayDeliveryRefundTransfer(adminId, String(resolution._id), {
    expectedVersion: 0,
    amountVnd: partialUnitVnd.toString(),
    refundMethod: 'CASH',
    evidenceIds: [uploaded[0]!.id],
    idempotencyKey: 'TEST_VNPAY_RESOLUTION_TRANSFER',
    refundNote: 'TEST_ONLY tiền mặt ngoài ứng dụng',
    actualTransferConfirmed: true,
  });
  assert.equal(replay.idempotent, true);
  assert.equal(
    await PaymentEvent.countDocuments({
      eventKind: 'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
      orderId: partialOrderId,
    }),
    1,
  );
  const second = await storeAdminRefundEvidence(adminId, 'VNPAY_DELIVERY', String(resolution._id), [
    { bytes: png, mime: 'image/png' },
  ]);
  await expectCode(
    recordVnpayDeliveryRefundTransfer(adminId, String(resolution._id), {
      expectedVersion: 1,
      amountVnd: '1',
      refundMethod: 'CASH',
      evidenceIds: [second[0]!.id],
      idempotencyKey: 'TEST_VNPAY_RESOLUTION_OVER',
      actualTransferConfirmed: true,
    }),
    'REFUND_OVER_TARGET',
  );
  assert.equal(
    (await VnpayDeliveryResolution.findById(resolution._id))?.amountTransferredVnd,
    partialUnitVnd,
  );
  assert.equal((await Payment.findOne({ orderId: partialOrderId }))?.status, 'PAID');
  assert.equal((await Order.findById(partialOrderId))?.status, 'COMPLETED');
});

test('OD-28 VNPAY partial transfer on the all-failed obligation stays pending until fully evidenced', async () => {
  const resolution = (await VnpayDeliveryResolution.findOne({ orderId: allFailedOrderId }))!;
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fafafa' } })
    .png()
    .toBuffer();
  const firstEvidence = await storeAdminRefundEvidence(adminId, 'VNPAY_DELIVERY', String(resolution._id), [
    { bytes: png, mime: 'image/png' },
  ]);
  const part = await recordVnpayDeliveryRefundTransfer(adminId, String(resolution._id), {
    expectedVersion: 0,
    amountVnd: '1',
    refundMethod: 'CASH',
    evidenceIds: [firstEvidence[0]!.id],
    idempotencyKey: 'TEST_VNPAY_RESOLUTION_ALL_FAILED_PART',
    actualTransferConfirmed: true,
  });
  assert.equal(part.status, 'PARTIALLY_REFUNDED');
  assert.equal((await Payment.findOne({ orderId: allFailedOrderId }))?.status, 'PAID');
  assert.equal((await Order.findById(allFailedOrderId))?.cancelReason, 'DELIVERY_FAILED');
  const remaining = resolution.originalTargetVnd - 1n;
  const secondEvidence = await storeAdminRefundEvidence(adminId, 'VNPAY_DELIVERY', String(resolution._id), [
    { bytes: png, mime: 'image/png' },
  ]);
  const rest = await recordVnpayDeliveryRefundTransfer(adminId, String(resolution._id), {
    expectedVersion: 1,
    amountVnd: remaining.toString(),
    refundMethod: 'CASH',
    evidenceIds: [secondEvidence[0]!.id],
    idempotencyKey: 'TEST_VNPAY_RESOLUTION_ALL_FAILED_REST',
    actualTransferConfirmed: true,
  });
  assert.equal(rest.status, 'REFUNDED');
  assert.equal(
    (await VnpayDeliveryResolution.findById(resolution._id))?.amountTransferredVnd,
    resolution.originalTargetVnd,
  );
  assert.equal((await Payment.findOne({ orderId: allFailedOrderId }))?.status, 'PAID');
  assert.equal((await Order.findById(allFailedOrderId))?.cancelReason, 'DELIVERY_FAILED');
  assert.equal(partialShippingVnd > 0n && allFailedShippingVnd > 0n, true);
});
