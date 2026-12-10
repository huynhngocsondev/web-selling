import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { config } from '../../src/config.js';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import DeliveryLossBatch from '../../src/models/DeliveryLossBatch.js';
import FailedDeliveryReturn from '../../src/models/FailedDeliveryReturn.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import {
  addCheckoutCartLine,
  checkoutApiRequest,
  createCheckoutUser,
  createCheckoutVariant,
  getCheckoutApiTestBaseUrl,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';
import {
  seedTestOnlyShippingFixture,
  type CheckoutTestShippingFixture,
} from '../helpers/checkout-fixtures.js';

/** Seeded once per file: the fixture always inserts a fresh CURRENT locality catalog version. */
let sharedShipping: CheckoutTestShippingFixture | undefined;

async function withoutCsrf(path: string, method: string, payload: unknown, session: CheckoutTestSession) {
  return fetch(`${getCheckoutApiTestBaseUrl()}${path}`, {
    method,
    headers: {
      Origin: config.clientOrigin,
      Cookie: session.cookie,
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}

interface CodReadDto {
  available: true;
  items: Array<{
    orderItemId: string;
    sku: string;
    unresolvedQty: string;
    lostQty: string;
    returnedQty: string;
    losses: Array<{ id: string; remainingQty: string; evidenceReference: string }>;
  }>;
  foundBatches: Array<{
    id: string;
    receiptId: string | null;
    lines: Array<{ orderItemId: string; foundLossEventId: string | null; receivedQty: string }>;
  }>;
}

before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
  await Promise.all([
    BusinessEvent.init(),
    DeliveryLossBatch.init(),
    FailedDeliveryReturn.init(),
    InventoryCostBalance.init(),
    IssuedLineCostSnapshot.init(),
  ]);
});

after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopCheckoutApiTest();
});

