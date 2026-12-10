import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { Types } from 'mongoose';
import InventoryCostBalance from '../../src/models/InventoryCostBalance.js';
import InventoryCostEvent from '../../src/models/InventoryCostEvent.js';
import IssuedLineCostSnapshot from '../../src/models/IssuedLineCostSnapshot.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import BusinessEvent from '../../src/models/BusinessEvent.js';
import DeliveryLossBatch from '../../src/models/DeliveryLossBatch.js';
import ReportScopeClassification from '../../src/models/ReportScopeClassification.js';
import SalesDeductionDecision from '../../src/models/SalesDeductionDecision.js';
import { readBusinessReport } from '../../src/reports/business-report-service.js';
import Payment from '../../src/models/Payment.js';
import RefundCase from '../../src/models/RefundCase.js';
import Order from '../../src/models/Order.js';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import Variant from '../../src/models/Variant.js';
import Product from '../../src/models/Product.js';
import Category from '../../src/models/Category.js';
import User from '../../src/models/User.js';
import { readOrderInTransit } from '../../src/inventory/in-transit-read-service.js';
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

let sharedShipping: Awaited<ReturnType<typeof seedTestOnlyShippingFixture>>;
let reportAdminSession: CheckoutTestSession | undefined;
let foundCustomerSession: CheckoutTestSession | undefined;
let foundCustomerId: string | undefined;
let foundStaffSession: CheckoutTestSession | undefined;
before(async () => {
  process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  await startCheckoutApiTest();
  await Promise.all([
    InventoryCostBalance.init(),
    InventoryCostEvent.init(),
    IssuedLineCostSnapshot.init(),
    BusinessEvent.init(),
    DeliveryLossBatch.init(),
    ReportScopeClassification.init(),
    SalesDeductionDecision.init(),
  ]);
});
after(async () => {
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  await stopCheckoutApiTest();
});

