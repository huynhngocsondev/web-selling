import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import AdministrativeLocality from '../../src/models/AdministrativeLocality.js';
import Cart from '../../src/models/Cart.js';
import CatalogLifecycleEvent from '../../src/models/CatalogLifecycleEvent.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import LocalityCatalogVersion from '../../src/models/LocalityCatalogVersion.js';
import Order from '../../src/models/Order.js';
import Product from '../../src/models/Product.js';
import ShippingConfigFence from '../../src/models/ShippingConfigFence.js';
import ShippingGroup from '../../src/models/ShippingGroup.js';
import ShippingRate from '../../src/models/ShippingRate.js';
import Variant from '../../src/models/Variant.js';
import { archiveCatalogRecord } from '../../src/catalog/catalog-lifecycle-service.js';
import {
  getCustomerCart,
  getGuestCart,
  mergeGuestCartIntoCustomer,
  putGuestCartItem,
} from '../../src/cart/cart-service.js';
import { assertOrderPurchaseSnapshot } from '../helpers/catalog-lifecycle-fixtures.js';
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

after(stopCheckoutApiTest);

let adminId = '';
let admin: CheckoutTestSession;
let localityId = '';
let shippingGroupId = '';

before(async () => {
  await startCheckoutApiTest();
  const adminUser = await createCheckoutUser('ADMIN');
  adminId = String(adminUser._id);
  admin = await loginCheckoutUser(adminUser.email);

  const group = await ShippingGroup.create({
    code: 'lifecycle-test-group',
    name: 'TEST_ONLY lifecycle group',
    perUnitSurchargeVnd: 1_000n,
    isActive: true,
    revision: 0,
    createdBy: adminId,
    updatedBy: adminId,
  });
  shippingGroupId = String(group._id);
  const version = await LocalityCatalogVersion.create({
    sourceUrl: 'TEST_ONLY',
    sourcePublisher: 'TEST_ONLY',
    sourceDocumentId: 'TEST_ONLY',
    sourceVersion: 'TEST_ONLY',
    effectiveDate: 'TEST_ONLY',
    format: 'TEST_ONLY',
    checksumSha256: '0'.repeat(64),
    status: 'CURRENT',
    downloadedAt: new Date(),
    importedAt: new Date(),
    importedBy: adminId,
  });
  const locality = await AdministrativeLocality.create({
    catalogVersionId: version._id,
    sourceLocalityCode: '01',
    name: 'TEST_ONLY lifecycle locality',
    level: 'TEST_ONLY',
  });
  localityId = String(locality._id);
  await ShippingRate.create({
    localityId: locality._id,
    baseFeeVnd: 10_000n,
    isServed: true,
    revision: 1,
    createdBy: adminId,
    updatedBy: adminId,
  });
  await ShippingConfigFence.create([
    { _id: `locality-rate:${locality._id}`, revision: 0, updatedAt: new Date() },
    { _id: `shipping-group:${group._id}`, revision: 0, updatedAt: new Date() },
  ]);
});

