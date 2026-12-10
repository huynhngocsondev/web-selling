import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Types } from 'mongoose';
import Order from '../../src/models/Order.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import { postSellableReturnReceipt } from '../../src/inventory/return-receipt-service.js';
import { handleReturnedGoods } from '../../src/inventory/return-handling-service.js';
import { recordFailedDeliveryReturn } from '../../src/inventory/failed-delivery-return-service.js';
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

function assertNoCostFields(value: unknown, label: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoCostFields(item, `${label}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    assert.doesNotMatch(
      key,
      /cost|price|amount|vnd|money/i,
      `${label} must not expose cost fields (found ${key})`,
    );
    assertNoCostFields(nested, `${label}.${key}`);
  }
}

let admin: CheckoutTestSession;
let staff: CheckoutTestSession;
let customer: CheckoutTestSession;
let customerId = '';
let adminId = '';
let staffId = '';
let groupId = '';
let localityId = '';
before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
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
  adminId = String(a._id);
  staffId = String(s._id);
  customerId = String(c._id);
  const shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
  groupId = shipping.shippingGroupId;
  localityId = shipping.localityId;
});
after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopCheckoutApiTest();
});

test('receipt of inspected return never automatically adds stock; explicit sellable receipt is atomic and idempotent', async () => {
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
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId,
    wardCode: '00004',
  };
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', quoteInput, customer);
  assert.equal(quoteResponse.status, 200);
  const quote = (await quoteResponse.json()) as { quoteFingerprint: string };
  const placement = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...quoteInput,
      quoteFingerprint: quote.quoteFingerprint,
      method: 'COD',
      idempotencyKey: 'TEST-INVENTORY-RETURN-ORDER',
    },
    customer,
  );
  assert.equal(placement.status, 201);
  const placed = (await placement.json()) as { order: { id: string } };
  const orderId = placed.order.id;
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
  const lineId = String(order.items[0]!._id);
  const created = await checkoutApiRequest(
    `/api/orders/${orderId}/return-requests`,
    'POST',
    {
      type: 'RETURN_DELIVERED',
      expectedOrderVersion: order.version,
      idempotencyKey: 'TEST-INVENTORY-RETURN',
      lines: [
        {
          orderItemId: lineId,
          requestedQty: '2',
          reason: 'DEFECTIVE_PRODUCT',
          description: 'TEST_ONLY',
          explanation: 'TEST_ONLY không thấy trong ảnh',
          visibleDefect: false,
          evidenceIds: [],
        },
      ],
    },
    customer,
  );
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as { id: string };
  const base = `/api/admin/return-requests/${id}`;
  const adminHandling = `/api/admin/inventory/return-handling/${id}`;
  const staffHandling = `/api/staff/inventory/return-handling/${id}`;
  const stock = {
    lines: [{ orderItemId: lineId, receivedQty: '1', sellableQty: '1', unsellableQty: '0', note: '' }],
  };
  assert.equal((await checkoutApiRequest(adminHandling, 'POST', stock)).status, 401);
  assert.equal((await checkoutApiRequest(adminHandling, 'POST', stock, customer)).status, 403);
  assert.equal((await checkoutApiRequest(adminHandling, 'POST', stock, admin)).status, 404);
  assert.equal(
    (
      await checkoutApiRequest(
        `${base}/review`,
        'POST',
        {
          expectedVersion: 0,
          idempotencyKey: 'TEST-INVENTORY-REVIEW',
          lines: [{ orderItemId: lineId, approvedQty: '2', decisionReason: '' }],
        },
        admin,
      )
    ).status,
    200,
  );
  const before = await InventoryBalance.findOne({ variantId: variant.variantId }).lean();
  assert.ok(before);
  assert.equal(
    (
      await checkoutApiRequest(
        `${base}/inspect`,
        'POST',
        {
          expectedVersion: 1,
          idempotencyKey: 'TEST-INVENTORY-INSPECT',
          lines: [
            {
              orderItemId: lineId,
              receivedQty: '1',
              acceptedQty: '1',
              storeFault: true,
              inspectionReason: 'TEST_ONLY nhận một phần',
            },
          ],
        },
        admin,
      )
    ).status,
    200,
  );
  assert.deepEqual(await InventoryBalance.findOne({ variantId: variant.variantId }).lean(), before);
  await assert.rejects(
    postSellableReturnReceipt(staffId, id, { lines: [{ orderItemId: lineId, sellableQty: '1' }] }),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'FORBIDDEN',
    'STAFF must not use the legacy ADMIN-only posted receipt writer',
  );
  await assert.rejects(
    handleReturnedGoods({ id: new Types.ObjectId(customerId), role: 'CUSTOMER' }, id, stock),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'FORBIDDEN',
    'CUSTOMER must not post inventory handling',
  );
  assert.equal(
    (
      await checkoutApiRequest(
        adminHandling,
        'POST',
        { lines: [{ ...stock.lines[0], sellableQty: '2' }] },
        admin,
      )
    ).status,
    400,
  );
  const queue = await checkoutApiRequest('/api/staff/inventory/return-handling', 'GET', undefined, staff);
  assert.equal(queue.status, 200);
  const queueBody = (await queue.json()) as {
    requests: Array<{
      requestId: string;
      orderId: string;
      orderCode: string;
      lines: Array<Record<string, unknown>>;
    }>;
  };
  const queued = queueBody.requests.find((entry) => entry.requestId === id);
  assert.ok(queued, 'approved but unhandled return must appear in the STAFF inventory queue');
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
  assert.equal(queued.lines[0]!.inspectedReceivedQty, '1');
  assert.equal(
    queued.lines[0]!.remainingQty,
    '2',
    'queue reports the approved capacity before any posted handling',
  );
  assertNoCostFields(queueBody, 'staff return queue');
  const [a, b] = await Promise.all([
    checkoutApiRequest(adminHandling, 'POST', stock, admin),
    checkoutApiRequest(staffHandling, 'POST', stock, staff),
  ]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const [first, second] = (await Promise.all([a.json(), b.json()])) as Array<{
    handling: { id: string; receiptId: string };
  }>;
  assert.equal(first!.handling.id, second!.handling.id);
  assert.equal(first!.handling.receiptId, second!.handling.receiptId);
  // The STAFF-facing post is one of the two winning writes; its cost event must
  // come from the original issued snapshot, not from any STAFF-entered price.
  const staffSnapshot = await IssuedLineCostSnapshot.findOne({
    orderId,
    orderItemId: new Types.ObjectId(lineId),
  }).exec();
  assert.ok(staffSnapshot);
  const staffReceipt = await InventoryReceipt.findById(first!.handling.receiptId).exec();
  const staffReceiptLine = staffReceipt?.lines.find((line) => String(line.returnOrderItemId) === lineId);
  assert.ok(staffReceiptLine);
  const staffCostEvent = await InventoryCostEvent.findOne({
    sourceType: 'RETURN_HANDLING',
    sourceId: new Types.ObjectId(first!.handling.id),
    eventKind: 'RETURN_SELLABLE',
  }).exec();
  assert.ok(staffCostEvent, 'STAFF return handling must record a cost event from the original snapshot');
  assert.equal(staffCostEvent.sourceLineId?.toString(), String(staffReceiptLine._id));
  assert.equal(staffCostEvent.costState, staffSnapshot.costState);
  assert.equal(staffCostEvent.deltaCostVnd, staffSnapshot.allocatedCostVnd);
  assert.equal(staffCostEvent.costSource, 'GROUNDED');
  assertNoCostFields(first, 'return handling DTO');
  assertNoCostFields(second, 'replayed return handling DTO');
  const queueAfter = await checkoutApiRequest(
    '/api/staff/inventory/return-handling',
    'GET',
    undefined,
    staff,
  );
  assert.equal(queueAfter.status, 200);
  const afterBody = (await queueAfter.json()) as { requests: Array<{ requestId: string }> };
  assert.equal(
    afterBody.requests.some((entry) => entry.requestId === id),
    false,
  );
  const afterBalance = await InventoryBalance.findOne({ variantId: variant.variantId }).lean();
  assert.ok(afterBalance);
  assert.equal(BigInt(String(afterBalance.onHand)), BigInt(String(before.onHand)) + 1n);
  assert.equal(String(afterBalance.reserved), String(before.reserved));
  assert.equal(
    await InventoryReceipt.countDocuments({ returnHandlingId: first!.handling.id, status: 'POSTED' }),
    1,
  );
  assert.equal(
    await InventoryMovement.countDocuments({ referenceId: first!.handling.receiptId, kind: 'RECEIPT' }),
    1,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        adminHandling,
        'POST',
        { lines: [{ ...stock.lines[0], note: 'TEST_ONLY different handling' }] },
        admin,
      )
    ).status,
    409,
  );
});

async function placeCodOrder(idempotencyPrefix: string, terminal: 'COMPLETED' | 'SHIPPING' = 'COMPLETED') {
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
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId,
    wardCode: '00004',
  };
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', quoteInput, customer);
  assert.equal(quoteResponse.status, 200);
  const quote = (await quoteResponse.json()) as { quoteFingerprint: string };
  const placement = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...quoteInput,
      quoteFingerprint: quote.quoteFingerprint,
      method: 'COD',
      idempotencyKey: `${idempotencyPrefix}-ORDER`,
    },
    customer,
  );
  assert.equal(placement.status, 201);
  const placed = (await placement.json()) as { order: { id: string } };
  const orderId = placed.order.id;
  const transitions =
    terminal === 'COMPLETED'
      ? [
          [0, 'PROCESSING'],
          [1, 'SHIPPING'],
          [2, 'COMPLETED'],
        ]
      : [
          [0, 'PROCESSING'],
          [1, 'SHIPPING'],
        ];
  for (const [expectedVersion, toStatus] of transitions as ReadonlyArray<readonly [number, string]>) {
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
  return { orderId, order, variant, orderItemId: String(order.items[0]!._id) };
}

test('T010: return handling records InventoryCostEvent from original IssuedLineCostSnapshot and rejects/ignores cost fields in DTO and payload', async () => {
  const f = await placeCodOrder('TEST-T010-HANDLING');
  const snapshot = await IssuedLineCostSnapshot.findOne({
    orderId: f.orderId,
    orderItemId: new Types.ObjectId(f.orderItemId),
  }).exec();
  assert.ok(snapshot, 'shipping must create issued line cost snapshot');
  assert.equal(snapshot.costState, 'INCOMPLETE');
  assert.equal(snapshot.allocatedCostVnd, null);

  const created = await checkoutApiRequest(
    `/api/orders/${f.orderId}/return-requests`,
    'POST',
    {
      type: 'RETURN_DELIVERED',
      expectedOrderVersion: f.order.version,
      idempotencyKey: 'TEST-T010-RETURN',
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
  const base = `/api/admin/return-requests/${id}`;
  assert.equal(
    (
      await checkoutApiRequest(
        `${base}/review`,
        'POST',
        {
          expectedVersion: 0,
          idempotencyKey: 'TEST-T010-REVIEW',
          lines: [{ orderItemId: f.orderItemId, approvedQty: '2', decisionReason: '' }],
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
          idempotencyKey: 'TEST-T010-INSPECT',
          lines: [
            {
              orderItemId: f.orderItemId,
              receivedQty: '2',
              acceptedQty: '2',
              storeFault: true,
              inspectionReason: '',
            },
          ],
        },
        admin,
      )
    ).status,
    200,
  );

  const handlingPath = `/api/admin/inventory/return-handling/${id}`;
  const costPayload = {
    lines: [
      {
        orderItemId: f.orderItemId,
        receivedQty: '1',
        sellableQty: '1',
        unsellableQty: '0',
        note: '',
        unitCostVnd: '100',
        costVnd: '100',
      },
    ],
  };
  const rejected = await checkoutApiRequest(handlingPath, 'POST', costPayload, admin);
  assert.equal(rejected.status, 400, 'payload with cost fields must be rejected by strict DTO validation');

  const stock = {
    lines: [{ orderItemId: f.orderItemId, receivedQty: '1', sellableQty: '1', unsellableQty: '0', note: '' }],
  };
  const beforeEvents = await InventoryCostEvent.countDocuments({
    variantId: f.variant.variantId,
    eventKind: 'RETURN_SELLABLE',
  });
  const handled = await checkoutApiRequest(handlingPath, 'POST', stock, admin);
  assert.equal(handled.status, 200);
  const body = (await handled.json()) as { handling: { id: string; receiptId: string | null } };
  assertNoCostFields(body, 'T010 return handling DTO');

  const costEvent = await InventoryCostEvent.findOne({
    variantId: f.variant.variantId,
    sourceType: 'RETURN_HANDLING',
    sourceId: new Types.ObjectId(body.handling.id),
    eventKind: 'RETURN_SELLABLE',
  }).exec();
  assert.ok(costEvent, 'return handling must write RETURN_SELLABLE InventoryCostEvent');
  assert.ok(body.handling.receiptId, 'sellable handling must create receipt');
  const receipt = await InventoryReceipt.findById(body.handling.receiptId).exec();
  assert.ok(receipt);
  const receiptLine = receipt.lines.find((line) => String(line.returnOrderItemId) === f.orderItemId);
  assert.ok(receiptLine, 'receipt must contain returned sellable line');
  assert.equal(
    costEvent.sourceLineId?.toString(),
    String(receiptLine._id),
    'cost event sourceLineId must point at receipt line created for sellable stock',
  );
  assert.equal(costEvent.deltaQuantity, 1n);
  assert.equal(
    costEvent.costState,
    'INCOMPLETE',
    'unknown original snapshot keeps cost unknown; no staff-entered purchase price required',
  );
  assert.equal(costEvent.deltaCostVnd, null);
  assert.equal(costEvent.costAfter, null);
  assert.equal(costEvent.costSource, 'GROUNDED');
  assert.equal(
    await InventoryCostEvent.countDocuments({ variantId: f.variant.variantId, eventKind: 'RETURN_SELLABLE' }),
    beforeEvents + 1,
  );
});

test('T010: postSellableReturnReceipt legacy writer records original snapshot cost event and rejects cost fields in payload', async () => {
  const f = await placeCodOrder('TEST-T010-LEGACY');
  const snapshot = await IssuedLineCostSnapshot.findOne({
    orderId: f.orderId,
    orderItemId: new Types.ObjectId(f.orderItemId),
  }).exec();
  assert.ok(snapshot);

  const created = await checkoutApiRequest(
    `/api/orders/${f.orderId}/return-requests`,
    'POST',
    {
      type: 'RETURN_DELIVERED',
      expectedOrderVersion: f.order.version,
      idempotencyKey: 'TEST-T010-LEGACY-RETURN',
      lines: [
        {
          orderItemId: f.orderItemId,
          requestedQty: '1',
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
  const base = `/api/admin/return-requests/${id}`;
  assert.equal(
    (
      await checkoutApiRequest(
        `${base}/review`,
        'POST',
        {
          expectedVersion: 0,
          idempotencyKey: 'TEST-T010-LEGACY-REVIEW',
          lines: [{ orderItemId: f.orderItemId, approvedQty: '1', decisionReason: '' }],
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
          idempotencyKey: 'TEST-T010-LEGACY-INSPECT',
          lines: [
            {
              orderItemId: f.orderItemId,
              receivedQty: '1',
              acceptedQty: '1',
              storeFault: true,
              inspectionReason: '',
            },
          ],
        },
        admin,
      )
    ).status,
    200,
  );

  await assert.rejects(
    postSellableReturnReceipt(adminId, id, {
      lines: [{ orderItemId: f.orderItemId, sellableQty: '1', unitCostVnd: '100' }],
    }),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'status' in error &&
      'code' in error &&
      (error as { status?: number; code?: string }).status === 400 &&
      (error as { code?: string }).code === 'ORDER_INVALID_INPUT',
    'legacy return receipt payload must reject unknown cost fields',
  );

  const result = await postSellableReturnReceipt(adminId, id, {
    lines: [{ orderItemId: f.orderItemId, sellableQty: '1' }],
  });
  assert.equal(result.idempotent, false);
  const receipt = await InventoryReceipt.findById(result.receiptId).exec();
  assert.ok(receipt);
  const receiptLine = receipt.lines.find((line) => String(line.returnOrderItemId) === f.orderItemId);
  assert.ok(receiptLine);
  const costEvent = await InventoryCostEvent.findOne({
    variantId: f.variant.variantId,
    sourceType: 'RETURN_RECEIPT',
    sourceId: new Types.ObjectId(result.receiptId),
    eventKind: 'RETURN_SELLABLE',
  }).exec();
  assert.ok(costEvent, 'legacy sellable receipt must write RETURN_SELLABLE InventoryCostEvent');
  assert.equal(costEvent.sourceLineId?.toString(), String(receiptLine._id));
  assert.equal(costEvent.deltaQuantity, 1n);
  assert.equal(costEvent.costState, 'INCOMPLETE');
  assert.equal(costEvent.deltaCostVnd, null);
  assert.equal(costEvent.costAfter, null);
  assert.equal(costEvent.costSource, 'GROUNDED');
});

test('T010: recordFailedDeliveryReturn uses original snapshot cost, rejects cost fields, and enforces ADMIN-only access', async () => {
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
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId,
    wardCode: '00004',
  };
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', quoteInput, customer);
  assert.equal(quoteResponse.status, 200);
  const quote = (await quoteResponse.json()) as { quoteFingerprint: string };
  const placement = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...quoteInput,
      quoteFingerprint: quote.quoteFingerprint,
      method: 'COD',
      idempotencyKey: 'TEST-T010-FDR-ORDER',
    },
    customer,
  );
  assert.equal(placement.status, 201);
  const {
    order: { id: orderId },
  } = (await placement.json()) as { order: { id: string } };
  for (const [expectedVersion, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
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
  const shippingOrder = await Order.findById(orderId).exec();
  assert.ok(shippingOrder);
  const orderItemId = String(shippingOrder.items[0]!._id);
  const snapshot = await IssuedLineCostSnapshot.findOne({
    orderId,
    orderItemId: new Types.ObjectId(orderItemId),
  }).exec();
  assert.ok(snapshot, 'shipping must create issued line cost snapshot');
  assert.equal(snapshot.costState, 'INCOMPLETE');

  // Move COD order to DELIVERY_FAILED state (required before failed-delivery return).
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${orderId}/delivery-failure`,
        'POST',
        {
          expectedVersion: shippingOrder.version,
          reason: 'TEST_ONLY giao thất bại',
          idempotencyKey: 'TEST-T010-FDR-FAIL',
        },
        admin,
      )
    ).status,
    200,
  );
  const failedOrder = await Order.findById(orderId).exec();
  assert.ok(failedOrder);
  assert.equal(failedOrder.status, 'CANCELLED');
  assert.equal(failedOrder.cancelReason, 'DELIVERY_FAILED');

  const path = `/api/admin/orders/${orderId}/failed-delivery-returns`;
  const payload = {
    expectedVersion: failedOrder.version,
    idempotencyKey: 'TEST-T010-FDR-BATCH',
    lines: [{ orderItemId, receivedQty: '1', sellableQty: '1', conditionNote: '' }],
  };
  assert.equal(
    (await checkoutApiRequest(path, 'POST', payload)).status,
    401,
    'unauthenticated must be rejected',
  );
  assert.equal(
    (await checkoutApiRequest(path, 'POST', payload, staff)).status,
    403,
    'STAFF must be rejected',
  );
  assert.equal(
    (await checkoutApiRequest(path, 'POST', payload, customer)).status,
    403,
    'CUSTOMER must be rejected',
  );
  await assert.rejects(
    recordFailedDeliveryReturn(staffId, orderId, payload),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'FORBIDDEN',
    'STAFF must not call failed-delivery return writer directly',
  );

  const costPayload = {
    ...payload,
    lines: [{ ...payload.lines[0], unitCostVnd: '100', costVnd: '100', allocatedCostVnd: '100' }],
  };
  assert.equal(
    (await checkoutApiRequest(path, 'POST', costPayload, admin)).status,
    400,
    'cost fields in DTO must be rejected',
  );

  const response = await checkoutApiRequest(path, 'POST', payload, admin);
  if (response.status !== 200) {
    const errBody = await response.text();
    assert.fail(`expected 200, got ${response.status}: ${errBody}`);
  }
  const body = (await response.json()) as { batchId: string; receiptId: string | null; idempotent: boolean };
  assert.equal(body.idempotent, false);
  assert.ok(body.receiptId, 'sellable failed-delivery return must create receipt');
  assertNoCostFields(body, 'failed-delivery return response DTO');

  const receipt = await InventoryReceipt.findById(body.receiptId).exec();
  assert.ok(receipt);
  const receiptLine = receipt.lines.find((line) => String(line.returnOrderItemId) === orderItemId);
  assert.ok(receiptLine);
  const costEvent = await InventoryCostEvent.findOne({
    variantId: variant.variantId,
    sourceType: 'FAILED_DELIVERY_RETURN',
    sourceId: new Types.ObjectId(body.batchId),
    eventKind: 'RETURN_SELLABLE',
  }).exec();
  assert.ok(
    costEvent,
    'failed-delivery return must write RETURN_SELLABLE InventoryCostEvent from original snapshot',
  );
  assert.equal(costEvent.sourceLineId?.toString(), String(receiptLine._id));
  assert.equal(costEvent.deltaQuantity, 1n);
  assert.equal(
    costEvent.costState,
    'INCOMPLETE',
    'unknown issued snapshot keeps cost unknown; no STAFF purchase price required',
  );
  assert.equal(costEvent.deltaCostVnd, null);
  assert.equal(costEvent.costAfter, null);
  assert.equal(costEvent.costSource, 'GROUNDED');
});