test('TC-06/07: SHIPPING consumes reservation once and captures unknown historical issue cost, never a sale', async () => {
  const adminUser = await createCheckoutUser('ADMIN');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const admin = await loginCheckoutUser(adminUser.email);
  reportAdminSession = admin;
  const customer = await loginCheckoutUser(customerUser.email);
  const shipping = (sharedShipping = await seedTestOnlyShippingFixture({ actorId: String(adminUser._id) }));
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
  const cart = await addCheckoutCartLine(String(customerUser._id), variant.variantId);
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
    {
      ...address,
      quoteFingerprint,
      method: 'COD',
      idempotencyKey: 'TEST_COST_012_SHIPPING',
    },
    customer,
  );
  assert.equal(placement.status, 201);
  const {
    order: { id },
  } = (await placement.json()) as { order: { id: string } };
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/status`,
        'PATCH',
        {
          expectedVersion: 0,
          toStatus: 'PROCESSING',
        },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/status`,
        'PATCH',
        {
          expectedVersion: 1,
          toStatus: 'SHIPPING',
        },
        admin,
      )
    ).status,
    200,
  );
  const cost = await InventoryCostBalance.findOne({ variantId: variant.variantId });
  const stock = await InventoryBalance.findOne({ variantId: variant.variantId });
  assert.equal(cost?.onHandQuantitySnapshot, stock?.onHand);
  assert.equal(cost?.costState, 'INCOMPLETE');
  assert.equal(cost?.onHandCostVnd, null);
  const snapshot = await IssuedLineCostSnapshot.findOne({ orderId: id });
  assert.equal(snapshot?.costState, 'INCOMPLETE');
  assert.equal(snapshot?.allocatedCostVnd, null);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.variantId }), 1);
  assert.equal(await BusinessEvent.countDocuments({ orderId: id }), 0);
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'UNPAID');
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/status`,
        'PATCH',
        {
          expectedVersion: 2,
          toStatus: 'SHIPPING',
        },
        admin,
      )
    ).status,
    200,
  );
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.variantId }), 1);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/status`,
        'PATCH',
        {
          expectedVersion: 2,
          toStatus: 'COMPLETED',
        },
        admin,
      )
    ).status,
    200,
  );
  const completed = await Order.findById(id).exec();
  assert.ok(completed);
  const orderItemId = String(completed.items[0]?._id);
  const requested = await checkoutApiRequest(
    `/api/orders/${id}/return-requests`,
    'POST',
    {
      type: 'RETURN_DELIVERED',
      expectedOrderVersion: completed.version,
      idempotencyKey: 'TEST_COST_012_RETURN_REQUEST',
      lines: [
        {
          orderItemId,
          requestedQty: '2',
          reason: 'DEFECTIVE_PRODUCT',
          description: 'TEST_ONLY',
          explanation: 'TEST_ONLY kiểm tra hàng',
          visibleDefect: false,
          evidenceIds: [],
        },
      ],
    },
    customer,
  );
  assert.equal(requested.status, 201);
  const { id: requestId } = (await requested.json()) as { id: string };
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${requestId}/review`,
        'POST',
        {
          expectedVersion: 0,
          idempotencyKey: 'TEST_COST_012_RETURN_REVIEW',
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
        `/api/admin/return-requests/${requestId}/inspect`,
        'POST',
        {
          expectedVersion: 1,
          idempotencyKey: 'TEST_COST_012_RETURN_INSPECT',
          lines: [
            { orderItemId, receivedQty: '2', acceptedQty: '2', storeFault: true, inspectionReason: '' },
          ],
        },
        admin,
      )
    ).status,
    200,
  );
  const handling = await checkoutApiRequest(
    `/api/admin/inventory/return-handling/${requestId}`,
    'POST',
    {
      lines: [
        { orderItemId, receivedQty: '2', sellableQty: '1', unsellableQty: '1', note: 'TEST_ONLY hư hỏng' },
      ],
    },
    admin,
  );
  assert.equal(handling.status, 200);
  const { handling: result } = (await handling.json()) as { handling: { id: string; receiptId: string } };
  assert.equal(await InventoryReceipt.countDocuments({ returnHandlingId: result.id }), 1);
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.variantId }))?.costState,
    'INCOMPLETE',
  );
  assert.equal((await InventoryCostBalance.findOne({ variantId: variant.variantId }))?.onHandCostVnd, null);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.variantId }), 2);
  const reversal = await BusinessEvent.findOne({ orderId: id, orderItemId, kind: 'COGS_REVERSAL' });
  assert.equal(reversal?.quantity, 2n);
  assert.equal(reversal?.costState, 'INCOMPLETE');
  assert.equal(reversal?.amountVnd, null);
  const loss = await BusinessEvent.findOne({ orderId: id, orderItemId, kind: 'DAMAGE_LOSS' });
  assert.equal(loss?.quantity, 1n);
  assert.equal(loss?.amountVnd, null);
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, orderItemId }), 5);
  assert.equal(
    (await BusinessEvent.findOne({ orderId: id, kind: 'SALES_DEDUCTION' }))?.amountVnd,
    25_000_000n,
  );
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'PAID');
  const sale = await BusinessEvent.findOne({ orderId: id, orderItemId, kind: 'SALE' });
  const cogs = await BusinessEvent.findOne({ orderId: id, orderItemId, kind: 'COGS' });
  assert.equal(sale?.amountVnd, 25_000_000n);
  assert.equal(sale?.costState, 'INCOMPLETE');
  assert.equal(cogs?.amountVnd, null);
  assert.equal(cogs?.costState, 'INCOMPLETE');
  assert.equal(sale?.scope, 'UNCLASSIFIED');
});

test('TC-05/08: priced issue and mixed physical return conserve original cost across stock, COGS reversal and loss', async () => {
  const adminUser = await createCheckoutUser('ADMIN');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const admin = await loginCheckoutUser(adminUser.email);
  const customer = await loginCheckoutUser(customerUser.email);
  const shipping = sharedShipping;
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
  const stock = await InventoryBalance.findOne({ variantId: variant.variantId });
  assert.ok(stock);
  await InventoryCostBalance.create({
    variantId: stock.variantId,
    onHandQuantitySnapshot: 10n,
    onHandCostVnd: 1_000_003n,
    costState: 'KNOWN',
    version: 1,
  });
  const cart = await addCheckoutCartLine(String(customerUser._id), variant.variantId);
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
  const placement = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...address,
      quoteFingerprint,
      method: 'COD',
      idempotencyKey: 'TEST_COST_012_MIXED_RETURN',
    },
    customer,
  );
  assert.equal(placement.status, 201);
  const {
    order: { id },
  } = (await placement.json()) as { order: { id: string } };
  for (const [version, toStatus] of [
    [0, 'PROCESSING'],
    [1, 'SHIPPING'],
    [2, 'COMPLETED'],
  ] as const) {
    const transition = await checkoutApiRequest(
      `/api/admin/orders/${id}/status`,
      'PATCH',
      {
        expectedVersion: version,
        toStatus,
      },
      admin,
    );
    assert.equal(transition.status, 200);
  }
  const completed = await Order.findById(id).exec();
  assert.ok(completed);
  const orderItemId = String(completed.items[0]?._id);
  assert.equal((await IssuedLineCostSnapshot.findOne({ orderId: id }))?.allocatedCostVnd, 200_000n);
  assert.equal((await BusinessEvent.findOne({ orderId: id, kind: 'COGS' }))?.amountVnd, 200_000n);
  const saleEvent = await BusinessEvent.findOne({ orderId: id, kind: 'SALE' });
  const catalogVariant = await Variant.findById(variant.variantId);
  const catalogProduct = await Product.findById(catalogVariant?.productId);
  const catalogCategory = await Category.findById(catalogProduct?.categoryId);
  assert.equal(saleEvent?.skuSnapshot, completed.items[0]?.sku);
  assert.equal(saleEvent?.productNameSnapshot, completed.items[0]?.productName);
  assert.equal(saleEvent?.productCodeSnapshot, catalogProduct?.productCode);
  assert.equal(saleEvent?.categoryNameSnapshot, catalogCategory?.name);
  const request = await checkoutApiRequest(
    `/api/orders/${id}/return-requests`,
    'POST',
    {
      type: 'RETURN_DELIVERED',
      expectedOrderVersion: completed.version,
      idempotencyKey: 'TEST_COST_012_MIXED_REQUEST',
      lines: [
        {
          orderItemId,
          requestedQty: '2',
          reason: 'DEFECTIVE_PRODUCT',
          description: 'TEST_ONLY',
          explanation: 'TEST_ONLY kiểm tra',
          visibleDefect: false,
          evidenceIds: [],
        },
      ],
    },
    customer,
  );
  assert.equal(request.status, 201);
  const { id: requestId } = (await request.json()) as { id: string };
  const review = await checkoutApiRequest(
    `/api/admin/return-requests/${requestId}/review`,
    'POST',
    {
      expectedVersion: 0,
      idempotencyKey: 'TEST_COST_012_MIXED_REVIEW',
      lines: [{ orderItemId, approvedQty: '2', decisionReason: '' }],
    },
    admin,
  );
  assert.equal(review.status, 200);
  const inspect = await checkoutApiRequest(
    `/api/admin/return-requests/${requestId}/inspect`,
    'POST',
    {
      expectedVersion: 1,
      idempotencyKey: 'TEST_COST_012_MIXED_INSPECT',
      lines: [{ orderItemId, receivedQty: '2', acceptedQty: '2', storeFault: true, inspectionReason: '' }],
    },
    admin,
  );
  assert.equal(inspect.status, 200);
  const payload = {
    lines: [
      {
        orderItemId,
        receivedQty: '2',
        sellableQty: '1',
        unsellableQty: '1',
        note: 'TEST_ONLY không bán lại được',
      },
    ],
  };
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { openingStatus: 'OPENING_PENDING' } },
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/inventory/return-handling/${requestId}`, 'POST', payload, admin))
      .status,
    409,
  );
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: id }),
    3,
    'failed receipt rolls back cost reclassification',
  );
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.variantId }))?.onHandCostVnd,
    800_003n,
  );
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { openingStatus: 'OPENING_RECORDED' } },
  );
  const handling = await checkoutApiRequest(
    `/api/admin/inventory/return-handling/${requestId}`,
    'POST',
    payload,
    admin,
  );
  assert.equal(handling.status, 200);
  const after = await InventoryCostBalance.findOne({ variantId: variant.variantId });
  assert.equal(after?.onHandQuantitySnapshot, 9n);
  assert.equal(after?.onHandCostVnd, 900_003n);
  assert.equal((await InventoryBalance.findOne({ variantId: variant.variantId }))?.onHand, 9n);
  assert.equal((await BusinessEvent.findOne({ orderId: id, kind: 'COGS_REVERSAL' }))?.amountVnd, 200_000n);
  assert.equal((await BusinessEvent.findOne({ orderId: id, kind: 'DAMAGE_LOSS' }))?.amountVnd, 100_000n);
  assert.equal(
    (await BusinessEvent.findOne({ orderId: id, kind: 'SALES_DEDUCTION' }))?.categoryNameSnapshot,
    catalogCategory?.name,
  );
  assert.equal(await BusinessEvent.countDocuments({ orderId: id }), 5);
  assert.equal(
    (await checkoutApiRequest(`/api/admin/inventory/return-handling/${requestId}`, 'POST', payload, admin))
      .status,
    200,
  );
  assert.equal(await BusinessEvent.countDocuments({ orderId: id }), 5);
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.variantId }), 2);
});