async function newSellableVariant() {
  const fixture = await createCheckoutVariant();
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${fixture.variantId}`,
    'PATCH',
    { shippingGroupId },
    admin,
  );
  assert.equal(assignment.status, 200, await assignment.clone().text());
  return fixture;
}

async function newCustomer() {
  const user = await createCheckoutUser('CUSTOMER');
  return { id: String(user._id), session: await loginCheckoutUser(user.email) };
}

function quoteRequest(cart: { cartId: string; version: number }) {
  return {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY recipient',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY street',
    localityId,
    wardCode: '00004',
  };
}

test('quote issued before archive cannot create an order or reservation afterward', async () => {
  const variant = await newSellableVariant();
  const variantId = variant.variantId;
  const buyer = await newCustomer();
  const cart = await addCheckoutCartLine(buyer.id, variantId);
  const input = quoteRequest(cart);
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', input, buyer.session);
  assert.equal(quoteResponse.status, 200, await quoteResponse.clone().text());
  const quote = (await quoteResponse.json()) as { quoteFingerprint: string };

  const product = await Variant.findById(variantId)
    .select('productId')
    .lean<{ productId: import('mongoose').Types.ObjectId }>();
  assert.ok(product);
  const before = {
    orderCount: await Order.countDocuments(),
    reservationCount: await InventoryReservation.countDocuments(),
    movementCount: await InventoryMovement.countDocuments(),
    balance: await InventoryBalance.findOne({ variantId }).lean(),
    cart: await Cart.findById(cart.cartId).lean(),
  };
  const archived = await checkoutApiRequest(
    `/api/admin/catalog/products/${product.productId}/archive`,
    'POST',
    {},
    admin,
  );
  assert.equal(archived.status, 200, await archived.clone().text());

  const currentCartResponse = await checkoutApiRequest('/api/cart', 'GET', undefined, buyer.session);
  assert.equal(currentCartResponse.status, 200);
  const currentCart = (await currentCartResponse.json()) as {
    items: Array<{ variantId: string; quantity: string; image: unknown; availability: { state: string } }>;
  };
  assert.equal(currentCart.items[0]?.variantId, variantId);
  assert.equal(currentCart.items[0]?.quantity, '2');
  assert.equal(currentCart.items[0]?.availability.state, 'PRODUCT_ARCHIVED');
  assert.equal(currentCart.items[0]?.image, null);

  const placement = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...input,
      quoteFingerprint: quote.quoteFingerprint,
      method: 'COD',
      idempotencyKey: 'TEST-LIFECYCLE-STALE-QUOTE-001',
    },
    buyer.session,
  );
  assert.equal(placement.status, 409, await placement.clone().text());
  assert.equal(((await placement.json()) as { error: { code: string } }).error.code, 'INVENTORY_CHANGED');
  assert.equal(await Order.countDocuments(), before.orderCount);
  assert.equal(await InventoryReservation.countDocuments(), before.reservationCount);
  assert.equal(await InventoryMovement.countDocuments(), before.movementCount);
  assert.deepEqual(await InventoryBalance.findOne({ variantId }).lean(), before.balance);
  assert.deepEqual(await Cart.findById(cart.cartId).lean(), before.cart);
});

test('archived SKU line remains removable but cannot be increased in the old cart', async () => {
  const variant = await newSellableVariant();
  const buyer = await newCustomer();
  const cart = await addCheckoutCartLine(buyer.id, variant.variantId);
  const archived = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variant.variantId}/archive`,
    'POST',
    {},
    admin,
  );
  assert.equal(archived.status, 200, await archived.clone().text());

  const current = (await checkoutApiRequest('/api/cart', 'GET', undefined, buyer.session).then((response) =>
    response.json(),
  )) as {
    cartId: string;
    version: number;
    items: Array<{ variantId: string; quantity: string; availability: { state: string } }>;
  };
  assert.equal(
    current.items.find((item) => item.variantId === variant.variantId)?.availability.state,
    'VARIANT_ARCHIVED',
  );
  const increase = await checkoutApiRequest(
    `/api/cart/items/${variant.variantId}`,
    'PUT',
    {
      expectedOwner: 'CUSTOMER',
      expectedCartId: current.cartId,
      expectedVersion: current.version,
      quantity: '3',
    },
    buyer.session,
  );
  assert.equal(increase.status, 409);
  const afterIncrease = (await checkoutApiRequest('/api/cart', 'GET', undefined, buyer.session).then(
    (response) => response.json(),
  )) as {
    cartId: string;
    version: number;
    items: Array<{ variantId: string; quantity: string }>;
  };
  assert.equal(afterIncrease.items[0]?.quantity, '2');
  const reduce = await checkoutApiRequest(
    `/api/cart/items/${variant.variantId}`,
    'PUT',
    {
      expectedOwner: 'CUSTOMER',
      expectedCartId: afterIncrease.cartId,
      expectedVersion: afterIncrease.version,
      quantity: '1',
    },
    buyer.session,
  );
  assert.equal(reduce.status, 200);
  const afterReduce = (await reduce.json()) as { cartId: string; version: number };
  const remove = await checkoutApiRequest(
    `/api/cart/items/${variant.variantId}`,
    'DELETE',
    {
      expectedOwner: 'CUSTOMER',
      expectedCartId: afterReduce.cartId,
      expectedVersion: afterReduce.version,
    },
    buyer.session,
  );
  assert.equal(remove.status, 200);
  assert.equal(((await remove.json()) as { items: unknown[] }).items.length, 0);
  assert.equal((await Cart.findById(cart.cartId).lean())?.items.length, 0);
});