test('T016: in-transit projection reflects partial failed-delivery return and enforces role/permission boundaries', async () => {
  const f = await placeCodOrder('TEST-T016-INTRANSIT');
  const inTransitPath = `/api/admin/inventory/in-transit?orderId=${f.orderId}`;

  // Before delivery failure, order is COMPLETED; in-transit read service rejects non-shipping/cancelled-delivery-failed states as invalid for projection.
  // T016 API permission boundary is still verifiable.
  assert.equal(
    (await checkoutApiRequest(inTransitPath, 'GET', undefined)).status,
    401,
    'unauthenticated in-transit must be rejected',
  );
  assert.equal(
    (await checkoutApiRequest(inTransitPath, 'GET', undefined, staff)).status,
    403,
    'STAFF must not read in-transit cost projection',
  );
  assert.equal(
    (await checkoutApiRequest(inTransitPath, 'GET', undefined, customer)).status,
    403,
    'CUSTOMER must not read in-transit projection',
  );

  // Create a separate SHIPPING order for projection assertions.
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
  await InventoryCostBalance.updateOne(
    { variantId: new Types.ObjectId(variant.variantId) },
    {
      $set: {
        onHandQuantitySnapshot: 10n,
        onHandCostVnd: 1_000_003n,
        costState: 'KNOWN',
        version: 1,
        costSource: 'GROUNDED',
      },
    },
    { upsert: true },
  ).exec();
  const cart = await addCheckoutCartLine(customerId, variant.variantId);
  const quoteInput = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId,
    wardCode: '00004',
  };
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', quoteInput, customer);
  assert.equal(quoteResponse.status, 200);
  const { quoteFingerprint } = (await quoteResponse.json()) as { quoteFingerprint: string };
  const placement = await checkoutApiRequest(
    '/api/orders',
    'POST',
    { ...quoteInput, quoteFingerprint, method: 'COD', idempotencyKey: 'TEST-T016-SHIPPING' },
    customer,
  );
  assert.equal(placement.status, 201);
  const placed = (await placement.json()) as { order: { id: string } };
  const orderId = placed.order.id;
  for (const [expectedVersion, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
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

  const shippingProjection = await checkoutApiRequest(
    `/api/admin/inventory/in-transit?orderId=${orderId}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(shippingProjection.status, 200);
  const shippingBody = (await shippingProjection.json()) as {
    orderId: string;
    items: Array<{
      issuedQty: string;
      deliveredQty: string;
      returnedQty: string;
      lostQty: string;
      unresolvedQty: string;
      costState: string;
      unresolvedCostVnd: string | null;
    }>;
  };
  assert.equal(shippingBody.items.length, 1);
  assert.equal(shippingBody.items[0]!.issuedQty, '2');
  assert.equal(shippingBody.items[0]!.deliveredQty, '0');
  assert.equal(shippingBody.items[0]!.returnedQty, '0');
  assert.equal(shippingBody.items[0]!.lostQty, '0');
  assert.equal(shippingBody.items[0]!.unresolvedQty, '2');
  assert.equal(shippingBody.items[0]!.costState, 'KNOWN');

  // Delivery failure makes order eligible for in-transit reconciliation projection.
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${orderId}/delivery-failure`,
        'POST',
        {
          expectedVersion: 2,
          reason: 'TEST_ONLY giao thất bại',
          idempotencyKey: 'TEST-T016-FAIL',
        },
        admin,
      )
    ).status,
    200,
  );
  let failed = await Order.findById(orderId).exec();
  assert.ok(failed);
  const orderItemId = String(failed.items[0]!._id);

  const partial = await checkoutApiRequest(
    `/api/admin/orders/${orderId}/failed-delivery-returns`,
    'POST',
    {
      expectedVersion: failed.version,
      idempotencyKey: 'TEST-T016-PARTIAL',
      lines: [{ orderItemId, receivedQty: '1', sellableQty: '1', conditionNote: '' }],
    },
    admin,
  );
  assert.equal(partial.status, 200);

  const afterPartial = await checkoutApiRequest(
    `/api/admin/inventory/in-transit?orderId=${orderId}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(afterPartial.status, 200);
  const partialBody = (await afterPartial.json()) as {
    items: Array<{
      issuedQty: string;
      deliveredQty: string;
      returnedQty: string;
      lostQty: string;
      unresolvedQty: string;
      costState: string;
      unresolvedCostVnd: string | null;
    }>;
  };
  assert.equal(partialBody.items[0]!.issuedQty, '2');
  assert.equal(
    partialBody.items[0]!.returnedQty,
    '1',
    'partial physical receipt must be reflected as returnedQty',
  );
  assert.equal(partialBody.items[0]!.lostQty, '0');
  assert.equal(partialBody.items[0]!.unresolvedQty, '1', 'unresolved quantity must decrease by received qty');
  assert.equal(partialBody.items[0]!.costState, 'KNOWN');
  assert.ok(
    partialBody.items[0]!.unresolvedCostVnd !== null,
    'known issue cost should keep unresolved cost known',
  );

  failed = await Order.findById(orderId).exec();
  assert.ok(failed);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${orderId}/failed-delivery-returns`,
        'POST',
        {
          expectedVersion: failed.version,
          idempotencyKey: 'TEST-T016-FINAL',
          lines: [{ orderItemId, receivedQty: '1', sellableQty: '0', conditionNote: 'TEST_ONLY hỏng' }],
        },
        admin,
      )
    ).status,
    200,
  );

  const afterFinal = await checkoutApiRequest(
    `/api/admin/inventory/in-transit?orderId=${orderId}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(afterFinal.status, 200);
  const finalBody = (await afterFinal.json()) as {
    items: Array<{
      returnedQty: string;
      unresolvedQty: string;
      unresolvedCostVnd: string | null;
      lostQty: string;
    }>;
  };
  assert.equal(
    finalBody.items[0]!.returnedQty,
    '2',
    'damaged received qty also leaves transit as returned/received physical qty',
  );
  assert.equal(finalBody.items[0]!.lostQty, '0');
  assert.equal(finalBody.items[0]!.unresolvedQty, '0');
  assert.equal(finalBody.items[0]!.unresolvedCostVnd, '0');
});
