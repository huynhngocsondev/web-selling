import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import InventoryIssue from '../../src/models/InventoryIssue.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import RefundCase from '../../src/models/RefundCase.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import FailedDeliveryReturn from '../../src/models/FailedDeliveryReturn.js';
import { recordFailedDeliveryReturn } from '../../src/inventory/failed-delivery-return-service.js';
import { runOrderExpiryBatch } from '../../src/orders/order-expiry-service.js';
import { setAfterCodCollectionTestHook } from '../../src/orders/order-admin-service.js';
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

let admin: CheckoutTestSession;
let staff: CheckoutTestSession;
let buyerSession: CheckoutTestSession;
let buyerId = '';
let actorId = '';
let staffId = '';
let localityId = '';
let groupId = '';
before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
  await Promise.all([
    BusinessEvent.init(),
    InventoryCostBalance.init(),
    InventoryCostEvent.init(),
    IssuedLineCostSnapshot.init(),
  ]);
  const [a, s] = await Promise.all([createCheckoutUser('ADMIN'), createCheckoutUser('STAFF')]);
  actorId = String(a._id);
  staffId = String(s._id);
  [admin, staff] = await Promise.all([loginCheckoutUser(a.email), loginCheckoutUser(s.email)]);
  const buyer = await createCheckoutUser('CUSTOMER');
  buyerId = String(buyer._id);
  buyerSession = await loginCheckoutUser(buyer.email);
  const fixture = await seedTestOnlyShippingFixture({ actorId });
  localityId = fixture.localityId;
  groupId = fixture.shippingGroupId;
});
after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopCheckoutApiTest();
});
async function placed() {
  const customer = buyerSession;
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
  const cart = await addCheckoutCartLine(buyerId, variant.variantId);
  const input = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST recipient',
    phone: '0000000000',
    streetAddress: 'TEST street',
    localityId,
    wardCode: '00004',
  };
  const quote = await checkoutApiRequest('/api/checkout/quote', 'POST', input, customer);
  assert.equal(quote.status, 200);
  const { quoteFingerprint } = (await quote.json()) as { quoteFingerprint: string };
  const response = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...input,
      quoteFingerprint,
      method: 'COD',
      idempotencyKey: `TEST-COD-FULFILLMENT-${variant.variantId}`,
    },
    customer,
  );
  assert.equal(response.status, 201, await response.clone().text());
  const { order } = (await response.json()) as { order: { id: string; version: number; totalVnd: string } };
  return { customer, variant, order };
}
function status(id: string, version: number, toStatus: string, session = admin) {
  return checkoutApiRequest(
    `/api/admin/orders/${id}/status`,
    'PATCH',
    { expectedVersion: version, toStatus },
    session,
  );
}
test('COD shipping consumes stock once; ADMIN delivery collects full amount atomically and replay is safe', async () => {
  const f = await placed();
  const id = f.order.id;
  assert.equal(await runOrderExpiryBatch(new Date(Date.now() + 86_400_000)), 0);
  assert.equal((await Order.findById(id))?.status, 'CONFIRMED');
  assert.equal((await status(id, 0, 'COMPLETED')).status, 409);
  assert.equal((await status(id, 0, 'PROCESSING', staff)).status, 403);
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  const before = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(before);
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  const shipped = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(shipped);
  assert.equal(String(shipped.onHand), (BigInt(String(before.onHand)) - 2n).toString());
  assert.equal(String(shipped.reserved), (BigInt(String(before.reserved)) - 2n).toString());
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  assert.equal(await InventoryIssue.countDocuments({ orderId: id, status: 'POSTED' }), 1);
  assert.equal(await InventoryReservation.countDocuments({ orderId: id, status: 'CONSUMED' }), 1);
  assert.equal((await status(id, 2, 'COMPLETED', staff)).status, 403);
  const [a, b] = await Promise.all([status(id, 2, 'COMPLETED'), status(id, 2, 'COMPLETED')]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  const order = await Order.findById(id).lean();
  const payment = await Payment.findOne({ orderId: id }).lean();
  assert.equal(order?.status, 'COMPLETED');
  assert.equal(order?.statusHistory.filter((h) => h.status === 'COMPLETED').length, 1);
  assert.equal(payment?.status, 'PAID');
  assert.equal(String(payment?.verifiedReceivedAmountVnd), f.order.totalVnd);
  const saleEvents = await BusinessEvent.find({ orderId: id, kind: 'SALE' }).lean();
  const cogsEvents = await BusinessEvent.find({ orderId: id, kind: 'COGS' }).lean();
  assert.equal(saleEvents.length, 1, 'racing COMPLETED calls must book one SALE event');
  assert.equal(cogsEvents.length, 1, 'racing COMPLETED calls must book one COGS event');
  const goodsTotalVnd = order!.items.reduce(
    (sum: bigint, item) => sum + BigInt(String(item.lineTotalVnd)),
    0n,
  );
  assert.equal(
    String(saleEvents[0]?.amountVnd),
    goodsTotalVnd.toString(),
    'SALE records goods revenue only, not the delivery fee',
  );
  assert.equal(cogsEvents[0]?.costState, 'INCOMPLETE');
  assert.equal(cogsEvents[0]?.amountVnd, null);
  assert.equal(String(payment?.codCollectedBy), actorId);
  assert.ok(payment?.codCollectedAt);
  const deliveredAt = (order as { deliveredAt?: Date } | null)?.deliveredAt;
  assert.ok(
    deliveredAt instanceof Date,
    'The completion transaction stores a server-owned delivery timestamp.',
  );
  assert.equal(deliveredAt.getTime(), payment.codCollectedAt.getTime());
  assert.equal(
    deliveredAt.getTime(),
    order!.statusHistory.find((entry) => entry.status === 'COMPLETED')!.at.getTime(),
  );
  const ownerRead = await checkoutApiRequest(`/api/orders/${id}`, 'GET', undefined, f.customer);
  assert.equal(ownerRead.status, 200);
  assert.equal(
    ((await ownerRead.json()) as { order: { deliveredAt: string } }).order.deliveredAt,
    deliveredAt.toISOString(),
  );
  assert.equal(await InventoryMovement.countDocuments({ referenceId: id, kind: 'ISSUE' }), 1);
  assert.deepEqual(await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean(), shipped);
});
test('owner cancels unpaid COD before shipping exactly once without refund', async () => {
  const f = await placed();
  const id = f.order.id;
  const before = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(before);
  const cancel = () =>
    checkoutApiRequest(`/api/orders/${id}/cancel`, 'POST', { expectedVersion: 0 }, f.customer);
  assert.equal((await cancel()).status, 200);
  assert.equal((await cancel()).status, 200);
  const afterBalance = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(afterBalance);
  assert.equal(String(afterBalance.onHand), String(before.onHand));
  assert.equal(String(afterBalance.reserved), (BigInt(String(before.reserved)) - 2n).toString());
  assert.equal(await InventoryReservation.countDocuments({ orderId: id, status: 'RELEASED' }), 1);
  assert.equal(await InventoryMovement.countDocuments({ referenceId: id, kind: 'RESERVATION_RELEASE' }), 1);
  assert.equal(await RefundCase.countDocuments({ orderId: id }), 0);
  assert.equal((await Order.findById(id))?.status, 'CANCELLED');
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'CANCELLED');
});
test('shipping and cancellation race has one winner and cannot both release and consume stock', async () => {
  const f = await placed();
  const id = f.order.id;
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  const [cancel, ship] = await Promise.all([
    checkoutApiRequest(`/api/orders/${id}/cancel`, 'POST', { expectedVersion: 1 }, f.customer),
    status(id, 1, 'SHIPPING'),
  ]);
  assert.deepEqual([cancel.status, ship.status].sort(), [200, 409]);
  const order = await Order.findById(id).lean();
  const reservation = await InventoryReservation.findOne({ orderId: id }).lean();
  assert.ok(order && reservation);
  assert.ok(
    (order.status === 'CANCELLED' && reservation.status === 'RELEASED') ||
      (order.status === 'SHIPPING' && reservation.status === 'CONSUMED'),
  );
});

