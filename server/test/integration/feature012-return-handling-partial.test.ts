import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import Order from '../../src/models/Order.js';
import ReturnInventoryHandling from '../../src/models/ReturnInventoryHandling.js';
import { readOrderInTransit } from '../../src/inventory/in-transit-read-service.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import {
  seedTestOnlyShippingFixture,
  type CheckoutTestShippingFixture,
} from '../helpers/checkout-fixtures.js';

type HandlingLineDto = {
  orderItemId: string;
  sku: string;
  receivedQty: string;
  sellableQty: string;
  unsellableQty: string;
  note: string;
};
type HandlingDto = {
  id: string;
  requestId: string;
  orderId: string;
  receiptId: string | null;
  handledAt: string;
  idempotent: boolean;
  lines: HandlingLineDto[];
};
type PlacedOrder = {
  orderId: string;
  orderItemId: string;
  orderSku: string;
  variantId: string;
};

function assertNoMatchingKeys(value: unknown, pattern: RegExp, label: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoMatchingKeys(item, pattern, `${label}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    assert.doesNotMatch(key, pattern, `${label} must not expose ${pattern} fields (found ${key})`);
    assertNoMatchingKeys(nested, pattern, `${label}.${key}`);
  }
}

/** Warehouse DTOs contain no price/amount of any kind. */
function assertNoCostFields(value: unknown, label: string): void {
  assertNoMatchingKeys(value, /cost|price|amount|vnd|money/i, label);
}

/** Request details do carry refund amounts; only inventory cost data must stay hidden. */
function assertNoWarehouseCostFields(value: unknown, label: string): void {
  assertNoMatchingKeys(value, /cost/i, label);
}

function partialPayload(orderItemId: string, note: string) {
  return { lines: [{ orderItemId, receivedQty: '2', sellableQty: '1', unsellableQty: '1', note }] };
}

function expectedFingerprint(payload: ReturnType<typeof partialPayload>): string {
  return createHash('sha256')
    .update(
      JSON.stringify(
        payload.lines.map((line) => ({
          orderItemId: line.orderItemId.toLowerCase(),
          receivedQty: line.receivedQty,
          sellableQty: line.sellableQty,
          unsellableQty: line.unsellableQty,
          note: line.note.trim(),
        })),
      ),
    )
    .digest('hex');
}

let admin: CheckoutTestSession;
let staff: CheckoutTestSession;
let customer: CheckoutTestSession;
let adminId = '';
let staffId = '';
let customerId = '';
let shipping: CheckoutTestShippingFixture;

before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
  await Promise.all([
    InventoryCostBalance.init(),
    InventoryCostEvent.init(),
    IssuedLineCostSnapshot.init(),
    ReturnInventoryHandling.init(),
  ]);
  const [a, s, c] = await Promise.all([
    createCheckoutUser('ADMIN'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('CUSTOMER'),
  ]);
  [admin, staff, customer] = await Promise.all([
    loginCheckoutUser(a.email),
    loginCheckoutUser(s.email),
    loginCheckoutUser(c.email),
  ]);
  [adminId, staffId, customerId] = [String(a._id), String(s._id), String(c._id)];
  shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
});

after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopCheckoutApiTest();
});

/** Same style as addCheckoutCartLine, but this scenario needs exactly three units on one line. */
async function addThreeUnitCartLine(
  userId: string,
  variantId: string,
): Promise<{ cartId: string; version: number }> {
  const Cart = (await import('../../src/models/Cart.js')).default;
  let cart = await Cart.findOne({
    ownerType: 'CUSTOMER',
    userId: new mongoose.Types.ObjectId(userId),
    state: 'ACTIVE',
  }).exec();
  if (!cart)
    cart = await Cart.create({ ownerType: 'CUSTOMER', userId, state: 'ACTIVE', items: [], version: 0 });
  cart.items.push({
    variantId: new mongoose.Types.ObjectId(variantId),
    quantity: 3n,
    skuSnapshot: 'TEST_ONLY-SKU',
    productNameSnapshot: 'TEST_ONLY cart line',
    productSlugSnapshot: 'test-only-cart-line',
    variantAttributesSnapshot: new Map(),
    priceAtAddVnd: 1n,
    addedAt: new Date(),
    updatedAt: new Date(),
  });
  cart.version += 1;
  await cart.save();
  return { cartId: String(cart._id), version: cart.version };
}

async function placeCompletedCodOrder(idempotencyPrefix: string, priced = false): Promise<PlacedOrder> {
  const variant = await createCheckoutVariant();
  if (priced) {
    await InventoryCostBalance.create({
      variantId: variant.variantId,
      onHandQuantitySnapshot: 10n,
      onHandCostVnd: 1_000_003n,
      costState: 'KNOWN',
      version: 1,
    });
  }
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        { shippingGroupId: shipping.shippingGroupId },
        admin,
      )
    ).status,
    200,
  );
  const cart = await addThreeUnitCartLine(customerId, variant.variantId);
  const address = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: shipping.localityId,
    wardCode: '00004',
  };
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', address, customer);
  assert.equal(quoteResponse.status, 200);
  const { quoteFingerprint } = (await quoteResponse.json()) as { quoteFingerprint: string };
  const placement = await checkoutApiRequest(
    '/api/orders',
    'POST',
    { ...address, quoteFingerprint, method: 'COD', idempotencyKey: `${idempotencyPrefix}-ORDER` },
    customer,
  );
  assert.equal(placement.status, 201);
  const {
    order: { id: orderId },
  } = (await placement.json()) as { order: { id: string } };
  for (const [expectedVersion, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
    [2, 'COMPLETED'],
  ] as const) {
    assert.equal(
      (
        await checkoutApiRequest(
          `/api/admin/orders/${orderId}/status`,
          'PATCH',
          { expectedVersion, toStatus },
          admin,
        )
      ).status,
      200,
    );
  }
  const order = await Order.findById(orderId).exec();
  assert.ok(order);
  const item = order.items[0];
  assert.ok(item);
  assert.equal(item.quantity, 3n, 'fixture must deliver exactly three units');
  return { orderId, orderItemId: String(item._id), orderSku: String(item.sku), variantId: variant.variantId };
}

async function createReturnRequest(f: PlacedOrder, keyPrefix: string): Promise<string> {
  const order = await Order.findById(f.orderId).exec();
  assert.ok(order);
  const created = await checkoutApiRequest(
    `/api/orders/${f.orderId}/return-requests`,
    'POST',
    {
      type: 'RETURN_DELIVERED',
      expectedOrderVersion: order.version,
      idempotencyKey: `${keyPrefix}-RETURN`,
      lines: [
        {
          orderItemId: f.orderItemId,
          requestedQty: '2',
          reason: 'DEFECTIVE_PRODUCT',
          description: 'TEST_ONLY',
          explanation: 'TEST_ONLY',
          visibleDefect: false,
          evidenceIds: [],
        },
      ],
    },
    customer,
  );
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: string };
  return id;
}

async function approveAndInspect(requestId: string, orderItemId: string, keyPrefix: string): Promise<void> {
  const base = `/api/admin/return-requests/${requestId}`;
  assert.equal(
    (
      await checkoutApiRequest(
        `${base}/review`,
        'POST',
        {
          expectedVersion: 0,
          idempotencyKey: `${keyPrefix}-REVIEW`,
          lines: [{ orderItemId, approvedQty: '2', decisionReason: '' }],
        },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `${base}/inspect`,
        'POST',
        {
          expectedVersion: 1,
          idempotencyKey: `${keyPrefix}-INSPECT`,
          lines: [
            {
              orderItemId,
              receivedQty: '2',
              acceptedQty: '2',
              storeFault: true,
              inspectionReason: 'TEST_ONLY nhận hai đơn vị',
            },
          ],
        },
        admin,
      )
    ).status,
    200,
  );
}

test('F012 partial return handling: one sellable + one unsellable posts a single receipt with unknown original cost and is idempotent', async () => {
  const f = await placeCompletedCodOrder('TEST-RHP-UNKNOWN');
  const snapshot = await IssuedLineCostSnapshot.findOne({
    orderId: f.orderId,
    orderItemId: new Types.ObjectId(f.orderItemId),
  }).exec();
  assert.ok(snapshot, 'SHIPPING must capture the original issued line cost snapshot');
  assert.equal(snapshot.quantity, 3n);
  assert.equal(snapshot.costState, 'INCOMPLETE');
  assert.equal(snapshot.allocatedCostVnd, null);

  const requestId = await createReturnRequest(f, 'TEST-RHP-UNKNOWN');
  await approveAndInspect(requestId, f.orderItemId, 'TEST-RHP-UNKNOWN');
  const staffPath = `/api/staff/inventory/return-handling/${requestId}`;
  const adminPath = `/api/admin/inventory/return-handling/${requestId}`;
  const payload = partialPayload(f.orderItemId, 'TEST_ONLY một đơn vị hư hỏng');
  const fingerprint = expectedFingerprint(payload);

  const queueBefore = await checkoutApiRequest(
    '/api/staff/inventory/return-handling',
    'GET',
    undefined,
    staff,
  );
  assert.equal(queueBefore.status, 200);
  const queuedBefore = (await queueBefore.json()) as {
    requests: Array<{ requestId: string; lines: Array<Record<string, unknown>> }>;
  };
  const queued = queuedBefore.requests.find((entry) => entry.requestId === requestId);
  assert.ok(queued, 'approved return must appear in the STAFF warehouse queue before handling');
  assert.equal(queued.lines.length, 1);
  assert.deepEqual(
    Object.keys(queued.lines[0]!).sort(),
    [
      'approvedQty',
      'inspectedReceivedQty',
      'legacySellableQty',
      'orderItemId',
      'productName',
      'remainingQty',
      'sku',
    ].sort(),
  );
  assert.equal(queued.lines[0]!.approvedQty, '2');
  assert.equal(queued.lines[0]!.inspectedReceivedQty, '2');
  assert.equal(queued.lines[0]!.remainingQty, '2');
  assertNoCostFields(queuedBefore, 'STAFF return handling queue');

  assert.equal((await checkoutApiRequest(staffPath, 'POST', payload)).status, 401);
  assert.equal((await checkoutApiRequest(staffPath, 'POST', payload, customer)).status, 403);
  const withPrice = { lines: [{ ...payload.lines[0]!, unitCostVnd: '100', costVnd: '100' }] };
  assert.equal(
    (await checkoutApiRequest(staffPath, 'POST', withPrice, staff)).status,
    400,
    'STAFF must not supply a purchase price; warehouse DTO is strict',
  );

  const beforeStock = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(beforeStock);
  const beforeSellableEvents = await InventoryCostEvent.countDocuments({
    variantId: f.variantId,
    eventKind: 'RETURN_SELLABLE',
  });
  const response = await checkoutApiRequest(staffPath, 'POST', payload, staff);
  if (response.status !== 200)
    assert.fail(`expected 200 from STAFF partial handling, got ${response.status}: ${await response.text()}`);
  const { handling } = (await response.json()) as { handling: HandlingDto };
  assert.equal(handling.idempotent, false);
  assert.equal(handling.requestId, requestId);
  assert.equal(handling.orderId, f.orderId);
  assert.ok(handling.receiptId, 'sellable portion must create a posted receipt');
  assert.deepEqual(handling.lines, [
    {
      orderItemId: f.orderItemId,
      sku: f.orderSku,
      receivedQty: '2',
      sellableQty: '1',
      unsellableQty: '1',
      note: payload.lines[0]!.note,
    },
  ]);
  assertNoCostFields({ handling }, 'STAFF partial handling DTO');

  const record = await ReturnInventoryHandling.findById(handling.id).exec();
  assert.ok(record, 'handling must be persisted as its own immutable record');
  assert.equal(record.fingerprint, fingerprint);
  assert.match(record.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(String(record.requestId), requestId);
  assert.equal(String(record.orderId), f.orderId);
  assert.equal(String(record.receiptId), String(handling.receiptId));
  assert.equal(String(record.actorId), staffId);
  assert.equal(record.lines.length, 1);
  assert.equal(String(record.lines[0]!.orderItemId), f.orderItemId);
  assert.equal(String(record.lines[0]!.variantId), new Types.ObjectId(f.variantId).toString());
  assert.equal(record.lines[0]!.skuSnapshot, f.orderSku);
  assert.equal(record.lines[0]!.receivedQty, 2n);
  assert.equal(record.lines[0]!.sellableQty, 1n);
  assert.equal(record.lines[0]!.unsellableQty, 1n);
  assert.equal(record.lines[0]!.note, payload.lines[0]!.note);
  const schema = ReturnInventoryHandling.schema;
  for (const path of ['requestId', 'orderId', 'receiptId', 'fingerprint', 'lines', 'actorId', 'handledAt']) {
    assert.equal(
      (schema.path(path)?.options as { immutable?: boolean } | undefined)?.immutable,
      true,
      `${path} must be immutable`,
    );
  }
  for (const path of [
    'orderItemId',
    'variantId',
    'skuSnapshot',
    'receivedQty',
    'sellableQty',
    'unsellableQty',
    'note',
  ]) {
    assert.equal(
      (schema.path(`lines.${path}`)?.options as { immutable?: boolean } | undefined)?.immutable,
      true,
      `lines.${path} must be immutable`,
    );
  }

  const receipts = await InventoryReceipt.find({ returnHandlingId: handling.id }).exec();
  assert.equal(receipts.length, 1, 'partial handling must create exactly one posted receipt');
  assert.equal(receipts[0]!.status, 'POSTED');
  assert.equal(receipts[0]!.lines.length, 1, 'unsellable unit must never enter a receipt');
  const receiptLine = receipts[0]!.lines[0]!;
  assert.equal(receiptLine.quantity, 1n);
  assert.equal(String(receiptLine.returnOrderItemId), f.orderItemId);
  assert.equal(receiptLine.skuSnapshot, f.orderSku);
  assert.equal(
    receipts[0]!.lines.reduce((sum, line) => sum + BigInt(String(line.quantity)), 0n),
    1n,
    'the posted receipt quantity must equal only the sellable unit',
  );

  const movements = await InventoryMovement.find({ referenceId: handling.receiptId, kind: 'RECEIPT' }).exec();
  assert.equal(movements.length, 1);
  assert.equal(movements[0]!.deltaOnHand, 1n);
  assert.equal(movements[0]!.reason, 'RETURN_SELLABLE');
  const afterStock = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(afterStock);
  assert.equal(
    BigInt(String(afterStock.onHand)),
    BigInt(String(beforeStock.onHand)) + 1n,
    'only the single sellable unit may increase available stock',
  );
  assert.equal(String(afterStock.reserved), String(beforeStock.reserved));

  const costEvents = await InventoryCostEvent.find({
    sourceType: 'RETURN_HANDLING',
    sourceId: new Types.ObjectId(handling.id),
    eventKind: 'RETURN_SELLABLE',
  }).exec();
  assert.equal(costEvents.length, 1);
  const costEvent = costEvents[0]!;
  assert.equal(costEvent.sourceLineId?.toString(), String(receiptLine._id));
  assert.equal(costEvent.deltaQuantity, 1n);
  assert.equal(costEvent.costState, snapshot.costState, 'unknown issue cost stays unknown');
  assert.equal(
    costEvent.deltaCostVnd,
    snapshot.allocatedCostVnd,
    'no STAFF-entered price may replace the original snapshot',
  );
  assert.equal(costEvent.costAfter, null);
  assert.equal(costEvent.costSource, 'GROUNDED');
  assert.equal(String(costEvent.actorId), staffId);
  assert.equal(
    await InventoryCostEvent.countDocuments({ variantId: f.variantId, eventKind: 'RETURN_SELLABLE' }),
    beforeSellableEvents + 1,
  );

  const replay = await checkoutApiRequest(adminPath, 'POST', payload, admin);
  assert.equal(replay.status, 200);
  const replayBody = (await replay.json()) as { handling: HandlingDto };
  assert.equal(replayBody.handling.id, handling.id);
  assert.equal(replayBody.handling.receiptId, handling.receiptId);
  assert.equal(replayBody.handling.idempotent, true);
  assertNoCostFields(replayBody, 'ADMIN replay DTO');
  assert.equal(await ReturnInventoryHandling.countDocuments({ requestId: new Types.ObjectId(requestId) }), 1);
  assert.equal(await InventoryReceipt.countDocuments({ returnHandlingId: handling.id }), 1);
  assert.equal(
    await InventoryCostEvent.countDocuments({ variantId: f.variantId, eventKind: 'RETURN_SELLABLE' }),
    beforeSellableEvents + 1,
  );

  const different = {
    lines: [{ ...payload.lines[0]!, sellableQty: '0', unsellableQty: '2', note: 'TEST_ONLY khác' }],
  };
  const conflict = await checkoutApiRequest(adminPath, 'POST', different, admin);
  assert.equal(conflict.status, 409);
  assert.equal(
    ((await conflict.json()) as { error?: { code?: string } }).error?.code,
    'RETURN_HANDLING_ALREADY_RECORDED',
  );
  assert.equal(await ReturnInventoryHandling.countDocuments({ requestId: new Types.ObjectId(requestId) }), 1);
  assert.equal(await InventoryReceipt.countDocuments({ returnHandlingId: handling.id }), 1);

  const queueAfter = await checkoutApiRequest(
    '/api/staff/inventory/return-handling',
    'GET',
    undefined,
    staff,
  );
  assert.equal(queueAfter.status, 200);
  const queuedAfter = (await queueAfter.json()) as { requests: Array<{ requestId: string }> };
  assert.equal(
    queuedAfter.requests.some((entry) => entry.requestId === requestId),
    false,
    'a handled request must leave the STAFF queue',
  );

  const adminDetailResponse = await checkoutApiRequest(
    `/api/admin/return-requests/${requestId}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(adminDetailResponse.status, 200);
  const adminDetail = (await adminDetailResponse.json()) as {
    request: {
      history: unknown[];
      stockReceipt: { lines: Array<Record<string, unknown>> } | null;
      inventoryHandling: {
        id: string;
        receiptId: string | null;
        lines: Array<Record<string, unknown>>;
      } | null;
    };
  };
  assert.ok(adminDetail.request.history.length >= 3, 'ADMIN detail must expose workflow history');
  assert.ok(adminDetail.request.inventoryHandling, 'ADMIN detail must expose warehouse handling');
  assert.equal(String(adminDetail.request.inventoryHandling.id), handling.id);
  assert.equal(adminDetail.request.inventoryHandling.receiptId, String(handling.receiptId));
  assert.deepEqual(
    Object.keys(adminDetail.request.inventoryHandling.lines[0]!).sort(),
    ['note', 'orderItemId', 'receivedQty', 'sellableQty', 'unsellableQty'].sort(),
  );
  assert.equal(adminDetail.request.inventoryHandling.lines[0]!.receivedQty, '2');
  assert.equal(adminDetail.request.inventoryHandling.lines[0]!.sellableQty, '1');
  assert.equal(adminDetail.request.inventoryHandling.lines[0]!.unsellableQty, '1');
  assert.equal(
    adminDetail.request.stockReceipt,
    null,
    'the handling writer links its receipt by returnHandlingId; receipt identity is exposed by inventoryHandling.receiptId',
  );
  assertNoWarehouseCostFields(adminDetail, 'ADMIN request detail');

  const customerResponse = await checkoutApiRequest(
    `/api/orders/${f.orderId}/return-requests`,
    'GET',
    undefined,
    customer,
  );
  assert.equal(customerResponse.status, 200);
  const customerBody = (await customerResponse.json()) as {
    requests: Array<{
      id: string;
      history: unknown[];
      inventoryHandling: unknown;
      stockReceipt: { lines: Array<Record<string, unknown>> } | null;
    }>;
  };
  const own = customerBody.requests.find((entry) => entry.id === requestId);
  assert.ok(own, 'CUSTOMER must see own return request');
  assert.ok(own.history.length >= 3, 'CUSTOMER detail must expose workflow history');
  assert.equal(
    own.stockReceipt,
    null,
    'legacy returnRequestId receipt is not present for a handling-created receipt',
  );
  assert.equal(
    own.inventoryHandling,
    null,
    'customer read model intentionally omits the ADMIN/STAFF-only warehouse handling detail',
  );
  assertNoWarehouseCostFields(customerBody, 'CUSTOMER request detail');

  // Hàng trả sau khi giao thành công là hàng đã giao, không phải hàng đang giao.
  // ReturnInventoryHandling không được đưa vào in-transit projection; không sửa source để ép đưa vào.
  const transitResponse = await checkoutApiRequest(
    `/api/admin/inventory/in-transit?orderId=${f.orderId}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(transitResponse.status, 200);
  const transit = (await transitResponse.json()) as {
    items: Array<{
      issuedQty: string;
      deliveredQty: string;
      returnedQty: string;
      lostQty: string;
      unresolvedQty: string;
    }>;
  };
  assert.equal(transit.items.length, 1);
  assert.equal(transit.items[0]!.issuedQty, '3');
  assert.equal(transit.items[0]!.deliveredQty, '3');
  assert.equal(transit.items[0]!.returnedQty, '0');
  assert.equal(transit.items[0]!.lostQty, '0');
  assert.equal(transit.items[0]!.unresolvedQty, '0');
  const directTransit = await readOrderInTransit(adminId, f.orderId);
  assert.equal(directTransit.items[0]!.deliveredQty, '3');
  assert.equal(directTransit.items[0]!.unresolvedQty, '0');
  assert.equal(directTransit.items[0]!.returnedQty, '0');
});

test('F012 partial return handling: RETURN_SELLABLE cost is reallocated from the original priced issue snapshot, never from the submitted payload', async () => {
  const f = await placeCompletedCodOrder('TEST-RHP-KNOWN', true);
  const snapshot = await IssuedLineCostSnapshot.findOne({
    orderId: f.orderId,
    orderItemId: new Types.ObjectId(f.orderItemId),
  }).exec();
  assert.ok(snapshot);
  assert.equal(snapshot.quantity, 3n);
  assert.equal(snapshot.costState, 'KNOWN');
  assert.equal(snapshot.allocatedCostVnd, 300_000n, '1_000_003 VND / 10 units x 3 issued units');

  const requestId = await createReturnRequest(f, 'TEST-RHP-KNOWN');
  await approveAndInspect(requestId, f.orderItemId, 'TEST-RHP-KNOWN');
  const payload = partialPayload(f.orderItemId, 'TEST_ONLY hỏng một đơn vị');
  const adminPath = `/api/admin/inventory/return-handling/${requestId}`;
  const beforeStock = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(beforeStock);
  const costBefore = await InventoryCostBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(costBefore);
  assert.equal(BigInt(String(costBefore.onHandQuantitySnapshot)), 7n);
  assert.equal(BigInt(String(costBefore.onHandCostVnd)), 700_003n);

  const response = await checkoutApiRequest(adminPath, 'POST', payload, admin);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { handling: HandlingDto };
  assert.equal(body.handling.idempotent, false);
  assertNoCostFields(body, 'ADMIN partial handling DTO');
  const record = await ReturnInventoryHandling.findById(body.handling.id).exec();
  assert.ok(record);
  assert.equal(record.fingerprint, expectedFingerprint(payload));
  assert.equal(record.lines[0]!.receivedQty, 2n);
  assert.equal(record.lines[0]!.sellableQty, 1n);
  assert.equal(record.lines[0]!.unsellableQty, 1n);

  const receipt = await InventoryReceipt.findById(body.handling.receiptId).exec();
  assert.ok(receipt);
  assert.equal(receipt.lines.length, 1);
  assert.equal(receipt.lines[0]!.quantity, 1n);
  const costEvent = await InventoryCostEvent.findOne({
    sourceType: 'RETURN_HANDLING',
    sourceId: new Types.ObjectId(body.handling.id),
    eventKind: 'RETURN_SELLABLE',
  }).exec();
  assert.ok(costEvent);
  assert.equal(costEvent.sourceLineId?.toString(), String(receipt.lines[0]!._id));
  assert.equal(costEvent.deltaQuantity, 1n);
  assert.equal(costEvent.costState, 'KNOWN');
  assert.equal(
    costEvent.deltaCostVnd,
    100_000n,
    'first returned unit carries 300000/3 from the issue snapshot',
  );
  assert.equal(costEvent.costAfter, 800_003n);
  assert.equal(costEvent.costSource, 'GROUNDED');

  const afterStock = await InventoryBalance.findOne({ variantId: f.variantId }).lean();
  assert.ok(afterStock);
  assert.equal(BigInt(String(afterStock.onHand)), BigInt(String(beforeStock.onHand)) + 1n);
  const costAfter = await InventoryCostBalance.findOne({ variantId: f.variantId }).lean();
  assert.equal(BigInt(String(costAfter?.onHandQuantitySnapshot)), 8n);
  assert.equal(BigInt(String(costAfter?.onHandCostVnd)), 800_003n);

  const replay = await checkoutApiRequest(adminPath, 'POST', payload, admin);
  assert.equal(replay.status, 200);
  const replayBody = (await replay.json()) as { handling: HandlingDto };
  assert.equal(replayBody.handling.id, body.handling.id);
  assert.equal(replayBody.handling.idempotent, true);
  assert.equal(
    await InventoryCostEvent.countDocuments({
      sourceType: 'RETURN_HANDLING',
      sourceId: new Types.ObjectId(body.handling.id),
      eventKind: 'RETURN_SELLABLE',
    }),
    1,
  );
  assert.equal(
    await InventoryReceipt.countDocuments({ returnHandlingId: new Types.ObjectId(body.handling.id) }),
    1,
  );
});
