import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import CustomerReturnRequest from '../../src/models/CustomerReturnRequest.js';
import {
  createDeliveredReturnRequest,
  reviewDeliveredReturnRequest,
  inspectDeliveredReturnRequest,
} from '../../src/orders/return-request-service.js';
import ReturnRefundObligation from '../../src/models/ReturnRefundObligation.js';
import { createRefundEvidenceFixture } from '../helpers/refund-evidence-fixture.js';
import ReturnEvidence from '../../src/models/ReturnEvidence.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import {
  postSellableReturnReceipt,
  setAfterReturnStockLineTestHook,
} from '../../src/inventory/return-receipt-service.js';
import { handleReturnedGoods } from '../../src/inventory/return-handling-service.js';
import ReturnInventoryHandling from '../../src/models/ReturnInventoryHandling.js';
import {
  recordReturnRefundTransfer,
  setAfterReturnRefundEventTestHook,
} from '../../src/payments/return-refund-service.js';
import PaymentEvent from '../../src/models/PaymentEvent.js';
import RefundCase from '../../src/models/RefundCase.js';
import { recordRefundTransfer } from '../../src/payments/refund-service.js';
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
import { getCustomerOrder } from '../../src/orders/order-query-service.js';

let admin: CheckoutTestSession;
let customer: CheckoutTestSession;
let customerId = '';
let adminId = '';
let localityId = '';
let groupId = '';
before(async () => {
  await startCheckoutApiTest();
  const user = await createCheckoutUser('ADMIN');
  adminId = String(user._id);
  admin = await loginCheckoutUser(user.email);
  const buyer = await createCheckoutUser('CUSTOMER');
  customerId = String(buyer._id);
  customer = await loginCheckoutUser(buyer.email);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(user._id) });
  localityId = shipping.localityId;
  groupId = shipping.shippingGroupId;
});
after(stopCheckoutApiTest);
async function delivered() {
  const variant = await createCheckoutVariant();
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        { shippingGroupId: groupId },
        admin,
      )
    ).status,
    200,
  );
  const cart = await addCheckoutCartLine(customerId, variant.variantId);
  const quoteInput = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST customer',
    phone: '0000000000',
    streetAddress: 'TEST address',
    localityId,
    wardCode: '00004',
  };
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', quoteInput, customer);
  assert.equal(quoteResponse.status, 200);
  const quote = (await quoteResponse.json()) as { quoteFingerprint: string };
  const placed = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...quoteInput,
      quoteFingerprint: quote.quoteFingerprint,
      method: 'COD',
      idempotencyKey: `TEST-RETURN-PLACE-${variant.variantId}`,
    },
    customer,
  );
  assert.equal(placed.status, 201);
  const { order } = (await placed.json()) as { order: { id: string } };
  for (const [expectedVersion, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
    [2, 'COMPLETED'],
  ] as const) {
    const response = await checkoutApiRequest(
      `/api/admin/orders/${order.id}/status`,
      'PATCH',
      { expectedVersion, toStatus },
      admin,
    );
    assert.equal(response.status, 200);
  }
  const saved = await Order.findById(order.id).exec();
  assert.ok(saved && saved.deliveredAt);
  return {
    customerId,
    orderId: order.id,
    version: saved.version,
    deliveredAt: saved.deliveredAt,
    itemId: String(saved.items[0]!._id),
    variantId: variant.variantId,
  };
}
function request(f: Awaited<ReturnType<typeof delivered>>, key = 'TEST-RETURN-KEY-001') {
  return {
    expectedOrderVersion: f.version,
    idempotencyKey: key,
    lines: [
      {
        orderItemId: f.itemId,
        requestedQty: '1',
        reason: 'DEFECTIVE_PRODUCT',
        description: 'TEST lỗi',
        explanation: 'TEST lỗi không thể hiện qua ảnh',
        visibleDefect: false,
        evidenceIds: [],
      },
    ],
  };
}
test('VNPAY PAID completed orders use the existing line-level return workflow', async () => {
  const f = await delivered();
  await Payment.collection.updateOne(
    { orderId: new mongoose.Types.ObjectId(f.orderId) },
    { $set: { method: 'VNPAY', providerId: 'VNPAY' } },
  );
  const payment = await Payment.findOne({ orderId: f.orderId }).lean();
  assert.equal(payment?.method, 'VNPAY');
  const created = await createDeliveredReturnRequest(
    f.customerId,
    f.orderId,
    request(f, 'TEST-VNPAY-RETURN-REQUEST'),
    new Date(),
  );
  const saved = await CustomerReturnRequest.findById(created.id).lean();
  assert.ok(saved);
  assert.equal(saved.type, 'RETURN_DELIVERED');
  assert.equal(saved.paymentId.toString(), payment?._id.toString());
});
test('VNPAY return obligation can only be recorded as a manual external refund with evidence', async () => {
  const f = await delivered();
  await Payment.collection.updateOne(
    { orderId: new mongoose.Types.ObjectId(f.orderId) },
    { $set: { method: 'VNPAY', providerId: 'VNPAY' } },
  );
  const created = await createDeliveredReturnRequest(
    f.customerId,
    f.orderId,
    request(f, 'TEST-VNPAY-RETURN-MANUAL'),
    new Date(),
  );
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    idempotencyKey: 'TEST-VNPAY-REVIEW',
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    idempotencyKey: 'TEST-VNPAY-INSPECT',
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const obligation = await ReturnRefundObligation.findOne({ requestId: created.id }).lean();
  assert.ok(obligation);
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId,
  });
  const result = await recordReturnRefundTransfer({
    adminId,
    obligationId: String(obligation._id),
    expectedVersion: 0,
    amountVnd: BigInt(String(obligation.targetAmountVnd)),
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_ONLY_VNPAY_MANUAL_REFUND',
    evidenceIds,
    idempotencyKey: 'TEST-VNPAY-REFUND-TRANSFER',
    actualTransferConfirmed: true,
    now: new Date(),
  });
  assert.equal(result.status, 'REFUNDED');
  const evidence = await PaymentEvent.findOne({
    returnRefundObligationId: obligation._id,
    eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED',
  }).lean();
  assert.equal(evidence?.refundMethod, 'BANK_TRANSFER');
  assert.deepEqual(evidence?.refundEvidenceIds.map(String), evidenceIds);
  assert.equal((await CustomerReturnRequest.findById(created.id))?.status, 'COMPLETED');
  const customerOrder = await getCustomerOrder(f.customerId, f.orderId);
  assert.equal(customerOrder.refundTotals?.targetAmountVnd, String(obligation.targetAmountVnd));
  assert.equal(customerOrder.refundTotals?.refundedAmountVnd, String(obligation.targetAmountVnd));
  assert.equal(customerOrder.refundTotals?.remainingAmountVnd, '0');
});
test('accepts exact 168-hour boundary, snapshots server price and replays without another request', async () => {
  const f = await delivered();
  const at = new Date(f.deliveredAt.getTime() + 168 * 60 * 60 * 1000);
  const first = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), at);
  const replay = await createDeliveredReturnRequest(
    f.customerId,
    f.orderId,
    request(f),
    new Date(at.getTime() + 1),
  );
  assert.equal(first.id, replay.id);
  assert.equal(replay.idempotent, true);
  const row = await CustomerReturnRequest.findById(first.id).exec();
  assert.ok(row);
  assert.equal(row.lines[0]!.unitPaidVnd, 12_500_000n);
  assert.equal(row.lines[0]!.requestedQty, 1n);
  assert.equal(await CustomerReturnRequest.countDocuments({ orderId: f.orderId }), 1);
  const changed = request(f);
  changed.lines[0]!.requestedQty = '2';
  await assert.rejects(
    createDeliveredReturnRequest(f.customerId, f.orderId, changed, at),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'IDEMPOTENCY_KEY_REUSED',
  );
});
test('rejects submission one millisecond after deadline and requests from a different owner', async () => {
  const f = await delivered();
  const other = await createCheckoutUser('CUSTOMER');
  await assert.rejects(
    createDeliveredReturnRequest(
      f.customerId,
      f.orderId,
      request(f),
      new Date(f.deliveredAt.getTime() + 168 * 60 * 60 * 1000 + 1),
    ),
  );
  await assert.rejects(createDeliveredReturnRequest(String(other._id), f.orderId, request(f), f.deliveredAt));
  assert.equal(await CustomerReturnRequest.countDocuments({ orderId: f.orderId }), 0);
});
test('a historical completed order without delivery time directs the owner to support', async () => {
  const f = await delivered();
  await Order.collection.updateOne(
    { _id: (await Order.findById(f.orderId).exec())!._id },
    { $unset: { deliveredAt: '' } },
  );
  await assert.rejects(
    createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt),
    (error: unknown) =>
      error instanceof Error &&
      'code' in error &&
      error.code === 'RETURN_DELIVERY_TIME_UNAVAILABLE' &&
      error.message.includes('liên hệ hỗ trợ'),
  );
  assert.equal(await CustomerReturnRequest.countDocuments({ orderId: f.orderId }), 0);
});
test('rejects duplicate lines, excessive quantities, missing explanation and foreign or unknown evidence', async () => {
  const f = await delivered();
  const base = request(f);
  const attempts = [
    { ...base, lines: [base.lines[0]!, base.lines[0]!] },
    { ...base, lines: [{ ...base.lines[0]!, requestedQty: '3' }] },
    { ...base, lines: [{ ...base.lines[0]!, explanation: '' }] },
    { ...base, lines: [{ ...base.lines[0]!, visibleDefect: true }] },
    { ...base, lines: [{ ...base.lines[0]!, evidenceIds: ['000000000000000000000001'] }] },
  ];
  for (const input of attempts)
    await assert.rejects(createDeliveredReturnRequest(f.customerId, f.orderId, input, f.deliveredAt));
  assert.equal(await CustomerReturnRequest.countDocuments({ orderId: f.orderId }), 0);
});
test('evidence metadata can only be attached to the owner request and only once', async () => {
  const f = await delivered();
  const foreign = await createCheckoutUser('CUSTOMER');
  const foreignImage = await ReturnEvidence.create({
    customerId: foreign._id,
    storageKey: 'a'.repeat(64),
    contentType: 'image/png',
    sizeBytes: 1,
  });
  const ownImage = await ReturnEvidence.create({
    customerId: f.customerId,
    storageKey: 'b'.repeat(64),
    contentType: 'image/png',
    sizeBytes: 1,
  });
  const payload = request(f);
  payload.lines[0]!.visibleDefect = true;
  payload.lines[0]!.evidenceIds = [String(foreignImage._id)];
  await assert.rejects(createDeliveredReturnRequest(f.customerId, f.orderId, payload, f.deliveredAt));
  assert.equal((await ReturnEvidence.findById(foreignImage._id))?.requestId, null);
  payload.lines[0]!.evidenceIds = [String(ownImage._id)];
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, payload, f.deliveredAt);
  const stored = await ReturnEvidence.findById(ownImage._id);
  assert.equal(String(stored?.requestId), created.id);
  assert.equal(String(stored?.orderItemId), f.itemId);
});
test('one return line accepts at most five evidence identifiers', async () => {
  const f = await delivered();
  const images = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      ReturnEvidence.create({
        customerId: f.customerId,
        storageKey: `${index + 10}`.padStart(64, '0'),
        contentType: 'image/png',
        sizeBytes: 1,
      }),
    ),
  );
  const input = request(f);
  input.lines[0]!.visibleDefect = true;
  input.lines[0]!.evidenceIds = images.map((image) => String(image._id));
  await assert.rejects(createDeliveredReturnRequest(f.customerId, f.orderId, input, f.deliveredAt));
  input.lines[0]!.evidenceIds.pop();
  assert.ok((await createDeliveredReturnRequest(f.customerId, f.orderId, input, f.deliveredAt)).id);
});
test('concurrent distinct requests permit one active request; rejected requests do not consume quantity', async () => {
  const f = await delivered();
  const results = await Promise.allSettled([
    createDeliveredReturnRequest(f.customerId, f.orderId, request(f, 'TEST-RETURN-RACE-A'), f.deliveredAt),
    createDeliveredReturnRequest(f.customerId, f.orderId, request(f, 'TEST-RETURN-RACE-B'), f.deliveredAt),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(await CustomerReturnRequest.countDocuments({ orderId: f.orderId, status: 'SUBMITTED' }), 1);
  await CustomerReturnRequest.updateOne({ orderId: f.orderId }, { $set: { status: 'REJECTED' } });
  const order = await Order.findById(f.orderId).exec();
  assert.ok(order);
  const next = await createDeliveredReturnRequest(
    f.customerId,
    f.orderId,
    { ...request(f, 'TEST-RETURN-RETRY'), expectedOrderVersion: order.version },
    f.deliveredAt,
  );
  assert.ok(next.id);
});
test('ADMIN may partially approve after the submission deadline; STAFF cannot review', async () => {
  const f = await delivered();
  const input = request(f);
  input.lines[0]!.requestedQty = '2';
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, input, f.deliveredAt);
  const staff = await createCheckoutUser('STAFF');
  const review = {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: 'TEST duyệt một phần' }],
  };
  await assert.rejects(
    reviewDeliveredReturnRequest(
      String(staff._id),
      created.id,
      review,
      new Date(f.deliveredAt.getTime() + 200 * 60 * 60 * 1000),
    ),
  );
  const result = await reviewDeliveredReturnRequest(
    adminId,
    created.id,
    review,
    new Date(f.deliveredAt.getTime() + 200 * 60 * 60 * 1000),
  );
  assert.equal(result.status, 'WAITING_RETURN');
  const saved = await CustomerReturnRequest.findById(created.id).exec();
  assert.ok(saved);
  assert.equal(saved.lines[0]!.approvedQty, 1n);
  assert.equal(saved.lines[0]!.decisionReason, 'TEST duyệt một phần');
  assert.equal(saved.history.at(-1)?.actorId.toString(), adminId);
  await assert.rejects(reviewDeliveredReturnRequest(adminId, created.id, review));
});
test('ADMIN rejection requires a reason and permits a new submission while within the window', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  const review = {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '0', decisionReason: '' }],
  };
  await assert.rejects(reviewDeliveredReturnRequest(adminId, created.id, review));
  const result = await reviewDeliveredReturnRequest(adminId, created.id, {
    ...review,
    lines: [{ ...review.lines[0]!, decisionReason: 'TEST lý do từ chối' }],
  });
  assert.equal(result.status, 'REJECTED');
  const order = await Order.findById(f.orderId).exec();
  assert.ok(order);
  const retried = await createDeliveredReturnRequest(
    f.customerId,
    f.orderId,
    { ...request(f, 'TEST-RETURN-AFTER-REJECT'), expectedOrderVersion: order.version },
    f.deliveredAt,
  );
  assert.ok(retried.id);
});
test('review and inspection idempotency keys replay after later transitions and reject altered payload', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  const review = {
    idempotencyKey: 'TEST-REVIEW-IDEMPOTENT',
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  };
  const [a, b] = await Promise.all([
    reviewDeliveredReturnRequest(adminId, created.id, review),
    reviewDeliveredReturnRequest(adminId, created.id, review),
  ]);
  assert.deepEqual(a, b);
  await assert.rejects(
    reviewDeliveredReturnRequest(adminId, created.id, {
      ...review,
      lines: [{ ...review.lines[0]!, approvedQty: '0', decisionReason: 'khác' }],
    }),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'IDEMPOTENCY_KEY_REUSED',
  );
  const inspection = {
    idempotencyKey: 'TEST-INSPECT-IDEMPOTENT',
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  };
  const [first, replay] = await Promise.all([
    inspectDeliveredReturnRequest(adminId, created.id, inspection),
    inspectDeliveredReturnRequest(adminId, created.id, inspection),
  ]);
  assert.deepEqual(first, replay);
  assert.deepEqual(await reviewDeliveredReturnRequest(adminId, created.id, review), a);
  await assert.rejects(
    inspectDeliveredReturnRequest(adminId, created.id, {
      ...inspection,
      lines: [{ ...inspection.lines[0]!, storeFault: false }],
    }),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'IDEMPOTENCY_KEY_REUSED',
  );
  assert.equal(await ReturnRefundObligation.countDocuments({ requestId: created.id }), 1);
});
test('previously accepted quantities limit a later request even when the order remains completed', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await CustomerReturnRequest.updateOne(
    { _id: created.id },
    {
      $set: {
        status: 'COMPLETED',
        'lines.0.approvedQty': 1n,
        'lines.0.receivedQty': 1n,
        'lines.0.acceptedQty': 1n,
      },
    },
  );
  const order = await Order.findById(f.orderId).exec();
  assert.ok(order);
  const next = { ...request(f, 'TEST-RETURN-CUMULATIVE'), expectedOrderVersion: order.version };
  next.lines[0]!.requestedQty = '2';
  await assert.rejects(createDeliveredReturnRequest(f.customerId, f.orderId, next, f.deliveredAt));
  next.lines[0]!.requestedQty = '1';
  assert.ok((await createDeliveredReturnRequest(f.customerId, f.orderId, next, f.deliveredAt)).id);
});
test('inspection records received/accepted quantities and creates one pending snapshot obligation without restocking', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  const input = {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  };
  const staff = await createCheckoutUser('STAFF');
  await assert.rejects(inspectDeliveredReturnRequest(String(staff._id), created.id, input));
  const result = await inspectDeliveredReturnRequest(adminId, created.id, input);
  assert.equal(result.status, 'REFUND_PENDING');
  const obligation = await ReturnRefundObligation.findOne({ requestId: created.id }).exec();
  assert.ok(obligation);
  assert.equal(obligation.targetAmountVnd, 12_500_000n);
  assert.equal(obligation.shippingAmountVnd, 0n);
  assert.equal(obligation.status, 'PENDING');
  assert.equal(obligation.amountRefundedVnd, 0n);
  const saved = await CustomerReturnRequest.findById(created.id).exec();
  assert.ok(saved);
  assert.equal(saved.lines[0]!.receivedQty, 1n);
  assert.equal(saved.lines[0]!.acceptedQty, 1n);
  assert.equal((await Order.findById(f.orderId))?.status, 'COMPLETED');
  await assert.rejects(inspectDeliveredReturnRequest(adminId, created.id, input));
  assert.equal(await ReturnRefundObligation.countDocuments({ requestId: created.id }), 1);
});
test('inspection rejects invalid quantities and missing reasons without partial writes', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  for (const line of [
    { orderItemId: f.itemId, receivedQty: '2', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '0', storeFault: true, inspectionReason: '' },
  ])
    await assert.rejects(
      inspectDeliveredReturnRequest(adminId, created.id, { expectedVersion: 1, lines: [line] }),
    );
  assert.equal((await CustomerReturnRequest.findById(created.id))?.status, 'WAITING_RETURN');
  assert.equal(await ReturnRefundObligation.countDocuments({ requestId: created.id }), 0);
});
test('COD unpaid or reduced collection cannot create a refund allocation', async () => {
  const unpaid = await delivered();
  await Payment.updateOne(
    { orderId: unpaid.orderId },
    { $set: { status: 'UNPAID', verifiedReceivedAmountVnd: 0n } },
  );
  await assert.rejects(
    createDeliveredReturnRequest(unpaid.customerId, unpaid.orderId, request(unpaid), unpaid.deliveredAt),
  );
  assert.equal(await CustomerReturnRequest.countDocuments({ orderId: unpaid.orderId }), 0);
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await Payment.updateOne({ orderId: f.orderId }, { $set: { verifiedReceivedAmountVnd: 1n } });
  const orderBefore = await Order.findById(f.orderId).lean();
  const paymentBefore = await Payment.findOne({ orderId: f.orderId }).lean();
  await assert.rejects(
    inspectDeliveredReturnRequest(adminId, created.id, {
      expectedVersion: 1,
      lines: [
        { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
      ],
    }),
  );
  assert.equal(await ReturnRefundObligation.countDocuments({ requestId: created.id }), 0);
  assert.equal((await CustomerReturnRequest.findById(created.id))?.status, 'WAITING_RETURN');
  assert.deepEqual(await Order.findById(f.orderId).lean(), orderBefore);
  assert.deepEqual(await Payment.findOne({ orderId: f.orderId }).lean(), paymentBefore);
});
test('manual shipping allocation is bounded, justified and audited; remaining full-return shipping is allocated once', async () => {
  const f = await delivered();
  const first = await createDeliveredReturnRequest(
    f.customerId,
    f.orderId,
    request(f, 'TEST-FEE-FIRST'),
    f.deliveredAt,
  );
  await reviewDeliveredReturnRequest(adminId, first.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  const order = await Order.findById(f.orderId).exec();
  assert.ok(order && order.shippingFeeVnd > 0n);
  const manual = order.shippingFeeVnd / 2n;
  const input = {
    idempotencyKey: 'TEST-MANUAL-FEE-FIRST',
    expectedVersion: 1,
    manualShippingVnd: manual.toString(),
    manualShippingReason: 'TEST hỗ trợ phí giao',
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  };
  await assert.rejects(
    inspectDeliveredReturnRequest(adminId, first.id, { ...input, manualShippingReason: '' }),
  );
  await assert.rejects(
    inspectDeliveredReturnRequest(adminId, first.id, {
      ...input,
      manualShippingVnd: (order.shippingFeeVnd + 1n).toString(),
    }),
  );
  await inspectDeliveredReturnRequest(adminId, first.id, input);
  const obligation = await ReturnRefundObligation.findOne({ requestId: first.id }).exec();
  assert.ok(obligation);
  assert.equal(obligation.shippingAmountVnd, manual);
  assert.equal(obligation.shippingAdjustmentReason, input.manualShippingReason);
  assert.equal(String(obligation.shippingAdjustmentBy), adminId);
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId,
  });
  await recordReturnRefundTransfer({
    adminId,
    obligationId: String(obligation._id),
    expectedVersion: 0,
    amountVnd: obligation.targetAmountVnd,
    refundMethod: 'BANK_TRANSFER',
    evidenceIds,
    transferReference: 'TEST_MANUAL_FEE_TRANSFER',
    idempotencyKey: 'TEST-MANUAL-FEE-TRANSFER',
    actualTransferConfirmed: true,
    now: new Date(),
  });
  const updated = await Order.findById(f.orderId).exec();
  assert.ok(updated);
  const second = await createDeliveredReturnRequest(
    f.customerId,
    f.orderId,
    { ...request(f, 'TEST-FEE-SECOND'), expectedOrderVersion: updated.version },
    f.deliveredAt,
  );
  await reviewDeliveredReturnRequest(adminId, second.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, second.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const secondObligation = await ReturnRefundObligation.findOne({ requestId: second.id }).exec();
  assert.ok(secondObligation);
  assert.equal(secondObligation.shippingAmountVnd, order.shippingFeeVnd - manual);
});
test('only inspected sellable quantities are posted to linked stock receipt once', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  const input = { lines: [{ orderItemId: f.itemId, sellableQty: '1' }] };
  await assert.rejects(postSellableReturnReceipt(adminId, created.id, input));
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const before = await InventoryBalance.findOne({ variantId: f.variantId }).exec();
  assert.ok(before);
  await assert.rejects(
    postSellableReturnReceipt(adminId, created.id, { lines: [{ orderItemId: f.itemId, sellableQty: '2' }] }),
  );
  const [first, second] = await Promise.all([
    postSellableReturnReceipt(adminId, created.id, input),
    postSellableReturnReceipt(adminId, created.id, input),
  ]);
  assert.equal(first.receiptId, second.receiptId);
  const after = await InventoryBalance.findOne({ variantId: f.variantId }).exec();
  assert.ok(after);
  assert.equal(after.onHand, before.onHand + 1n);
  assert.equal(after.reserved, before.reserved);
  assert.equal(await InventoryReceipt.countDocuments({ returnRequestId: created.id }), 1);
  await assert.rejects(
    postSellableReturnReceipt(adminId, created.id, { lines: [{ orderItemId: f.itemId, sellableQty: '0' }] }),
  );
});
test('stock receipt line failure rolls back receipt and balance before a safe retry', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const before = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  let reached = false;
  const restore = setAfterReturnStockLineTestHook(() => {
    reached = true;
    throw new Error('TEST_ONLY return stock rollback');
  });
  const input = { lines: [{ orderItemId: f.itemId, sellableQty: '1' }] };
  try {
    await assert.rejects(
      postSellableReturnReceipt(adminId, created.id, input),
      /TEST_ONLY return stock rollback/,
    );
  } finally {
    restore();
  }
  assert.equal(reached, true);
  assert.deepEqual(await InventoryBalance.findOne({ variantId: f.variantId }).lean(), before);
  assert.equal(await InventoryReceipt.countDocuments({ returnRequestId: created.id }), 0);
  assert.equal((await postSellableReturnReceipt(adminId, created.id, input)).idempotent, false);
});
test('warehouse may record all-unsellable return without zero-line receipt and exact replay', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const before = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(before);
  const input = {
    lines: [
      {
        orderItemId: f.itemId,
        receivedQty: '1',
        sellableQty: '0',
        unsellableQty: '1',
        note: 'TEST: khung bị cong',
      },
    ],
  };
  const actor = { id: new mongoose.Types.ObjectId(adminId), role: 'ADMIN' as const };
  const [first, concurrent] = await Promise.all([
    handleReturnedGoods(actor, created.id, input),
    handleReturnedGoods(actor, created.id, input),
  ]);
  const replay = await handleReturnedGoods(actor, created.id, input);
  assert.equal(first.id, concurrent.id);
  assert.equal(first.id, replay.id);
  assert.equal(replay.idempotent, true);
  assert.equal(first.receiptId, null);
  assert.equal(await InventoryReceipt.countDocuments({ returnRequestId: created.id }), 0);
  assert.equal(await InventoryReceipt.countDocuments({ returnHandlingId: first.id }), 0);
  assert.equal(
    await InventoryMovement.countDocuments({ operationKey: new RegExp(`return-handling:${first.id}`) }),
    0,
  );
  assert.deepEqual(await InventoryBalance.findOne({ variantId: f.variantId }).lean(), before);
  assert.equal(
    String((await ReturnInventoryHandling.findById(first.id).lean())?.lines[0]?.unsellableQty),
    '1',
  );
  await assert.rejects(
    handleReturnedGoods(actor, created.id, { lines: [{ ...input.lines[0], note: 'changed' }] }),
  );
  assert.equal(await ReturnRefundObligation.countDocuments({ requestId: created.id }), 1);
});