test('invalid COD payment rolls back completion without modifying shipped stock or history', async () => {
  const f = await placed();
  const id = f.order.id;
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  await Payment.updateOne({ orderId: id }, { $set: { verifiedReceivedAmountVnd: 1n } });
  const beforeOrder = await Order.findById(id).lean();
  const beforePayment = await Payment.findOne({ orderId: id }).lean();
  const beforeBalance = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.equal((await status(id, 2, 'COMPLETED')).status, 409);
  assert.deepEqual(await Order.findById(id).lean(), beforeOrder);
  assert.deepEqual(await Payment.findOne({ orderId: id }).lean(), beforePayment);
  assert.deepEqual(await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean(), beforeBalance);
});

test('other customer cannot cancel COD order', async () => {
  const f = await placed();
  const other = await createCheckoutUser('CUSTOMER');
  const otherSession = await loginCheckoutUser(other.email);
  const response = await checkoutApiRequest(
    `/api/orders/${f.order.id}/cancel`,
    'POST',
    { expectedVersion: 0 },
    otherSession,
  );
  assert.equal(response.status, 404);
  assert.equal((await Order.findById(f.order.id))?.status, 'CONFIRMED');
  assert.equal((await Payment.findOne({ orderId: f.order.id }))?.status, 'UNPAID');
});