test('COD COD-only reconciliation API: guarded role/CSRF reads and writes, capped loss, compensated found, replay and unchanged order/payment', async () => {
  const adminUser = await createCheckoutUser('ADMIN');
  const staffUser = await createCheckoutUser('STAFF');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const [admin, staff, customer] = await Promise.all([
    loginCheckoutUser(adminUser.email),
    loginCheckoutUser(staffUser.email),
    loginCheckoutUser(customerUser.email),
  ]);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(adminUser._id) });
  sharedShipping = shipping;
  const variants = [await createCheckoutVariant(), await createCheckoutVariant()];
  for (const variant of variants) {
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
      variantId: new mongoose.Types.ObjectId(variant.variantId),
      onHandQuantitySnapshot: 10n,
      onHandCostVnd: 1_000_003n,
      costState: 'KNOWN',
      version: 1,
    });
  }
  const firstCart = await addCheckoutCartLine(String(customerUser._id), variants[0].variantId);
  const cart = await addCheckoutCartLine(String(customerUser._id), variants[1].variantId);
  assert.ok(cart.version > firstCart.version);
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
      idempotencyKey: 'TEST_COD_RECONCILIATION_ORDER',
    },
    customer,
  );
  assert.equal(placed.status, 201);
  const {
    order: { id },
  } = (await placed.json()) as { order: { id: string } };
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
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/delivery-failure`,
        'POST',
        {
          expectedVersion: 2,
          reason: 'TEST_ONLY không giao được',
          idempotencyKey: 'TEST_COD_RECONCILIATION_FAILURE',
        },
        admin,
      )
    ).status,
    200,
  );
  const failed = await Order.findById(id).exec();
  assert.ok(failed);
  const itemIds = failed.items.map((item) => String(item._id));
  assert.equal(itemIds.length, 2);
  const onHandBefore = new Map<string, bigint | undefined>();
  for (const variant of variants) {
    onHandBefore.set(
      variant.variantId,
      (await InventoryBalance.findOne({ variantId: variant.variantId }))?.onHand,
    );
  }
  const paymentBefore = await Payment.findOne({ orderId: id }).exec();

  const readPath = `/api/admin/orders/${id}/cod-delivery-reconciliation`;
  const read = await checkoutApiRequest(readPath, 'GET', undefined, admin);
  assert.equal(read.status, 200);
  const initial = (await read.json()) as CodReadDto;
  assert.equal(initial.available, true);
  assert.equal(initial.paymentMethod, 'COD');
  assert.equal(initial.items.length, 2);
  assert.equal(initial.foundBatches.length, 0);
  assert.equal((await checkoutApiRequest(readPath, 'GET', undefined, staff)).status, 403);
  assert.equal((await checkoutApiRequest(readPath, 'GET', undefined, customer)).status, 403);
  try {
    delete process.env.FEATURE_012_COST_STOCK_TEST;
    const closed = await checkoutApiRequest(readPath, 'GET', undefined, admin);
    assert.equal(closed.status, 409);
    assert.equal(
      ((await closed.json()) as { error: { code: string } }).error.code,
      'DELIVERY_LOSS_NOT_AVAILABLE',
    );
    const closedReturn = await checkoutApiRequest(
      `/api/admin/orders/${id}/failed-delivery-returns`,
      'POST',
      {
        expectedVersion: failed.version,
        idempotencyKey: 'TEST_GATE_CLOSED_FAILED_RETURN',
        lines: [{ orderItemId: itemIds[0], receivedQty: '1', sellableQty: '1' }],
      },
      admin,
    );
    assert.equal(closedReturn.status, 409, 'receiving failed goods must not bypass the cost/stock gate');
    assert.equal(((await closedReturn.json()) as { error: { code: string } }).error.code, 'COST_UNAVAILABLE');
  } finally {
    process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  }

  const lossPath = `/api/admin/orders/${id}/cod-delivery-loss`;
  const loss = {
    expectedOrderVersion: failed.version,
    idempotencyKey: 'TEST_COD_RECONCILIATION_LOSS',
    lines: [
      {
        orderItemId: itemIds[0],
        quantity: '1',
        reason: 'TEST_ONLY mất một phần',
        evidenceReference: 'TEST_ONLY biên bản 1',
      },
      {
        orderItemId: itemIds[1],
        quantity: '2',
        reason: 'TEST_ONLY mất toàn bộ',
        evidenceReference: 'TEST_ONLY biên bản 2',
      },
    ],
  };
  assert.equal((await checkoutApiRequest(lossPath, 'POST', loss, staff)).status, 403);
  assert.equal((await checkoutApiRequest(lossPath, 'POST', loss, customer)).status, 403);
  assert.equal((await withoutCsrf(lossPath, 'POST', loss, admin)).status, 403);
  assert.equal(
    (
      await checkoutApiRequest(
        lossPath,
        'POST',
        {
          ...loss,
          lines: [{ ...loss.lines[0], evidenceReference: '' }],
        },
        admin,
      )
    ).status,
    400,
  );
  const lossResponse = await checkoutApiRequest(lossPath, 'POST', loss, admin);
  assert.equal(lossResponse.status, 201);
  const savedLoss = (await lossResponse.json()) as { batchId: string; idempotent: boolean };
  assert.equal(savedLoss.idempotent, false);
  const replayLoss = await checkoutApiRequest(lossPath, 'POST', loss, admin);
  assert.equal(replayLoss.status, 200);
  assert.deepEqual(await replayLoss.json(), { batchId: savedLoss.batchId, idempotent: true });
  assert.equal(
    (
      await checkoutApiRequest(
        lossPath,
        'POST',
        {
          ...loss,
          idempotencyKey: 'TEST_COD_RECONCILIATION_CAP',
          lines: [{ ...loss.lines[1], quantity: '1' }],
        },
        admin,
      )
    ).status,
    409,
  );
  assert.equal(await DeliveryLossBatch.countDocuments({ orderId: id }), 1);
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, sourceType: 'DELIVERY_LOSS_CONFIRM' }), 2);
  for (const variant of variants) {
    assert.equal(
      (await InventoryBalance.findOne({ variantId: variant.variantId }))?.onHand,
      onHandBefore.get(variant.variantId),
    );
  }
  assert.equal((await Payment.findOne({ orderId: id }))?.status, paymentBefore?.status);
  const afterLoss = (await (
    await checkoutApiRequest(readPath, 'GET', undefined, admin)
  ).json()) as CodReadDto;
  assert.equal(afterLoss.items.find((item) => item.orderItemId === itemIds[0])?.losses[0]?.remainingQty, '1');
  assert.equal(afterLoss.items.find((item) => item.orderItemId === itemIds[1])?.losses[0]?.remainingQty, '2');

  const foundPath = `/api/admin/orders/${id}/cod-delivery-found`;
  const current = await Order.findById(id).exec();
  assert.ok(current);
  const lossEvents = await BusinessEvent.find({ orderId: id, sourceType: 'DELIVERY_LOSS_CONFIRM' }).exec();
  const firstLoss = lossEvents.find((event) => String(event.orderItemId) === itemIds[0]);
  assert.ok(firstLoss);
  const foundPayload = {
    expectedVersion: current.version,
    idempotencyKey: 'TEST_COD_RECONCILIATION_FOUND',
    lines: [
      {
        orderItemId: itemIds[0],
        receivedQty: '1',
        sellableQty: '1',
        conditionNote: 'TEST_ONLY tìm lại và kiểm tra',
        foundLossEventId: String(firstLoss._id),
      },
    ],
  };
  assert.equal((await checkoutApiRequest(foundPath, 'POST', foundPayload, staff)).status, 403);
  assert.equal((await withoutCsrf(foundPath, 'POST', foundPayload, admin)).status, 403);
  assert.equal(
    (
      await checkoutApiRequest(
        foundPath,
        'POST',
        {
          ...foundPayload,
          lines: [{ ...foundPayload.lines[0], foundLossEventId: '' }],
        },
        admin,
      )
    ).status,
    400,
  );
  const foundVariantId = current.items.find((item) => String(item._id) === itemIds[0])?.variantId;
  assert.ok(foundVariantId);
  await InventoryBalance.updateOne(
    { variantId: foundVariantId },
    { $set: { openingStatus: 'OPENING_PENDING' } },
  );
  assert.equal(
    (
      await checkoutApiRequest(
        foundPath,
        'POST',
        {
          ...foundPayload,
          idempotencyKey: 'TEST_COD_RECONCILIATION_FOUND_ROLLBACK',
        },
        admin,
      )
    ).status,
    409,
  );
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: id, kind: 'LOSS_COMPENSATION' }),
    0,
    'atomic found must roll back compensation when the inventory fence fails',
  );
  await InventoryBalance.updateOne(
    { variantId: foundVariantId },
    { $set: { openingStatus: 'OPENING_RECORDED' } },
  );
  const foundResponse = await checkoutApiRequest(foundPath, 'POST', foundPayload, admin);
  assert.equal(foundResponse.status, 201);
  const savedFound = (await foundResponse.json()) as {
    batchId: string;
    receiptId: string | null;
    idempotent: boolean;
  };
  assert.equal(savedFound.idempotent, false);
  const replayFound = await checkoutApiRequest(foundPath, 'POST', foundPayload, admin);
  assert.equal(replayFound.status, 200);
  assert.deepEqual(await replayFound.json(), {
    batchId: savedFound.batchId,
    receiptId: savedFound.receiptId,
    idempotent: true,
  });
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, kind: 'LOSS_COMPENSATION' }), 1);
  const compensation = await BusinessEvent.findOne({ orderId: id, kind: 'LOSS_COMPENSATION' }).exec();
  assert.ok(compensation);
  assert.equal(compensation.costState, 'KNOWN');
  assert.ok(compensation.amountVnd !== null && compensation.amountVnd < 0n);
  assert.equal(String(compensation.compensatesEventId), String(firstLoss._id));
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: id, kind: { $in: ['SALE', 'COGS', 'COGS_REVERSAL'] } }),
    0,
  );
  const afterFoundOrder = await Order.findById(id).exec();
  assert.equal(afterFoundOrder?.status, 'CANCELLED');
  assert.equal(afterFoundOrder?.cancelReason, 'DELIVERY_FAILED');
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'CANCELLED');
  const afterFound = (await (
    await checkoutApiRequest(readPath, 'GET', undefined, admin)
  ).json()) as CodReadDto;
  assert.equal(afterFound.foundBatches.length, 1);
  assert.equal(afterFound.foundBatches[0]?.lines[0]?.foundLossEventId, String(firstLoss._id));
  assert.equal(
    afterFound.items.find((item) => item.orderItemId === itemIds[0])?.losses[0]?.remainingQty,
    '0',
  );
  assert.equal(
    afterFound.items.find((item) => item.orderItemId === itemIds[1])?.losses[0]?.remainingQty,
    '2',
  );
  try {
    delete process.env.FEATURE_012_COST_STOCK_TEST;
    assert.equal(
      (
        await checkoutApiRequest(
          lossPath,
          'POST',
          {
            ...loss,
            idempotencyKey: 'TEST_COD_RECONCILIATION_LOSS_CLOSED',
          },
          admin,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await checkoutApiRequest(
          foundPath,
          'POST',
          {
            ...foundPayload,
            idempotencyKey: 'TEST_COD_RECONCILIATION_FOUND_CLOSED',
          },
          admin,
        )
      ).status,
      409,
    );
  } finally {
    process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  }
});

test('COD multi-line loss/found race with one order version commits exactly one operation', async () => {
  const adminUser = await createCheckoutUser('ADMIN');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const admin = await loginCheckoutUser(adminUser.email);
  const customer = await loginCheckoutUser(customerUser.email);
  assert.ok(sharedShipping, 'the first COD test must seed the shared shipping fixture');
  const shipping = sharedShipping;
  const variants = [await createCheckoutVariant(), await createCheckoutVariant()];
  for (const variant of variants) {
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
      variantId: new mongoose.Types.ObjectId(variant.variantId),
      onHandQuantitySnapshot: 10n,
      onHandCostVnd: 1_000_003n,
      costState: 'KNOWN',
      version: 1,
    });
  }
  const firstCart = await addCheckoutCartLine(String(customerUser._id), variants[0].variantId);
  const cart = await addCheckoutCartLine(String(customerUser._id), variants[1].variantId);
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
      idempotencyKey: 'TEST_COD_MULTILINE_RACE_ORDER',
    },
    customer,
  );
  assert.equal(placed.status, 201);
  const {
    order: { id },
  } = (await placed.json()) as { order: { id: string } };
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
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/delivery-failure`,
        'POST',
        {
          expectedVersion: 2,
          reason: 'TEST_ONLY không giao được',
          idempotencyKey: 'TEST_COD_MULTILINE_RACE_FAILURE',
        },
        admin,
      )
    ).status,
    200,
  );
  const failed = await Order.findById(id).exec();
  assert.ok(failed);
  const itemIds = failed.items.map((item) => String(item._id));
  assert.equal(itemIds.length, 2);
  assert.ok(cart.version > firstCart.version);

  const lossPath = `/api/admin/orders/${id}/cod-delivery-loss`;
  const foundPath = `/api/admin/orders/${id}/cod-delivery-found`;
  const initialLoss = await checkoutApiRequest(
    lossPath,
    'POST',
    {
      expectedOrderVersion: failed.version,
      idempotencyKey: 'TEST_COD_MULTILINE_RACE_INITIAL_LOSS',
      lines: [
        {
          orderItemId: itemIds[1],
          quantity: '1',
          reason: 'TEST_ONLY mất dòng B',
          evidenceReference: 'TEST_ONLY biên bản B',
        },
      ],
    },
    admin,
  );
  assert.equal(initialLoss.status, 201);
  const afterInitial = await Order.findById(id).exec();
  assert.ok(afterInitial);
  const initialLossEvent = await BusinessEvent.findOne({
    orderId: id,
    sourceType: 'DELIVERY_LOSS_CONFIRM',
    orderItemId: itemIds[1],
  }).exec();
  assert.ok(initialLossEvent);

  const racingLoss = checkoutApiRequest(
    lossPath,
    'POST',
    {
      expectedOrderVersion: afterInitial.version,
      idempotencyKey: 'TEST_COD_MULTILINE_RACE_LOSS_A',
      lines: [
        {
          orderItemId: itemIds[0],
          quantity: '1',
          reason: 'TEST_ONLY mất dòng A',
          evidenceReference: 'TEST_ONLY biên bản A',
        },
      ],
    },
    admin,
  );
  const racingFound = checkoutApiRequest(
    foundPath,
    'POST',
    {
      expectedVersion: afterInitial.version,
      idempotencyKey: 'TEST_COD_MULTILINE_RACE_FOUND_B',
      lines: [
        {
          orderItemId: itemIds[1],
          receivedQty: '1',
          sellableQty: '1',
          conditionNote: 'TEST_ONLY tìm lại dòng B',
          foundLossEventId: String(initialLossEvent._id),
        },
      ],
    },
    admin,
  );
  const [lossResult, foundResult] = await Promise.all([racingLoss, racingFound]);
  assert.deepEqual(
    [lossResult.status, foundResult.status].sort(),
    [201, 409],
    'one of the two multi-line operations must lose the shared order-version race',
  );

  const afterRace = await Order.findById(id).exec();
  assert.equal(afterRace?.version, afterInitial.version + 1);
  const lossBatches = await DeliveryLossBatch.countDocuments({ orderId: id });
  const foundBatches = await FailedDeliveryReturn.countDocuments({ orderId: id });
  assert.equal(lossBatches + foundBatches, 2, 'exactly one racing operation commits');
  const compensationCount = await BusinessEvent.countDocuments({ orderId: id, kind: 'LOSS_COMPENSATION' });
  assert.equal(compensationCount, foundResult.status === 201 ? 1 : 0);
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'CANCELLED');
  assert.equal(
    await BusinessEvent.countDocuments({
      orderId: id,
      kind: { $in: ['SALE', 'COGS', 'COGS_REVERSAL'] },
    }),
    0,
  );

  const read = (await (
    await checkoutApiRequest(`/api/admin/orders/${id}/cod-delivery-reconciliation`, 'GET', undefined, admin)
  ).json()) as CodReadDto;
  if (foundResult.status === 201) {
    assert.equal(read.items.find((item) => item.orderItemId === itemIds[1])?.losses[0]?.remainingQty, '0');
    assert.equal(read.items.find((item) => item.orderItemId === itemIds[0])?.losses.length, 0);
  } else {
    assert.equal(read.items.find((item) => item.orderItemId === itemIds[0])?.losses[0]?.remainingQty, '1');
    assert.equal(read.items.find((item) => item.orderItemId === itemIds[1])?.losses[0]?.remainingQty, '1');
  }
});