test('TC-09: failed COD delivery receives damaged then sellable goods without booking a sale', async () => {
  const adminUser = await createCheckoutUser('ADMIN');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const admin = await loginCheckoutUser(adminUser.email);
  const customer = await loginCheckoutUser(customerUser.email);
  const variant = await createCheckoutVariant();
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        {
          shippingGroupId: sharedShipping.shippingGroupId,
        },
        admin,
      )
    ).status,
    200,
  );
  await InventoryCostBalance.create({
    variantId: variant.variantId,
    onHandQuantitySnapshot: 10n,
    onHandCostVnd: 1_000_003n,
    costState: 'KNOWN',
    version: 1,
  });
  const cart = await addCheckoutCartLine(String(customerUser._id), variant.variantId);
  const address = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: sharedShipping.localityId,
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
      idempotencyKey: 'TEST_COST_012_FAILED_ORDER',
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
  const inTransit = await readOrderInTransit(String(adminUser._id), id);
  assert.equal(inTransit.items[0]?.unresolvedQty, '2');
  assert.equal(inTransit.items[0]?.unresolvedCostVnd, '200000');
  const staff = await createCheckoutUser('STAFF');
  await assert.rejects(readOrderInTransit(String(staff._id), id));
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/delivery-failure`,
        'POST',
        {
          expectedVersion: 2,
          reason: 'TEST_ONLY không giao được',
          idempotencyKey: 'TEST_COST_012_FAILED_CONFIRM',
        },
        admin,
      )
    ).status,
    200,
  );
  let failed = await Order.findById(id).exec();
  assert.ok(failed);
  const orderItemId = String(failed.items[0]?._id);
  const route = `/api/admin/orders/${id}/failed-delivery-returns`;
  const damage = {
    expectedVersion: failed.version,
    idempotencyKey: 'TEST_COST_012_FAILED_DAMAGED',
    lines: [{ orderItemId, receivedQty: '1', sellableQty: '0', conditionNote: 'TEST_ONLY hỏng' }],
  };
  const first = await checkoutApiRequest(route, 'POST', damage, admin);
  assert.equal(first.status, 200);
  assert.equal(((await first.json()) as { receiptId: string | null }).receiptId, null);
  assert.equal((await BusinessEvent.findOne({ orderId: id, kind: 'DELIVERY_LOSS' }))?.amountVnd, 100_000n);
  const afterDamage = await readOrderInTransit(String(adminUser._id), id);
  assert.equal(afterDamage.items[0]?.returnedQty, '1');
  assert.equal(
    afterDamage.items[0]?.lostQty,
    '0',
    'physically received damaged goods are not unreceived losses',
  );
  assert.equal(afterDamage.items[0]?.unresolvedCostVnd, '100000');
  const list = await checkoutApiRequest(
    '/api/admin/inventory/in-transit?state=UNRESOLVED',
    'GET',
    undefined,
    admin,
  );
  assert.equal(list.status, 200);
  assert.ok(
    ((await list.json()) as { items: Array<{ orderId: string }> }).items.some(
      (entry) => entry.orderId === id,
    ),
  );
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.variantId }))?.onHandCostVnd,
    800_003n,
  );
  failed = await Order.findById(id).exec();
  assert.ok(failed);
  const good = {
    expectedVersion: failed.version,
    idempotencyKey: 'TEST_COST_012_FAILED_GOOD',
    lines: [{ orderItemId, receivedQty: '1', sellableQty: '1', conditionNote: '' }],
  };
  assert.equal((await checkoutApiRequest(route, 'POST', good, admin)).status, 200);
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.variantId }))?.onHandCostVnd,
    900_003n,
  );
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.variantId }))?.onHandQuantitySnapshot,
    9n,
  );
  assert.equal((await readOrderInTransit(String(adminUser._id), id)).items[0]?.unresolvedCostVnd, '0');
  assert.equal(await InventoryCostEvent.countDocuments({ variantId: variant.variantId }), 2);
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, kind: 'DELIVERY_LOSS' }), 1);
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: id, kind: { $in: ['SALE', 'COGS', 'COGS_REVERSAL'] } }),
    0,
  );
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'CANCELLED');
  assert.equal((await checkoutApiRequest(route, 'POST', good, admin)).status, 200);
  assert.equal(await BusinessEvent.countDocuments({ orderId: id }), 1);
  delete process.env.FEATURE_012_COST_STOCK_TEST;
  try {
    await assert.rejects(readOrderInTransit(String(adminUser._id), id));
  } finally {
    process.env.FEATURE_012_COST_STOCK_TEST = 'YES';
  }
});

test('TC-22: documented loss is idempotent, ADMIN-only, consumes unreceived quantity and cannot mutate stock/payment', async () => {
  const adminUser = await createCheckoutUser('ADMIN');
  const staffUser = await createCheckoutUser('STAFF');
  const customerUser = await createCheckoutUser('CUSTOMER');
  const admin = await loginCheckoutUser(adminUser.email);
  const staff = await loginCheckoutUser(staffUser.email);
  foundStaffSession = staff;
  const customer = await loginCheckoutUser(customerUser.email);
  foundCustomerSession = customer;
  foundCustomerId = String(customerUser._id);
  const variant = await createCheckoutVariant();
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        {
          shippingGroupId: sharedShipping.shippingGroupId,
        },
        admin,
      )
    ).status,
    200,
  );
  await InventoryCostBalance.create({
    variantId: variant.variantId,
    onHandQuantitySnapshot: 10n,
    onHandCostVnd: 1_000_003n,
    costState: 'KNOWN',
    version: 1,
  });
  const cart = await addCheckoutCartLine(String(customerUser._id), variant.variantId);
  const address = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: sharedShipping.localityId,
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
      idempotencyKey: 'TEST_COST_012_LOSS_ORDER',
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
  const failure = await checkoutApiRequest(
    `/api/admin/orders/${id}/delivery-failure`,
    'POST',
    {
      expectedVersion: 2,
      reason: 'TEST_ONLY không giao được',
      idempotencyKey: 'TEST_COST_012_LOSS_FAILURE',
    },
    admin,
  );
  assert.equal(failure.status, 200);
  const failed = await Order.findById(id).exec();
  assert.ok(failed);
  const orderItemId = String(failed.items[0]?._id);
  const route = `/api/admin/orders/${id}/delivery-losses`;
  const loss = {
    expectedOrderVersion: failed.version,
    idempotencyKey: 'TEST_COST_012_LOSS_CONFIRM',
    lines: [
      {
        orderItemId,
        quantity: '1',
        reason: 'TEST_ONLY hàng mất khi giao',
        evidenceReference: 'Biên bản TEST_ONLY 012',
      },
    ],
  };
  assert.equal((await checkoutApiRequest(route, 'POST', loss, staff)).status, 403);
  assert.equal(
    (
      await checkoutApiRequest(
        route,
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
  const stockBefore = await InventoryBalance.findOne({ variantId: variant.variantId });
  const paymentBefore = await Payment.findOne({ orderId: id });
  const first = await checkoutApiRequest(route, 'POST', loss, admin);
  assert.equal(first.status, 201);
  const saved = (await first.json()) as { batchId: string; idempotent: boolean };
  assert.equal(saved.idempotent, false);
  const replay = await checkoutApiRequest(route, 'POST', loss, admin);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { batchId: saved.batchId, idempotent: true });
  assert.equal(
    (
      await checkoutApiRequest(
        route,
        'POST',
        {
          ...loss,
          lines: [{ ...loss.lines[0], quantity: '2' }],
        },
        admin,
      )
    ).status,
    409,
  );
  assert.equal(await DeliveryLossBatch.countDocuments({ orderId: id }), 1);
  const event = await BusinessEvent.findOne({ orderId: id, sourceType: 'DELIVERY_LOSS_CONFIRM' });
  assert.equal(event?.amountVnd, 100_000n);
  assert.equal(event?.quantity, 1n);
  assert.equal(
    (await InventoryBalance.findOne({ variantId: variant.variantId }))?.onHand,
    stockBefore?.onHand,
  );
  assert.equal((await Payment.findOne({ orderId: id }))?.status, paymentBefore?.status);
  assert.equal((await readOrderInTransit(String(adminUser._id), id)).items[0]?.lostQty, '1');
  assert.equal(
    (await checkoutApiRequest('/api/admin/inventory/in-transit', 'GET', undefined, staff)).status,
    403,
  );
  const fresh = await Order.findById(id).exec();
  assert.ok(fresh);
  const receiptCountBefore = await InventoryReceipt.countDocuments({ deliveryReturnBatchId: { $ne: null } });
  const beyond = await checkoutApiRequest(
    `/api/admin/orders/${id}/failed-delivery-returns`,
    'POST',
    {
      expectedVersion: fresh.version,
      idempotencyKey: 'TEST_COST_012_LOSS_OVERRETURN',
      lines: [{ orderItemId, receivedQty: '2', sellableQty: '2', conditionNote: '' }],
    },
    admin,
  );
  assert.equal(beyond.status, 409);
  assert.equal(
    await InventoryReceipt.countDocuments({ deliveryReturnBatchId: { $ne: null } }),
    receiptCountBefore,
  );
  assert.equal((await Order.findById(id))?.version, fresh.version);
  const validPayload = {
    expectedVersion: fresh.version,
    idempotencyKey: 'TEST_COST_012_LOSS_REMAINING',
    lines: [{ orderItemId, receivedQty: '1', sellableQty: '1', conditionNote: '' }],
  };
  const nextLoss = {
    expectedOrderVersion: fresh.version,
    idempotencyKey: 'TEST_COST_012_LOSS_RACE',
    lines: [{ ...loss.lines[0] }],
  };
  const [valid, racingLoss] = await Promise.all([
    checkoutApiRequest(`/api/admin/orders/${id}/failed-delivery-returns`, 'POST', validPayload, admin),
    checkoutApiRequest(route, 'POST', nextLoss, admin),
  ]);
  assert.equal(
    [valid.status, racingLoss.status].filter((status) => status === 200 || status === 201).length,
    1,
    'Only one transaction may consume the last unreceived item',
  );
  assert.equal([valid.status, racingLoss.status].filter((status) => status === 409).length, 1);
  assert.equal((await readOrderInTransit(String(adminUser._id), id)).items[0]?.unresolvedCostVnd, '0');
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: id, sourceType: 'DELIVERY_LOSS_CONFIRM' }),
    racingLoss.status === 201 ? 2 : 1,
  );
  const firstLoss = await BusinessEvent.findOne({
    orderId: id,
    sourceId: saved.batchId,
    sourceType: 'DELIVERY_LOSS_CONFIRM',
  });
  assert.ok(firstLoss);
  const afterRace = await Order.findById(id).exec();
  assert.ok(afterRace);
  const found = {
    expectedVersion: afterRace.version,
    idempotencyKey: 'TEST_COST_012_LOSS_FOUND',
    lines: [
      {
        orderItemId,
        receivedQty: '1',
        sellableQty: '1',
        conditionNote: 'Biên bản tìm thấy TEST_ONLY',
        foundLossEventId: String(firstLoss._id),
      },
    ],
  };
  const balanceBeforeFound = await InventoryCostBalance.findOne({ variantId: variant.variantId });
  assert.ok(balanceBeforeFound);
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { openingStatus: 'OPENING_PENDING' } },
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/orders/${id}/failed-delivery-returns`, 'POST', found, admin))
      .status,
    409,
  );
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: id, kind: 'LOSS_COMPENSATION' }),
    0,
    'Failed receipt must roll back compensation',
  );
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { openingStatus: 'OPENING_RECORDED' } },
  );
  const foundResponse = await checkoutApiRequest(
    `/api/admin/orders/${id}/failed-delivery-returns`,
    'POST',
    found,
    admin,
  );
  assert.equal(foundResponse.status, 200);
  assert.equal(
    (await BusinessEvent.findOne({ orderId: id, kind: 'LOSS_COMPENSATION' }))?.amountVnd,
    -100_000n,
  );
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.variantId }))?.onHandCostVnd,
    balanceBeforeFound.onHandCostVnd! + 100_000n,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/orders/${id}/failed-delivery-returns`, 'POST', found, admin))
      .status,
    200,
  );
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, kind: 'LOSS_COMPENSATION' }), 1);
  assert.equal((await readOrderInTransit(String(adminUser._id), id)).items[0]?.unresolvedCostVnd, '0');
  // A separate unvalued issue, using the same authenticated sessions, verifies
  // that a null-valued loss/compensation never masquerades as a zero-cost loss.
  {
    const variant = await createCheckoutVariant();
    assert.equal(
      (
        await checkoutApiRequest(
          `/api/admin/catalog/variants/${variant.variantId}`,
          'PATCH',
          {
            shippingGroupId: sharedShipping.shippingGroupId,
          },
          admin,
        )
      ).status,
      200,
    );
    const cart = await addCheckoutCartLine(String(customerUser._id), variant.variantId);
    const address = {
      expectedCartId: cart.cartId,
      expectedCartVersion: cart.version,
      recipientName: 'TEST_ONLY',
      phone: '0000000000',
      streetAddress: 'TEST_ONLY',
      localityId: sharedShipping.localityId,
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
        idempotencyKey: 'TEST_COST_012_UNKNOWN_LOSS_ORDER',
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
            reason: 'TEST_ONLY',
            idempotencyKey: 'TEST_COST_012_UNKNOWN_LOSS_FAILURE',
          },
          admin,
        )
      ).status,
      200,
    );
    const failed = await Order.findById(id).exec();
    assert.ok(failed);
    const orderItemId = String(failed.items[0]?._id);
    const loss = await checkoutApiRequest(
      `/api/admin/orders/${id}/delivery-losses`,
      'POST',
      {
        expectedOrderVersion: failed.version,
        idempotencyKey: 'TEST_COST_012_UNKNOWN_LOSS',
        lines: [
          { orderItemId, quantity: '1', reason: 'TEST_ONLY mất', evidenceReference: 'Biên bản TEST_ONLY' },
        ],
      },
      admin,
    );
    assert.equal(loss.status, 201);
    const lossEvent = await BusinessEvent.findOne({ orderId: id, sourceType: 'DELIVERY_LOSS_CONFIRM' });
    assert.equal(lossEvent?.amountVnd, null);
    assert.equal(lossEvent?.costState, 'INCOMPLETE');
    const afterLoss = await Order.findById(id).exec();
    assert.ok(afterLoss);
    assert.equal(
      (
        await checkoutApiRequest(
          `/api/admin/orders/${id}/failed-delivery-returns`,
          'POST',
          {
            expectedVersion: afterLoss.version,
            idempotencyKey: 'TEST_COST_012_UNKNOWN_FOUND',
            lines: [
              {
                orderItemId,
                receivedQty: '1',
                sellableQty: '0',
                conditionNote: 'Biên bản TEST_ONLY tìm lại nhưng hỏng',
                foundLossEventId: String(lossEvent!._id),
              },
            ],
          },
          admin,
        )
      ).status,
      200,
    );
    const compensation = await BusinessEvent.findOne({ orderId: id, kind: 'LOSS_COMPENSATION' });
    assert.equal(compensation?.amountVnd, null);
    assert.equal(compensation?.costState, 'INCOMPLETE');
    assert.equal(
      (
        await BusinessEvent.findOne({
          orderId: id,
          sourceType: 'FAILED_DELIVERY_RETURN',
          kind: 'DELIVERY_LOSS',
        })
      )?.amountVnd,
      null,
    );
    assert.equal(
      (await readOrderInTransit(String(adminUser._id), id)).items[0]?.unresolvedCostVnd,
      null,
      'One item remains unresolved with unknown cost',
    );
  }
  const reportingDay = new Date(firstLoss.effectiveAt.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  const reportUrl = `/api/admin/reports/business?from=${reportingDay}&to=${reportingDay}`;
  assert.equal((await checkoutApiRequest(reportUrl, 'GET', undefined, staff)).status, 403);
  assert.equal(
    (
      await checkoutApiRequest(
        '/api/admin/reports/scope-classifications',
        'POST',
        { orderId: id, scope: 'REAL' },
        admin,
      )
    ).status,
    404,
  );
  await readBusinessReport({ from: reportingDay, to: reportingDay });
  const reportResponse = await checkoutApiRequest(reportUrl, 'GET', undefined, admin);
  assert.equal(reportResponse.status, 200);
  const report = (await reportResponse.json()) as {
    timezone: string;
    summary: {
      lossVnd: string | null;
      inventoryValueNowVnd: string | null;
      inventoryMissingCostSkuCount: number;
    };
  };
  assert.equal(report.timezone, 'Asia/Ho_Chi_Minh');
  assert.equal(
    report.summary.lossVnd,
    null,
    'An unvalued loss in the same period leaves the combined loss unknown, not zero.',
  );
  assert.equal(
    report.summary.inventoryValueNowVnd,
    null,
    'Unknown stock valuation must not be displayed as zero',
  );
  assert.ok(report.summary.inventoryMissingCostSkuCount >= 1);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/reports/business/missing-cost?from=${reportingDay}&to=${reportingDay}`,
        'GET',
        undefined,
        staff,
      )
    ).status,
    403,
  );
  await User.updateOne({ _id: adminUser._id }, { $set: { isActive: false } });
  assert.equal(
    (await checkoutApiRequest(reportUrl, 'GET', undefined, admin)).status,
    401,
    'A revoked ADMIN cannot read business reports.',
  );
});