test('warehouse posts sellable return quantity once and keeps non-sellable quantity out of stock', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const before = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(before);
  const input = {
    lines: [{ orderItemId: f.itemId, receivedQty: '1', sellableQty: '1', unsellableQty: '0', note: '' }],
  };
  const actor = { id: new mongoose.Types.ObjectId(adminId), role: 'ADMIN' as const };
  const result = await handleReturnedGoods(actor, created.id, input);
  const after = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(after);
  assert.equal(BigInt(String(after.onHand)), BigInt(String(before.onHand)) + 1n);
  assert.equal(await InventoryReceipt.countDocuments({ returnHandlingId: result.id, status: 'POSTED' }), 1);
  assert.equal(
    await InventoryMovement.countDocuments({ operationKey: new RegExp(`return-handling:${result.id}`) }),
    1,
  );
});
test('legacy receipt cannot add the same goods again after warehouse handling posted them', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const actor = { id: new mongoose.Types.ObjectId(adminId), role: 'ADMIN' as const };
  await handleReturnedGoods(actor, created.id, {
    lines: [{ orderItemId: f.itemId, receivedQty: '1', sellableQty: '1', unsellableQty: '0', note: '' }],
  });
  const afterHandling = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(afterHandling);
  await assert.rejects(
    postSellableReturnReceipt(adminId, created.id, { lines: [{ orderItemId: f.itemId, sellableQty: '1' }] }),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, 'RETURN_HANDLING_ALREADY_RECORDED');
      return true;
    },
  );
  assert.deepEqual(await InventoryBalance.findOne({ variantId: f.variantId }).lean(), afterHandling);
  assert.equal(await InventoryReceipt.countDocuments({ returnRequestId: created.id }), 0);
});
test('manual refund records evidence once and final eligible return allocates shipping once', async () => {
  const f = await delivered();
  async function inspect(key: string, version: number) {
    const created = await createDeliveredReturnRequest(
      f.customerId,
      f.orderId,
      { ...request(f, key), expectedOrderVersion: version },
      f.deliveredAt,
    );
    await reviewDeliveredReturnRequest(adminId, created.id, {
      expectedVersion: 0,
      lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
    });
    await inspectDeliveredReturnRequest(adminId, created.id, {
      expectedVersion: 1,
      lines: [
        { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
      ],
    });
    const obligation = await ReturnRefundObligation.findOne({ requestId: created.id }).exec();
    assert.ok(obligation);
    return { created, obligation };
  }
  const first = await inspect('TEST-RETURN-FIRST', f.version);
  const firstEvidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(first.obligation._id),
    adminId,
  });
  const transfer = {
    adminId,
    obligationId: String(first.obligation._id),
    expectedVersion: 0,
    amountVnd: 12_500_000n,
    refundMethod: 'BANK_TRANSFER' as const,
    evidenceIds: firstEvidenceIds,
    transferReference: 'TEST_TRANSFER_FIRST',
    idempotencyKey: 'TEST-REFUND-FIRST',
    actualTransferConfirmed: true,
    now: new Date(),
  };
  await assert.rejects(recordReturnRefundTransfer({ ...transfer, actualTransferConfirmed: false }));
  assert.equal(await PaymentEvent.countDocuments({ returnRefundObligationId: first.obligation._id }), 0);
  assert.equal((await ReturnRefundObligation.findById(first.obligation._id))?.amountRefundedVnd, 0n);
  const staff = await createCheckoutUser('STAFF');
  await assert.rejects(recordReturnRefundTransfer({ ...transfer, adminId: String(staff._id) }));
  const [a, b] = await Promise.all([
    recordReturnRefundTransfer(transfer),
    recordReturnRefundTransfer(transfer),
  ]);
  assert.ok(['REFUNDED', 'REPLAY'].includes(a.status) && ['REFUNDED', 'REPLAY'].includes(b.status));
  assert.equal((await CustomerReturnRequest.findById(first.created.id))?.status, 'COMPLETED');
  assert.equal((await ReturnRefundObligation.findById(first.obligation._id))?.amountRefundedVnd, 12_500_000n);
  const order = await Order.findById(f.orderId).exec();
  assert.ok(order);
  const second = await inspect('TEST-RETURN-SECOND', order.version);
  assert.equal(second.obligation.shippingAmountVnd, order.shippingFeeVnd);
  assert.equal(second.obligation.targetAmountVnd, 12_500_000n + order.shippingFeeVnd);
  const secondEvidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(second.obligation._id),
    adminId,
  });
  await assert.rejects(
    recordReturnRefundTransfer({
      ...transfer,
      evidenceIds: secondEvidenceIds,
      obligationId: String(second.obligation._id),
      idempotencyKey: 'TEST-REFUND-SECOND',
      expectedVersion: 0,
    }),
  );
});
test('failure after writing a refund event rolls back event, ledger, order fence and request', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const obligation = await ReturnRefundObligation.findOne({ requestId: created.id }).exec();
  assert.ok(obligation);
  const before = await Order.findById(f.orderId).lean();
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId,
  });
  const input = {
    adminId,
    obligationId: String(obligation._id),
    expectedVersion: 0,
    amountVnd: obligation.targetAmountVnd,
    refundMethod: 'BANK_TRANSFER' as const,
    evidenceIds,
    transferReference: 'TEST_TRANSFER_ROLLBACK',
    idempotencyKey: 'TEST-REFUND-ROLLBACK',
    actualTransferConfirmed: true,
    now: new Date(),
  };
  let reached = false;
  const restore = setAfterReturnRefundEventTestHook(() => {
    reached = true;
    throw new Error('TEST_ONLY failure after event');
  });
  try {
    await assert.rejects(recordReturnRefundTransfer(input), /TEST_ONLY failure after event/);
  } finally {
    restore();
  }
  assert.equal(reached, true);
  assert.deepEqual(await Order.findById(f.orderId).lean(), before);
  assert.equal(
    await PaymentEvent.countDocuments({
      eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED',
      returnRefundObligationId: obligation._id,
    }),
    0,
  );
  assert.equal((await ReturnRefundObligation.findById(obligation._id))?.amountRefundedVnd, 0n);
  assert.equal((await CustomerReturnRequest.findById(created.id))?.status, 'REFUND_PENDING');
  assert.equal((await recordReturnRefundTransfer(input)).status, 'REFUNDED');
});
test('concurrent different refund transfers cannot exceed the obligation or recorded collection', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const obligation = await ReturnRefundObligation.findOne({ requestId: created.id }).exec();
  assert.ok(obligation);
  const evidenceA = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId,
  });
  const evidenceB = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId,
  });
  const input = {
    adminId,
    obligationId: String(obligation._id),
    expectedVersion: 0,
    amountVnd: 8_000_000n,
    refundMethod: 'BANK_TRANSFER' as const,
    actualTransferConfirmed: true,
    now: new Date(),
  };
  const outcomes = await Promise.allSettled([
    recordReturnRefundTransfer({
      ...input,
      evidenceIds: evidenceA,
      transferReference: 'TEST_RACE_TRANSFER_A',
      idempotencyKey: 'TEST-REFUND-RACE-A',
    }),
    recordReturnRefundTransfer({
      ...input,
      evidenceIds: evidenceB,
      transferReference: 'TEST_RACE_TRANSFER_B',
      idempotencyKey: 'TEST-REFUND-RACE-B',
    }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  const saved = await ReturnRefundObligation.findById(obligation._id).exec();
  assert.ok(saved);
  assert.equal(saved.amountRefundedVnd, 8_000_000n);
  assert.equal(saved.status, 'PARTIALLY_REFUNDED');
  assert.equal(
    await PaymentEvent.countDocuments({
      returnRefundObligationId: obligation._id,
      eventKind: 'RETURN_REFUND_TRANSFER_CONFIRMED',
    }),
    1,
  );
});
test('legacy and return refund writers cannot concurrently count the same transfer reference', async () => {
  const f = await delivered();
  const created = await createDeliveredReturnRequest(f.customerId, f.orderId, request(f), f.deliveredAt);
  await reviewDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  });
  await inspectDeliveredReturnRequest(adminId, created.id, {
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  });
  const obligation = await ReturnRefundObligation.findOne({ requestId: created.id }).exec();
  assert.ok(obligation);
  const otherOrder = await delivered();
  const otherPayment = await Payment.findOne({ orderId: otherOrder.orderId }).exec();
  assert.ok(otherPayment);
  const legacy = await RefundCase.create({
    orderId: otherOrder.orderId,
    paymentId: otherPayment._id,
    targetAmountVnd: 100n,
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'PENDING_REVIEW',
    createdBy: adminId,
    receiptEventIds: [],
  });
  const transferReference = 'TEST_CROSS_LEDGER_REFERENCE';
  const now = new Date();
  const returnEvidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: String(obligation._id),
    adminId,
  });
  const caseEvidenceIds = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: String(legacy._id),
    adminId,
  });
  const outcomes = await Promise.allSettled([
    recordReturnRefundTransfer({
      adminId,
      obligationId: String(obligation._id),
      expectedVersion: 0,
      amountVnd: 100n,
      refundMethod: 'BANK_TRANSFER',
      evidenceIds: returnEvidenceIds,
      transferReference,
      idempotencyKey: 'TEST-CROSS-RETURN',
      actualTransferConfirmed: true,
      now,
    }),
    recordRefundTransfer({
      adminId,
      refundCaseId: String(legacy._id),
      expectedVersion: 0,
      amountVnd: 100n,
      refundMethod: 'BANK_TRANSFER',
      evidenceIds: caseEvidenceIds,
      transferReference,
      idempotencyKey: 'TEST-CROSS-LEGACY',
      actualTransferConfirmed: true,
      now,
    }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  assert.equal(
    await PaymentEvent.countDocuments({
      bankReference: transferReference,
      eventKind: { $in: ['REFUND_TRANSFER_CONFIRMED', 'RETURN_REFUND_TRANSFER_CONFIRMED'] },
    }),
    1,
  );
});
test('a historical manual refund reference cannot be reused in a different legacy case', async () => {
  const f = await delivered();
  const payment = await Payment.findOne({ orderId: f.orderId }).exec();
  assert.ok(payment);
  const legacy = await RefundCase.create({
    orderId: f.orderId,
    paymentId: payment._id,
    targetAmountVnd: 100n,
    amountRefundedVnd: 0n,
    reason: 'PD05_SURPLUS',
    status: 'PENDING_REVIEW',
    createdBy: adminId,
    receiptEventIds: [],
  });
  await PaymentEvent.create({
    provider: 'ADMIN_MANUAL',
    source: 'ADMIN_MANUAL_REFUND',
    eventKind: 'REFUND_TRANSFER_CONFIRMED',
    bankReference: 'TEST_HISTORICAL_TRANSFER',
    amountVnd: 100n,
    actorId: adminId,
    processingStatus: 'PROCESSED',
  });
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'CASE',
    targetId: String(legacy._id),
    adminId,
  });
  await assert.rejects(
    recordRefundTransfer({
      adminId,
      refundCaseId: String(legacy._id),
      expectedVersion: 0,
      amountVnd: 100n,
      refundMethod: 'BANK_TRANSFER',
      evidenceIds,
      transferReference: 'TEST_HISTORICAL_TRANSFER',
      idempotencyKey: 'TEST-HISTORICAL-REFUND',
      actualTransferConfirmed: true,
      now: new Date(),
    }),
  );
  assert.equal((await RefundCase.findById(legacy._id))?.amountRefundedVnd, 0n);
});
test('real API supports COD partial return, review, inspection, stock and manual refund with role and CSRF checks', async () => {
  const f = await delivered();
  const endpoint = `/api/orders/${f.orderId}/return-requests`;
  const payload = { ...request(f, 'TEST-HTTP-RETURN-ONE'), type: 'RETURN_DELIVERED' };
  const denied = await checkoutApiRequest(endpoint, 'POST', payload, { ...customer, csrfToken: '' });
  assert.equal(denied.status, 403);
  const createdResponse = await checkoutApiRequest(endpoint, 'POST', payload, customer);
  assert.equal(createdResponse.status, 201, await createdResponse.clone().text());
  const created = (await createdResponse.json()) as { id: string };
  assert.equal((await checkoutApiRequest(endpoint, 'POST', payload, customer)).status, 200);
  const stranger = await createCheckoutUser('CUSTOMER');
  const strangerSession = await loginCheckoutUser(stranger.email);
  assert.equal((await checkoutApiRequest(endpoint, 'GET', undefined, strangerSession)).status, 404);
  const employee = await createCheckoutUser('STAFF');
  const staffSession = await loginCheckoutUser(employee.email);
  const base = `/api/admin/return-requests/${created.id}`;
  const initialDetail = await checkoutApiRequest(base, 'GET', undefined, admin);
  assert.equal(initialDetail.status, 200);
  const initialBody = (await initialDetail.json()) as {
    request: { workflowStages: Array<{ state: string }> };
  };
  assert.deepEqual(
    initialBody.request.workflowStages.map((step) => step.state),
    ['pending', 'pending', 'pending', 'pending'],
  );
  const review = {
    idempotencyKey: 'TEST-HTTP-REVIEW-ONE',
    expectedVersion: 0,
    lines: [{ orderItemId: f.itemId, approvedQty: '1', decisionReason: '' }],
  };
  assert.equal((await checkoutApiRequest(`${base}/review`, 'POST', review, staffSession)).status, 403);
  assert.equal((await checkoutApiRequest(`${base}/review`, 'POST', review, admin)).status, 200);
  const inspect = {
    idempotencyKey: 'TEST-HTTP-INSPECT-ONE',
    expectedVersion: 1,
    lines: [
      { orderItemId: f.itemId, receivedQty: '1', acceptedQty: '1', storeFault: true, inspectionReason: '' },
    ],
  };
  assert.equal((await checkoutApiRequest(`${base}/inspect`, 'POST', inspect, admin)).status, 200);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/inventory/return-handling/${created.id}`,
        'POST',
        {
          lines: [
            { orderItemId: f.itemId, receivedQty: '1', sellableQty: '1', unsellableQty: '0', note: '' },
          ],
        },
        admin,
      )
    ).status,
    200,
  );
  const details = await checkoutApiRequest(base, 'GET', undefined, admin);
  assert.equal(details.status, 200);
  const { request: result } = (await details.json()) as {
    request: {
      workflowStages: Array<{ state: string }>;
      refund: { id: string; targetAmountVnd: string; version: number };
    };
  };
  assert.deepEqual(
    result.workflowStages.map((step) => step.state),
    ['complete', 'complete', 'complete', 'pending'],
  );
  const evidenceIds = await createRefundEvidenceFixture({
    kind: 'RETURN',
    targetId: result.refund.id,
    adminId,
  });
  const refund = {
    obligationId: result.refund.id,
    amountVnd: result.refund.targetAmountVnd,
    expectedVersion: result.refund.version,
    refundMethod: 'BANK_TRANSFER',
    transferReference: 'TEST_API_RETURN_TRANSFER',
    evidenceIds,
    idempotencyKey: 'TEST-HTTP-REFUND-ONE',
    actualTransferConfirmed: true,
  };
  assert.equal(
    (await checkoutApiRequest(`${base}/refund-transfers`, 'POST', refund, staffSession)).status,
    403,
  );
  assert.equal((await checkoutApiRequest(`${base}/refund-transfers`, 'POST', refund, admin)).status, 200);
  assert.equal((await checkoutApiRequest(`${base}/refund-transfers`, 'POST', refund, admin)).status, 200);
  const history = await checkoutApiRequest(endpoint, 'GET', undefined, customer);
  assert.equal(history.status, 200);
  const { requests } = (await history.json()) as {
    requests: Array<{
      status: string;
      refund: {
        status: string;
        amountRefundedVnd: string;
        transfers: Array<{ reference: string; actorId: string; amountVnd: string }>;
      };
    }>;
  };
  assert.equal(requests[0]!.status, 'COMPLETED');
  assert.equal(requests[0]!.refund.status, 'REFUNDED');
  assert.equal(requests[0]!.refund.amountRefundedVnd, refund.amountVnd);
  assert.equal(requests[0]!.refund.transfers.length, 1);
  assert.equal(requests[0]!.refund.transfers[0]!.reference, refund.transferReference);
  assert.equal(requests[0]!.refund.transfers[0]!.actorId, adminId);
  assert.equal(requests[0]!.refund.transfers[0]!.amountVnd, refund.amountVnd);
});