test('failure after collection write rolls back payment and completion together', async () => {
  const f = await placed();
  const id = f.order.id;
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  let reached = false;
  const restore = setAfterCodCollectionTestHook(() => {
    reached = true;
    throw new Error('TEST_ONLY failure after COD collection');
  });
  try {
    assert.equal((await status(id, 2, 'COMPLETED')).status, 503);
  } finally {
    restore();
  }
  assert.equal(reached, true);
  assert.equal((await Order.findById(id).lean())?.status, 'SHIPPING');
  assert.equal(
    ((await Order.findById(id).lean()) as { deliveredAt?: Date } | null)?.deliveredAt ?? null,
    null,
  );
  const payment = await Payment.findOne({ orderId: id }).lean();
  assert.equal(payment?.status, 'UNPAID');
  assert.equal(String(payment?.verifiedReceivedAmountVnd), '0');
  assert.equal(payment?.codCollectedAt, null);
  assert.equal(payment?.codCollectedBy, null);
  assert.equal((await status(id, 2, 'COMPLETED')).status, 200);
});
test('ADMIN records COD delivery failure once, preserves issued stock and rejects other roles', async () => {
  const f = await placed();
  const id = f.order.id;
  const payload = {
    expectedVersion: 2,
    reason: 'TEST_ONLY không giao được',
    idempotencyKey: 'TEST-COD-DELIVERY-FAILURE',
  };
  const action = (session: CheckoutTestSession, input = payload) =>
    checkoutApiRequest(`/api/admin/orders/${id}/delivery-failure`, 'POST', input, session);
  assert.equal((await action(admin, { ...payload, expectedVersion: 0 })).status, 409);
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  const before = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(before);
  assert.equal((await action(staff)).status, 403);
  const [a, b] = await Promise.all([action(admin), action(admin)]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal((await action(admin, { ...payload, reason: 'TEST_ONLY lý do khác' })).status, 409);
  const order = await Order.findById(id).lean();
  assert.equal(order?.status, 'CANCELLED');
  assert.equal(order?.cancelReason, 'DELIVERY_FAILED');
  assert.equal(order?.statusHistory.filter((entry) => entry.reason === 'DELIVERY_FAILED').length, 1);
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'CANCELLED');
  assert.equal(await InventoryReservation.countDocuments({ orderId: id, status: 'CONSUMED' }), 1);
  assert.equal(await InventoryIssue.countDocuments({ orderId: id, status: 'POSTED' }), 1);
  assert.equal(await RefundCase.countDocuments({ orderId: id }), 0);
  assert.deepEqual(await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean(), before);
  assert.equal((await status(id, 2, 'COMPLETED')).status, 409);
  const customerRetry = await checkoutApiRequest(
    `/api/orders/${id}/cancel`,
    'POST',
    { expectedVersion: 2 },
    f.customer,
  );
  assert.equal(customerRetry.status, 409);
  assert.doesNotMatch(await customerRetry.text(), /hết hạn/i);
});
test('delivery collection and failure race yields one terminal outcome', async () => {
  const f = await placed();
  const id = f.order.id;
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  const [finish, failure] = await Promise.all([
    status(id, 2, 'COMPLETED'),
    checkoutApiRequest(
      `/api/admin/orders/${id}/delivery-failure`,
      'POST',
      { expectedVersion: 2, reason: 'TEST_ONLY giao lỗi', idempotencyKey: 'TEST-COD-FAIL-RACE' },
      admin,
    ),
  ]);
  assert.deepEqual([finish.status, failure.status].sort(), [200, 409]);
  const order = await Order.findById(id).lean();
  const payment = await Payment.findOne({ orderId: id }).lean();
  assert.ok(
    (order?.status === 'COMPLETED' && payment?.status === 'PAID') ||
      (order?.status === 'CANCELLED' && payment?.status === 'CANCELLED'),
  );
  assert.equal(await InventoryIssue.countDocuments({ orderId: id, status: 'POSTED' }), 1);
});
test('failed-delivery goods are received in batches; only inspected sellable quantity is posted once', async () => {
  const f = await placed();
  const id = f.order.id;
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/delivery-failure`,
        'POST',
        { expectedVersion: 2, reason: 'TEST_ONLY thất bại', idempotencyKey: 'TEST-FAIL-RETURN-ORDER' },
        admin,
      )
    ).status,
    200,
  );
  const order = await Order.findById(id).exec();
  assert.ok(order);
  const itemId = String(order.items[0]!._id);
  const before = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(before);
  const input = {
    expectedVersion: order.version,
    idempotencyKey: 'TEST-FAIL-RETURN-BATCH',
    lines: [
      {
        orderItemId: itemId,
        receivedQty: '2',
        sellableQty: '1',
        conditionNote: 'TEST_ONLY một sản phẩm hỏng',
      },
    ],
  };
  const path = `/api/admin/orders/${id}/failed-delivery-returns`;
  assert.equal((await checkoutApiRequest(path, 'POST', input, staff)).status, 403);
  await assert.rejects(
    recordFailedDeliveryReturn(staffId, id, input),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'FORBIDDEN',
    'STAFF must not write the ADMIN-only received-goods/cost writer',
  );
  assert.equal((await checkoutApiRequest(path, 'POST', input)).status, 401);
  assert.equal((await checkoutApiRequest(path, 'POST', input, { ...admin, csrfToken: '' })).status, 403);
  assert.equal(
    (
      await checkoutApiRequest(
        path,
        'POST',
        { ...input, lines: [{ ...input.lines[0]!, sellableQty: '3' }] },
        admin,
      )
    ).status,
    400,
  );
  const [a, b] = await Promise.all([
    checkoutApiRequest(path, 'POST', input, admin),
    checkoutApiRequest(path, 'POST', input, admin),
  ]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const first = (await a.json()) as { batchId: string; receiptId: string };
  const second = (await b.json()) as { batchId: string; receiptId: string };
  assert.equal(first.batchId, second.batchId);
  assert.equal(first.receiptId, second.receiptId);
  const afterBalance = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(afterBalance);
  assert.equal(BigInt(String(afterBalance.onHand)), BigInt(String(before.onHand)) + 1n);
  assert.equal(String(afterBalance.reserved), String(before.reserved));
  assert.equal(
    await InventoryReceipt.countDocuments({ deliveryReturnBatchId: first.batchId, status: 'POSTED' }),
    1,
  );
  assert.equal(await InventoryMovement.countDocuments({ referenceId: first.receiptId, kind: 'RECEIPT' }), 1);
  assert.equal(await RefundCase.countDocuments({ orderId: id }), 0);
  assert.equal((await Order.findById(id))?.status, 'CANCELLED');
  assert.equal(
    (
      await checkoutApiRequest(
        path,
        'POST',
        { ...input, lines: [{ ...input.lines[0]!, sellableQty: '2' }] },
        admin,
      )
    ).status,
    409,
  );
  const fresh = await Order.findById(id).exec();
  assert.ok(fresh);
  assert.equal(
    (
      await checkoutApiRequest(
        path,
        'POST',
        { ...input, expectedVersion: fresh.version, idempotencyKey: 'TEST-FAIL-RETURN-OVER' },
        admin,
      )
    ).status,
    409,
  );
});
test('failed-delivery return supports unsellable and later sellable batches without double receipt', async () => {
  const f = await placed();
  const id = f.order.id;
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/delivery-failure`,
        'POST',
        { expectedVersion: 2, reason: 'TEST_ONLY thất bại', idempotencyKey: 'TEST-FAIL-MULTIBATCH' },
        admin,
      )
    ).status,
    200,
  );
  const order = await Order.findById(id).exec();
  assert.ok(order);
  const itemId = String(order.items[0]!._id);
  const path = `/api/admin/orders/${id}/failed-delivery-returns`;
  const before = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(before);
  const damaged = {
    expectedVersion: order.version,
    idempotencyKey: 'TEST-FAILED-DAMAGED-BATCH',
    lines: [
      { orderItemId: itemId, receivedQty: '1', sellableQty: '0', conditionNote: 'TEST_ONLY hàng hỏng' },
    ],
  };
  const first = await checkoutApiRequest(path, 'POST', damaged, admin);
  assert.equal(first.status, 200);
  assert.equal(((await first.json()) as { receiptId: string | null }).receiptId, null);
  assert.deepEqual(await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean(), before);
  const updated = await Order.findById(id).exec();
  assert.ok(updated);
  const sellable = {
    expectedVersion: updated.version,
    idempotencyKey: 'TEST-FAILED-GOOD-BATCH',
    lines: [{ orderItemId: itemId, receivedQty: '1', sellableQty: '1', conditionNote: '' }],
  };
  assert.equal((await checkoutApiRequest(path, 'POST', sellable, admin)).status, 200);
  const final = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  assert.ok(final);
  assert.equal(BigInt(String(final.onHand)), BigInt(String(before.onHand)) + 1n);
  const finalOrder = await Order.findById(id).exec();
  assert.ok(finalOrder);
  assert.equal(
    (
      await checkoutApiRequest(
        path,
        'POST',
        { ...sellable, expectedVersion: finalOrder.version, idempotencyKey: 'TEST-FAILED-OVER-BATCH' },
        admin,
      )
    ).status,
    409,
  );
  const list = await checkoutApiRequest(path, 'GET', undefined, admin);
  assert.equal(list.status, 200);
  assert.equal(((await list.json()) as { batches: unknown[] }).batches.length, 2);
});
test('failed-delivery return stock failure rolls back batch, receipt and order fence', async () => {
  const f = await placed();
  const id = f.order.id;
  assert.equal((await status(id, 0, 'PROCESSING')).status, 200);
  assert.equal((await status(id, 1, 'SHIPPING')).status, 200);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/delivery-failure`,
        'POST',
        { expectedVersion: 2, reason: 'TEST_ONLY thất bại', idempotencyKey: 'TEST-FAIL-ROLLBACK' },
        admin,
      )
    ).status,
    200,
  );
  const order = await Order.findById(id).exec();
  assert.ok(order);
  const itemId = String(order.items[0]!._id);
  await InventoryBalance.updateOne(
    { variantId: f.variant.variantId },
    { $set: { openingStatus: 'OPENING_PENDING' } },
  );
  const before = await Order.findById(id).lean();
  const balance = await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean();
  const response = await checkoutApiRequest(
    `/api/admin/orders/${id}/failed-delivery-returns`,
    'POST',
    {
      expectedVersion: order.version,
      idempotencyKey: 'TEST-FAIL-ROLLBACK-BATCH',
      lines: [{ orderItemId: itemId, receivedQty: '1', sellableQty: '1', conditionNote: '' }],
    },
    admin,
  );
  assert.equal(response.status, 409);
  assert.equal(await FailedDeliveryReturn.countDocuments({ orderId: id }), 0);
  assert.deepEqual(await Order.findById(id).lean(), before);
  assert.deepEqual(await InventoryBalance.findOne({ variantId: f.variant.variantId }).lean(), balance);
});