test('TC-23: VNPAY SHIPPING found stock compensates loss and receipt atomically without settling or completing delivery', async () => {
  const admin = reportAdminSession!;
  const customer = foundCustomerSession!;
  const variant = await createCheckoutVariant();
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        {
          shippingGroupId: sharedShipping.shippingGroupId,
        },
        admin,
      )
    ).status,
    200,
  );
  await InventoryCostBalance.create({
    variantId: variant.variantId,
    onHandQuantitySnapshot: 10n,
    onHandCostVnd: 1_000_000n,
    costState: 'KNOWN',
    version: 1,
  });
  const cart = await addCheckoutCartLine(foundCustomerId!, variant.variantId);
  const address = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: sharedShipping.localityId,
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
      idempotencyKey: 'TEST_COST_012_VNPAY_FOUND_ORDER',
    },
    customer,
  );
  assert.equal(placed.status, 201);
  const {
    order: { id },
  } = (await placed.json()) as { order: { id: string } };
  // TEST_ONLY fixture: convert the already atomic placed/allocated COD order into
  // a paid VNPAY record without any provider request, not proof of sandbox settlement.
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
  const shipping = await Order.findById(id);
  assert.ok(shipping);
  assert.equal(
    await BusinessEvent.countDocuments({ orderId: id, kind: { $in: ['SALE', 'COGS'] } }),
    0,
    'A PAID VNPAY shipment is not yet a delivered sale',
  );
  const itemId = String(shipping.items[0]?._id);
  const loss = await checkoutApiRequest(
    `/api/admin/orders/${id}/delivery-losses`,
    'POST',
    {
      expectedOrderVersion: shipping.version,
      idempotencyKey: 'TEST_COST_012_VNPAY_LOSS',
      lines: [
        {
          orderItemId: itemId,
          quantity: '1',
          reason: 'TEST_ONLY chưa nhận',
          evidenceReference: 'TEST_ONLY biên bản VNPAY',
        },
      ],
    },
    admin,
  );
  assert.equal(loss.status, 201);
  const lossEvent = await BusinessEvent.findOne({ orderId: id, sourceType: 'DELIVERY_LOSS_CONFIRM' });
  assert.ok(lossEvent);
  const route = `/api/admin/orders/${id}/found-delivery-returns`;
  const afterLoss = await Order.findById(id);
  assert.ok(afterLoss);
  const payload = {
    expectedVersion: afterLoss.version,
    idempotencyKey: 'TEST_COST_012_VNPAY_FOUND',
    lines: [
      {
        orderItemId: itemId,
        receivedQty: '1',
        sellableQty: '1',
        conditionNote: 'TEST_ONLY hàng tìm lại',
        foundLossEventId: String(lossEvent._id),
      },
    ],
  };
  const beforeBalance = await InventoryBalance.findOne({ variantId: variant.variantId });
  assert.equal((await checkoutApiRequest(route, 'POST', payload, customer)).status, 403);
  assert.equal(
    (
      await checkoutApiRequest(
        route,
        'POST',
        {
          ...payload,
          lines: [{ ...payload.lines[0], foundLossEventId: undefined }],
        },
        admin,
      )
    ).status,
    400,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/orders/${id}/failed-delivery-returns`, 'POST', payload, admin))
      .status,
    409,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/status`,
        'PATCH',
        {
          expectedVersion: afterLoss.version,
          toStatus: 'COMPLETED',
        },
        admin,
      )
    ).status,
    409,
  );
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { openingStatus: 'OPENING_PENDING' } },
  );
  assert.equal(
    (await checkoutApiRequest(route, 'POST', payload, admin)).status,
    409,
    'An invalid stock write rolls back the loss compensation and order fence',
  );
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, kind: 'LOSS_COMPENSATION' }), 0);
  assert.equal((await Order.findById(id))?.version, afterLoss.version);
  await InventoryBalance.updateOne(
    { variantId: variant.variantId },
    { $set: { openingStatus: 'OPENING_RECORDED' } },
  );
  const received = await checkoutApiRequest(route, 'POST', payload, admin);
  assert.equal(received.status, 200);
  const { receiptId } = (await received.json()) as { receiptId: string };
  assert.ok(receiptId);
  assert.equal((await checkoutApiRequest(route, 'POST', payload, admin)).status, 200);
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, kind: 'LOSS_COMPENSATION' }), 1);
  assert.equal(
    (
      await checkoutApiRequest(
        route,
        'POST',
        {
          ...payload,
          idempotencyKey: 'TEST_COST_012_VNPAY_FOUND_AGAIN',
          expectedVersion: (await Order.findById(id))!.version,
        },
        admin,
      )
    ).status,
    409,
  );
  assert.equal(
    (await InventoryBalance.findOne({ variantId: variant.variantId }))?.onHand,
    beforeBalance!.onHand + 1n,
  );
  assert.equal((await Order.findById(id))?.status, 'SHIPPING');
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'PAID');
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, kind: { $in: ['SALE', 'COGS'] } }), 0);
  assert.equal(
    (await checkoutApiRequest(`/api/admin/inventory/in-transit?orderId=${id}`, 'GET', undefined, customer))
      .status,
    403,
    'CUSTOMER cannot read cost projection',
  );
  const finalVersion = (await Order.findById(id))!.version;
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/orders/${id}/status`,
        'PATCH',
        {
          expectedVersion: finalVersion,
          toStatus: 'COMPLETED',
        },
        admin,
      )
    ).status,
    409,
    'Returned-to-warehouse goods are not delivered to the customer',
  );
  const secondLoss = await checkoutApiRequest(
    `/api/admin/orders/${id}/delivery-losses`,
    'POST',
    {
      expectedOrderVersion: finalVersion,
      idempotencyKey: 'TEST_COST_012_VNPAY_LOSS_SECOND',
      lines: [
        {
          orderItemId: itemId,
          quantity: '1',
          reason: 'TEST_ONLY tiếp tục chưa nhận',
          evidenceReference: 'TEST_ONLY biên bản thứ hai',
        },
      ],
    },
    admin,
  );
  assert.equal(secondLoss.status, 201);
  const secondEvent = await BusinessEvent.findOne({
    orderId: id,
    kind: 'DELIVERY_LOSS',
    sourceType: 'DELIVERY_LOSS_CONFIRM',
    _id: { $ne: lossEvent._id },
  });
  assert.ok(secondEvent);
  const afterSecondLoss = (await Order.findById(id))!.version;
  const damaged = {
    expectedVersion: afterSecondLoss,
    idempotencyKey: 'TEST_COST_012_VNPAY_FOUND_DAMAGED',
    lines: [
      {
        orderItemId: itemId,
        receivedQty: '1',
        sellableQty: '0',
        conditionNote: 'TEST_ONLY hư hỏng không bán lại',
        foundLossEventId: String(secondEvent._id),
      },
    ],
  };
  const overCap = await checkoutApiRequest(
    route,
    'POST',
    {
      ...damaged,
      idempotencyKey: 'TEST_COST_012_VNPAY_FOUND_OVER_CAP',
      lines: [{ ...damaged.lines[0], receivedQty: '2' }],
    },
    admin,
  );
  assert.equal(overCap.status, 409);
  const [first, racing] = await Promise.all([
    checkoutApiRequest(route, 'POST', damaged, admin),
    checkoutApiRequest(
      route,
      'POST',
      { ...damaged, idempotencyKey: 'TEST_COST_012_VNPAY_FOUND_RACE' },
      admin,
    ),
  ]);
  assert.deepEqual([first.status, racing.status].sort(), [200, 409]);
  assert.equal(
    (await checkoutApiRequest(route, 'POST', damaged, admin)).status,
    first.status === 200 ? 200 : 409,
  );
  assert.equal(
    (await InventoryBalance.findOne({ variantId: variant.variantId }))?.onHand,
    beforeBalance!.onHand + 1n,
    'Unsellable returned goods must not enter available stock',
  );
  assert.equal(await BusinessEvent.countDocuments({ orderId: id, kind: 'LOSS_COMPENSATION' }), 2);
  assert.equal(
    await BusinessEvent.countDocuments({
      orderId: id,
      kind: 'DELIVERY_LOSS',
      sourceType: 'FAILED_DELIVERY_RETURN',
    }),
    1,
    'Damage after recovery becomes a separately evidenced loss',
  );
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'PAID');
});

test('TC-10/24: no-goods-return decision and signed correction are sale-only, capped and idempotent', async () => {
  const admin = reportAdminSession!;
  const customer = foundCustomerSession!;
  const staff = foundStaffSession!;
  const variant = await createCheckoutVariant();
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/variants/${variant.variantId}`,
        'PATCH',
        {
          shippingGroupId: sharedShipping.shippingGroupId,
        },
        admin,
      )
    ).status,
    200,
  );
  await InventoryCostBalance.create({
    variantId: variant.variantId,
    onHandQuantitySnapshot: 10n,
    onHandCostVnd: 1_000_000n,
    costState: 'KNOWN',
    version: 1,
  });
  const cart = await addCheckoutCartLine(foundCustomerId!, variant.variantId);
  const address = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY',
    localityId: sharedShipping.localityId,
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
      idempotencyKey: 'TEST_COST_012_DECISION_ORDER',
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
    [2, 'COMPLETED'],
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
  const order = await Order.findById(id);
  assert.ok(order);
  const orderItemId = String(order.items[0]?._id);
  const sale = await BusinessEvent.findOne({ orderId: id, orderItemId, kind: 'SALE' });
  assert.ok(sale && typeof sale.amountVnd === 'bigint');
  const linePaid = sale.amountVnd;
  const endpoint = '/api/admin/reports/deduction-decisions';
  const readEndpoint = `${endpoint}?orderId=${id}`;
  const payload = {
    orderId: id,
    orderItemId,
    expectedVersion: 0,
    classification: 'SALES_DEDUCTION',
    amountVnd: (linePaid / 2n).toString(),
    reason: 'TEST_ONLY bù hàng thiếu không nhận lại',
    evidenceReference: 'TEST_ONLY biên bản hỗ trợ khách',
    idempotencyKey: 'TEST_COST_012_DECISION_ONE',
  };
  assert.equal((await checkoutApiRequest(endpoint, 'POST', payload, customer)).status, 403);
  assert.equal((await checkoutApiRequest(endpoint, 'POST', payload, staff)).status, 403);
  assert.equal((await checkoutApiRequest(readEndpoint, 'GET', undefined, staff)).status, 403);
  assert.equal((await checkoutApiRequest(readEndpoint, 'GET', undefined, customer)).status, 403);
  assert.equal((await checkoutApiRequest(readEndpoint)).status, 401);
  const before = await checkoutApiRequest(readEndpoint, 'GET', undefined, admin);
  assert.equal(before.status, 200);
  assert.equal(((await before.json()) as { items: Array<{ decision: unknown }> }).items[0]?.decision, null);
  assert.equal(
    (await checkoutApiRequest(endpoint, 'POST', { ...payload, amountVnd: (linePaid + 1n).toString() }, admin))
      .status,
    409,
  );
  const first = await checkoutApiRequest(endpoint, 'POST', payload, admin);
  assert.equal(first.status, 201);
  const { id: decisionId } = (await first.json()) as { id: string };
  assert.equal((await checkoutApiRequest(endpoint, 'POST', payload, admin)).status, 200);
  assert.equal(
    (await checkoutApiRequest(endpoint, 'POST', { ...payload, amountVnd: linePaid.toString() }, admin))
      .status,
    409,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        endpoint,
        'POST',
        {
          ...payload,
          idempotencyKey: 'TEST_COST_012_STALE_DECISION',
        },
        admin,
      )
    ).status,
    409,
  );
  const firstEvent = await BusinessEvent.findOne({ decisionId, kind: 'SALES_DEDUCTION' });
  assert.equal(firstEvent?.amountVnd, linePaid / 2n);
  const afterDecision = await Order.findById(id);
  assert.ok(afterDecision);
  const request = await checkoutApiRequest(
    `/api/orders/${id}/return-requests`,
    'POST',
    {
      type: 'RETURN_DELIVERED',
      expectedOrderVersion: afterDecision.version,
      idempotencyKey: 'TEST_COST_012_DECISION_RETURN',
      lines: [
        {
          orderItemId,
          requestedQty: '2',
          reason: 'DEFECTIVE_PRODUCT',
          description: 'TEST_ONLY',
          explanation: 'TEST_ONLY kiểm tra hàng',
          visibleDefect: false,
          evidenceIds: [],
        },
      ],
    },
    customer,
  );
  assert.equal(request.status, 201, await request.clone().text());
  const { id: returnRequestId } = (await request.json()) as { id: string };
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${returnRequestId}/review`,
        'POST',
        {
          expectedVersion: 0,
          idempotencyKey: 'TEST_COST_012_DECISION_REVIEW',
          lines: [{ orderItemId, approvedQty: '2', decisionReason: '' }],
        },
        admin,
      )
    ).status,
    200,
  );
  const inspection = {
    expectedVersion: 1,
    idempotencyKey: 'TEST_COST_012_DECISION_INSPECT',
    lines: [{ orderItemId, receivedQty: '2', acceptedQty: '2', storeFault: true, inspectionReason: '' }],
  };
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${returnRequestId}/inspect`,
        'POST',
        inspection,
        admin,
      )
    ).status,
    409,
    'Return inspection must not exceed the same sale line cap while the no-goods decision stands',
  );
  assert.equal(
    await BusinessEvent.countDocuments({
      orderId: id,
      orderItemId,
      sourceType: 'RETURN_INSPECTION',
      kind: 'SALES_DEDUCTION',
    }),
    0,
  );
  const originalStock = await InventoryBalance.findOne({ variantId: variant.variantId });
  const originalCost = await InventoryCostBalance.findOne({ variantId: variant.variantId });
  const correction = {
    ...payload,
    expectedVersion: 1,
    classification: 'NOT_DEDUCTION',
    amountVnd: '0',
    reason: 'TEST_ONLY thu hồi quyết định có căn cứ',
    evidenceReference: 'TEST_ONLY đối chiếu lại',
    idempotencyKey: 'TEST_COST_012_DECISION_REVOKE',
  };
  assert.equal((await checkoutApiRequest(endpoint, 'POST', correction, admin)).status, 201);
  assert.equal((await checkoutApiRequest(endpoint, 'POST', correction, admin)).status, 200);
  const compensation = await BusinessEvent.findOne({ decisionId, kind: 'DEDUCTION_COMPENSATION' });
  assert.equal(compensation?.amountVnd, -(linePaid / 2n));
  assert.equal(String(compensation?.compensatesEventId), String(firstEvent?._id));
  assert.equal((await SalesDeductionDecision.findById(decisionId))?.version, 2);
  const readback = await checkoutApiRequest(readEndpoint, 'GET', undefined, admin);
  assert.equal(readback.status, 200);
  assert.equal(
    ((await readback.json()) as { items: Array<{ decision: { version: number; amountVnd: string } }> })
      .items[0]?.decision.version,
    2,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/return-requests/${returnRequestId}/inspect`,
        'POST',
        inspection,
        admin,
      )
    ).status,
    200,
    'After an evidenced revocation, the ordinary return may own the sale line deduction',
  );
  assert.equal(
    (await InventoryBalance.findOne({ variantId: variant.variantId }))?.onHand,
    originalStock?.onHand,
  );
  assert.equal(
    (await InventoryCostBalance.findOne({ variantId: variant.variantId }))?.onHandCostVnd,
    originalCost?.onHandCostVnd,
  );
  assert.equal((await Payment.findOne({ orderId: id }))?.status, 'PAID');
  const day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const report = await readBusinessReport({ from: day, to: day });
  assert.ok(BigInt(report.summary.allGoodsRevenueVnd) >= linePaid);
  assert.equal(await BusinessEvent.countDocuments({ decisionId }), 2);
  const paid = await Payment.findOne({ orderId: id });
  assert.ok(paid);
  const adminUser = await User.findOne({ role: 'ADMIN', isActive: true });
  assert.ok(adminUser);
  await RefundCase.create({
    orderId: id,
    paymentId: paid._id,
    targetAmountVnd: 1n,
    reason: 'PD05_SURPLUS',
    createdBy: adminUser._id,
    notes: 'TEST_ONLY exception unrelated to sale return',
  });
  const beforeRefusal = (await Order.findById(id))!.version;
  assert.equal(
    (
      await checkoutApiRequest(
        endpoint,
        'POST',
        {
          ...payload,
          expectedVersion: 2,
          idempotencyKey: 'TEST_COST_012_SURPLUS_NOT_SALE',
        },
        admin,
      )
    ).status,
    409,
    'Exception refund cannot become a new sale deduction',
  );
  assert.equal((await Order.findById(id))?.version, beforeRefusal);
  assert.equal(await BusinessEvent.countDocuments({ decisionId }), 2);
});

test('TC-30: report flags an orphan known SALE as missing cost instead of inventing COGS', async () => {
  const admin = reportAdminSession!;
  const orderId = new Types.ObjectId();
  const itemId = new Types.ObjectId();
  await Order.collection.insertOne({
    _id: orderId,
    orderCode: 'TEST-ORPHAN-COST',
    customerId: new Types.ObjectId(),
    idempotencyKey: `test-orphan-${orderId}`,
    demoOnly: false,
  });
  await BusinessEvent.create({
    sourceKey: `test-only-orphan-sale:${orderId}`,
    sourceType: 'TEST_ONLY_ORPHAN_SALE',
    sourceId: orderId,
    sourceLineId: itemId,
    kind: 'SALE',
    orderId,
    orderItemId: itemId,
    quantity: 1n,
    amountVnd: 1_000n,
    costState: 'KNOWN',
    scope: 'UNCLASSIFIED',
    effectiveAt: new Date('2030-01-01T12:00:00.000Z'),
  });
  const query = 'from=2030-01-01&to=2030-01-01';
  const response = await checkoutApiRequest(`/api/admin/reports/business?${query}`, 'GET', undefined, admin);
  assert.equal(response.status, 200);
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/reports/business?${query}&unknownAmount=1`,
        'GET',
        undefined,
        admin,
      )
    ).status,
    400,
  );
  for (const invalid of ['page=1.0', 'page=1e2', 'page=0', 'limit=100', 'from=2030-02-01', 'to=2029-12-31']) {
    const parameter = invalid.startsWith('from=')
      ? query.replace('from=2030-01-01', invalid)
      : invalid.startsWith('to=')
        ? query.replace('to=2030-01-01', invalid)
        : `${query}&${invalid}`;
    assert.equal(
      (await checkoutApiRequest(`/api/admin/reports/business?${parameter}`, 'GET', undefined, admin)).status,
      400,
      invalid,
    );
  }
  const report = (await response.json()) as {
    summary: {
      allGoodsRevenueVnd: string;
      knownCostGoodsRevenueVnd: string;
      missingCostGoodsRevenueVnd: string;
      missingCostOrderCount: number;
      allGrossProfitVnd: string | null;
    };
  };
  assert.equal(report.summary.allGoodsRevenueVnd, '1000');
  assert.equal(report.summary.knownCostGoodsRevenueVnd, '0');
  assert.equal(report.summary.missingCostGoodsRevenueVnd, '1000');
  assert.equal(report.summary.missingCostOrderCount, 1);
  assert.equal(report.summary.allGrossProfitVnd, null);
  const beyondEnd = await checkoutApiRequest(
    '/api/admin/reports/business?from=2029-12-31&to=2029-12-31',
    'GET',
    undefined,
    admin,
  );
  assert.equal(beyondEnd.status, 200);
  assert.equal(
    ((await beyondEnd.json()) as { summary: { allGoodsRevenueVnd: string } }).summary.allGoodsRevenueVnd,
    '0',
  );
  const missing = await checkoutApiRequest(
    `/api/admin/reports/business/missing-cost?${query}&q=${orderId}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(missing.status, 200);
  const body = (await missing.json()) as { items: Array<{ reason: string; orderId: string }> };
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0]?.orderId, String(orderId));
  assert.match(body.items[0]!.reason, /COGS|giá vốn bán/i);
  for (const ignoredFilter of [
    'groupBy=sku',
    `categoryId=${new Types.ObjectId()}`,
    `productId=${new Types.ObjectId()}`,
    'limit=100',
    'page=0',
  ]) {
    assert.equal(
      (
        await checkoutApiRequest(
          `/api/admin/reports/business/missing-cost?${query}&${ignoredFilter}`,
          'GET',
          undefined,
          admin,
        )
      ).status,
      400,
      ignoredFilter,
    );
  }
  const stalePage = await checkoutApiRequest(
    `/api/admin/reports/business/missing-cost?${query}&page=999999`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(stalePage.status, 200);
  assert.deepEqual((await stalePage.json()) as { page: number; totalItems: number; items: unknown[] }, {
    timezone: 'Asia/Ho_Chi_Minh',
    page: 1,
    pageSize: 10,
    totalItems: 1,
    totalPages: 1,
    items: [{ ...body.items[0] }],
  });
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/reports/business/missing-cost?${query}`,
        'GET',
        undefined,
        foundStaffSession!,
      )
    ).status,
    403,
  );
});