test('merging a guest line after SKU archive keeps it unavailable and quote rejects it', async () => {
  const variant = await newSellableVariant();
  const buyer = await newCustomer();
  const guestCart = await getGuestCart(undefined);
  const guestToken = guestCart.cookie?.token;
  assert.ok(guestToken);
  await putGuestCartItem(guestToken, {
    expectedOwner: 'GUEST',
    expectedCartId: guestCart.dto.cartId,
    expectedVersion: guestCart.dto.version,
    variantId: variant.variantId,
    quantity: '2',
  });
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/variants/${variant.variantId}/archive`, 'POST', {}, admin))
      .status,
    200,
  );
  await mergeGuestCartIntoCustomer(buyer.id, guestToken);
  const customerCart = await getCustomerCart(buyer.id);
  assert.equal(customerCart.dto.items.length, 1);
  assert.equal(customerCart.dto.items[0]?.availability.state, 'VARIANT_ARCHIVED');
  const quote = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    quoteRequest({
      cartId: customerCart.dto.cartId,
      version: customerCart.dto.version,
    }),
    buyer.session,
  );
  assert.equal(quote.status, 409);
  assert.equal(((await quote.json()) as { error: { code: string } }).error.code, 'INVENTORY_CHANGED');
});

test('old order detail continues to use its purchase snapshot after product and SKU archive', async () => {
  const variant = await newSellableVariant();
  const buyer = await newCustomer();
  const cart = await addCheckoutCartLine(buyer.id, variant.variantId);
  const input = quoteRequest(cart);
  const quoteResponse = await checkoutApiRequest('/api/checkout/quote', 'POST', input, buyer.session);
  assert.equal(quoteResponse.status, 200, await quoteResponse.clone().text());
  const quote = (await quoteResponse.json()) as { quoteFingerprint: string };
  const placed = await checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...input,
      quoteFingerprint: quote.quoteFingerprint,
      method: 'COD',
      idempotencyKey: 'TEST-LIFECYCLE-SNAPSHOT-001',
    },
    buyer.session,
  );
  assert.equal(placed.status, 201, await placed.clone().text());
  const placedBody = (await placed.json()) as {
    order: {
      id: string;
      items: Array<{
        productName: string;
        sku: string;
        unitPriceVnd: string;
        quantity: string;
        lineTotalVnd: string;
      }>;
      subtotalVnd: string;
      totalVnd: string;
    };
  };
  const snapshot = structuredClone(placedBody.order);
  const variantDoc = await Variant.findById(variant.variantId)
    .select('productId')
    .lean<{ productId: import('mongoose').Types.ObjectId }>();
  assert.ok(variantDoc);

  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/variants/${variant.variantId}/archive`, 'POST', {}, admin))
      .status,
    200,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/products/${variantDoc.productId}/archive`,
        'POST',
        {},
        admin,
      )
    ).status,
    200,
  );
  const detail = await checkoutApiRequest(
    `/api/orders/${placedBody.order.id}`,
    'GET',
    undefined,
    buyer.session,
  );
  assert.equal(detail.status, 200, await detail.clone().text());
  const detailOrder = (
    (await detail.json()) as { order: { items: Array<Record<string, unknown>>; totalVnd: string } }
  ).order;
  assert.deepEqual(detailOrder.items, snapshot.items);
  assert.equal(detailOrder.totalVnd, snapshot.totalVnd);
  assert.equal(
    await CatalogLifecycleEvent.countDocuments({ targetId: variant.variantId, action: 'ARCHIVE' }),
    1,
  );
  await assertOrderPurchaseSnapshot(placedBody.order.id, {
    items: placedBody.order.items.map(({ productName, sku, unitPriceVnd, quantity, lineTotalVnd }) => ({
      productName,
      sku,
      unitPriceVnd,
      quantity,
      lineTotalVnd,
    })),
    subtotalVnd: placedBody.order.subtotalVnd,
    totalVnd: placedBody.order.totalVnd,
  });
});