test('TC-12/26: report groups and searches immutable category/product/SKU sale labels, not a current catalog name', async () => {
  const admin = reportAdminSession ?? (await loginCheckoutUser((await createCheckoutUser('ADMIN')).email));
  const orderId = new Types.ObjectId();
  const itemId = new Types.ObjectId();
  await Order.collection.insertOne({
    _id: orderId,
    orderCode: 'TEST-SNAPSHOT-COST',
    customerId: new Types.ObjectId(),
    idempotencyKey: `test-snapshot-${orderId}`,
    demoOnly: false,
  });
  const variantId = new Types.ObjectId();
  const categoryId = new Types.ObjectId();
  const productId = new Types.ObjectId();
  const common = {
    sourceType: 'TEST_ONLY_SNAPSHOT',
    sourceId: orderId,
    sourceLineId: itemId,
    orderId,
    orderItemId: itemId,
    variantId,
    categoryIdSnapshot: categoryId,
    productIdSnapshot: productId,
    skuSnapshot: 'SKU-LUC-BAN',
    productNameSnapshot: 'Ghế gỗ lúc bán',
    productCodeSnapshot: 'SP-LUC-BAN',
    categoryNameSnapshot: 'Ghế ăn lúc bán',
    quantity: 1n,
    costState: 'KNOWN' as const,
    scope: 'UNCLASSIFIED' as const,
    effectiveAt: new Date('2030-01-02T12:00:00.000Z'),
  };
  await BusinessEvent.create([
    { ...common, sourceKey: `sale:${orderId}`, kind: 'SALE', amountVnd: 1_000n },
    { ...common, sourceKey: `cogs:${orderId}`, kind: 'COGS', amountVnd: 300n },
  ]);
  const base = 'from=2030-01-02&to=2030-01-02';
  for (const [groupBy, q, expected] of [
    ['category', 'Ghế ăn lúc bán', 'Ghế ăn lúc bán'],
    ['product', 'SP-LUC-BAN', 'Ghế gỗ lúc bán'],
    ['sku', 'SKU-LUC-BAN', 'SKU-LUC-BAN'],
    ['category', 'Ghe an luc ban', 'Ghế ăn lúc bán'],
    ['product', 'Ghe go luc ban', 'Ghế gỗ lúc bán'],
  ]) {
    const response = await checkoutApiRequest(
      `/api/admin/reports/business?${base}&groupBy=${groupBy}&q=${encodeURIComponent(q)}`,
      'GET',
      undefined,
      admin,
    );
    assert.equal(response.status, 200);
    const result = (await response.json()) as { items: Array<{ label: string; allGoodsRevenueVnd: string }> };
    assert.equal(
      result.items.length,
      1,
      `${groupBy} must match sale-time text without a live catalog record`,
    );
    assert.equal(result.items[0]?.label, expected);
    assert.equal(result.items[0]?.allGoodsRevenueVnd, '1000');
  }
});
