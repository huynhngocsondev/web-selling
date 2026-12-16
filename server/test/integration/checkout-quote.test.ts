import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import Cart from '../../src/models/Cart.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import InventoryMovement from '../../src/models/InventoryMovement.js';
import InventoryReservation from '../../src/models/InventoryReservation.js';
import Order from '../../src/models/Order.js';
import AdministrativeLocality from '../../src/models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../../src/models/LocalityCatalogVersion.js';
import ShippingGroup from '../../src/models/ShippingGroup.js';
import ShippingRate from '../../src/models/ShippingRate.js';
import ShippingConfigFence from '../../src/models/ShippingConfigFence.js';
import Variant from '../../src/models/Variant.js';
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

let customerId = '';
let customerCartId = '';
let customerCartVersion = 0;
let variantId = '';
let testLocalityId = '';
let testGroupId = '';
let testRateId = '';
let testCatalogVersion: Record<string, unknown>;
let customerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminSession: CheckoutTestSession;

before(async () => {
  await startCheckoutApiTest();
  const [customer, staff, admin] = await Promise.all([
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('ADMIN'),
  ]);
  customerId = String(customer._id);
  [customerSession, staffSession, adminSession] = await Promise.all([
    loginCheckoutUser(customer.email),
    loginCheckoutUser(staff.email),
    loginCheckoutUser(admin.email),
  ]);
  const variant = await createCheckoutVariant();
  variantId = variant.variantId;
  const group = await ShippingGroup.create({
    code: 'test-only-quote-group',
    name: 'TEST_ONLY quote group',
    perUnitSurchargeVnd: 5_000n,
    isActive: true,
    revision: 0,
    createdBy: admin._id,
    updatedBy: admin._id,
  });
  testGroupId = String(group._id);
  const assignment = await checkoutApiRequest(
    `/api/admin/catalog/variants/${variantId}`,
    'PATCH',
    {
      shippingGroupId: String(group._id),
    },
    adminSession,
  );
  assert.equal(assignment.status, 200);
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
    importedBy: admin._id,
  });
  testCatalogVersion = version.toObject();
  const locality = await AdministrativeLocality.create({
    catalogVersionId: version._id,
    sourceLocalityCode: '01',
    name: 'TEST_ONLY locality',
    level: 'TEST_ONLY',
  });
  testLocalityId = String(locality._id);
  const rate = await ShippingRate.create({
    localityId: locality._id,
    baseFeeVnd: 100_000n,
    isServed: true,
    revision: 3,
    createdBy: admin._id,
    updatedBy: admin._id,
  });
  testRateId = String(rate._id);
  await ShippingConfigFence.create([
    { _id: `locality-rate:${locality._id}`, revision: 1, updatedAt: new Date() },
    { _id: `shipping-group:${group._id}`, revision: 1, updatedAt: new Date() },
  ]);
  const cart = await addCheckoutCartLine(customerId, variantId);
  customerCartId = cart.cartId;
  customerCartVersion = cart.version;
});

const quotePayload = () => ({
  expectedCartId: customerCartId,
  expectedCartVersion: customerCartVersion,
  recipientName: 'TEST_ONLY recipient',
  phone: '0000000000',
  streetAddress: 'TEST_ONLY street',
  localityId: testLocalityId,
  wardCode: '00004',
});

test('guest receives 401 when requesting a quote', async () => {
  const response = await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload());
  assert.equal(response.status, 401);
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    'AUTHENTICATION_REQUIRED',
  );
});

test('without a current catalogue, CUSTOMER quote is unavailable', async () => {
  await LocalityCatalogVersion.deleteOne({ sourcePublisher: 'TEST_ONLY' });
  const response = await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload(), customerSession);
  assert.equal(response.status, 503, JSON.stringify(await response.clone().json()));
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    'LOCALITY_CATALOG_UNAVAILABLE',
  );
  assert.equal(response.headers.get('cache-control'), 'no-store');
  await LocalityCatalogVersion.create(testCatalogVersion);
});

test('without a current catalogue, CUSTOMER locality selector is unavailable', async () => {
  await LocalityCatalogVersion.deleteOne({ sourcePublisher: 'TEST_ONLY' });
  const response = await checkoutApiRequest('/api/checkout/localities', 'GET', undefined, customerSession);
  assert.equal(response.status, 503);
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    'LOCALITY_CATALOG_UNAVAILABLE',
  );
  await LocalityCatalogVersion.create(testCatalogVersion);
});

test('ward catalogue is available only to CUSTOMER and rejects unknown provinces', async () => {
  const guest = await checkoutApiRequest('/api/checkout/wards?provinceCode=01', 'GET');
  assert.equal(guest.status, 401);

  const response = await checkoutApiRequest(
    '/api/checkout/wards?provinceCode=01',
    'GET',
    undefined,
    customerSession,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = (await response.json()) as {
    provinceCode: string;
    wards: Array<{ code: string; name: string }>;
  };
  assert.equal(body.provinceCode, '01');
  assert.ok(body.wards.some((ward) => ward.code === '00004' && ward.name === 'Phường Ba Đình'));

  const unknownProvince = await checkoutApiRequest(
    '/api/checkout/wards?provinceCode=99',
    'GET',
    undefined,
    customerSession,
  );
  assert.equal(unknownProvince.status, 400);
  const invalidProvince = await checkoutApiRequest(
    '/api/checkout/wards?provinceCode=010',
    'GET',
    undefined,
    customerSession,
  );
  assert.equal(invalidProvince.status, 400);

  assert.equal(
    (await checkoutApiRequest('/api/checkout/wards?provinceCode=01', 'GET', undefined, staffSession)).status,
    403,
  );
  assert.equal(
    (await checkoutApiRequest('/api/checkout/wards?provinceCode=01', 'GET', undefined, adminSession)).status,
    403,
  );
});

test('checkout quote requires a ward that belongs to the selected province', async () => {
  const missingWard = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    {
      ...quotePayload(),
      wardCode: undefined,
    },
    customerSession,
  );
  assert.equal(missingWard.status, 400);

  const wrongProvinceWard = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    {
      ...quotePayload(),
      wardCode: '01273',
    },
    customerSession,
  );
  assert.equal(wrongProvinceWard.status, 400);
});

test('CUSTOMER quote uses current full cart, price, availability and D-05 fee breakdown', async () => {
  const response = await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload(), customerSession);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = (await response.json()) as {
    cartId: string;
    cartVersion: number;
    lines: {
      quantity: string;
      unitPriceVnd: string;
      availableQuantity: string;
      shippingGroup: { surchargeTotalVnd: string };
    }[];
    baseFeeVnd: string;
    groupSurchargeVnd: string;
    shippingFeeVnd: string;
    subtotalVnd: string;
    totalVnd: string;
    quoteFingerprint: string;
    shippingAddress: { wardCode: string; wardName: string };
  };
  assert.equal(body.cartId, customerCartId);
  assert.equal(body.cartVersion, customerCartVersion);
  assert.equal(body.lines.length, 1);
  assert.equal(body.lines[0]?.quantity, '2');
  assert.equal(body.lines[0]?.unitPriceVnd, '12500000');
  assert.equal(body.lines[0]?.availableQuantity, '8');
  assert.equal(body.lines[0]?.shippingGroup.surchargeTotalVnd, '10000');
  assert.equal(body.baseFeeVnd, '100000');
  assert.equal(body.groupSurchargeVnd, '10000');
  assert.equal(body.shippingFeeVnd, '110000');
  assert.equal(body.subtotalVnd, '25000000');
  assert.equal(body.totalVnd, '25110000');
  assert.equal(body.shippingAddress.wardCode, '00004');
  assert.equal(body.shippingAddress.wardName, 'Phường Ba Đình');
  assert.match(body.quoteFingerprint, /^[a-f0-9]{64}$/);
});

test('stale customer cart version is rejected without modifying the cart or inventory', async () => {
  const beforeCart = await Cart.findById(customerCartId).lean();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean();
  const response = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    {
      ...quotePayload(),
      expectedCartVersion: customerCartVersion + 1,
    },
    customerSession,
  );
  assert.equal(response.status, 409);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'CART_CHANGED');
  assert.equal((await Cart.findById(customerCartId).lean())?.version, beforeCart?.version);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.onHand, beforeBalance?.onHand);
  assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.reserved, beforeBalance?.reserved);
});

test('insufficient available stock rejects the full-cart quote without changing stock or cart', async () => {
  const beforeCart = await Cart.findById(customerCartId).lean();
  const beforeBalance = await InventoryBalance.findOne({ variantId }).lean();
  assert.ok(beforeBalance);
  try {
    await InventoryBalance.updateOne({ variantId }, { $set: { onHand: 1n, reserved: 0n } });
    const response = await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload(), customerSession);
    assert.equal(response.status, 409);
    assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'INVENTORY_CHANGED');
    assert.equal((await Cart.findById(customerCartId).lean())?.version, beforeCart?.version);
    assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.onHand, 1);
    assert.equal((await InventoryBalance.findOne({ variantId }).lean())?.reserved, 0);
  } finally {
    await InventoryBalance.updateOne(
      { variantId },
      {
        $set: {
          onHand: beforeBalance.onHand,
          reserved: beforeBalance.reserved,
          openingStatus: beforeBalance.openingStatus,
        },
      },
    );
  }
});

test('quote reads current backend price and fingerprints the changed breakdown', async () => {
  const firstResponse = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    quotePayload(),
    customerSession,
  );
  assert.equal(firstResponse.status, 200);
  const first = (await firstResponse.json()) as { quoteFingerprint: string; subtotalVnd: string };
  const originalVariant = await Variant.findById(variantId).exec();
  assert.ok(originalVariant);
  const originalPrice = originalVariant.priceVnd;
  try {
    await Variant.updateOne({ _id: variantId }, { $set: { priceVnd: 13_000_000n } });
    const secondResponse = await checkoutApiRequest(
      '/api/checkout/quote',
      'POST',
      quotePayload(),
      customerSession,
    );
    assert.equal(secondResponse.status, 200);
    const second = (await secondResponse.json()) as {
      quoteFingerprint: string;
      subtotalVnd: string;
      lines: Array<{ unitPriceVnd: string }>;
    };
    assert.equal(second.lines[0]?.unitPriceVnd, '13000000');
    assert.equal(second.subtotalVnd, '26000000');
    assert.notEqual(second.quoteFingerprint, first.quoteFingerprint);
  } finally {
    await Variant.updateOne({ _id: variantId }, { $set: { priceVnd: originalPrice } });
  }
});

test('quote refresh reflects a serialized rate/group revision instead of mixing the old fee breakdown', async () => {
  const firstResponse = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    quotePayload(),
    customerSession,
  );
  assert.equal(firstResponse.status, 200);
  const first = (await firstResponse.json()) as {
    quoteFingerprint: string;
    shippingFeeVnd: string;
    revisions: { fences: Record<string, number> };
  };
  assert.equal(first.shippingFeeVnd, '110000');

  const rateResponse = await checkoutApiRequest(
    `/api/admin/shipping/rates/${testRateId}`,
    'PATCH',
    {
      expectedRevision: 3,
      baseFeeVnd: '110000',
      isServed: true,
    },
    adminSession,
  );
  assert.equal(rateResponse.status, 200);
  const groupResponse = await checkoutApiRequest(
    `/api/admin/shipping/groups/${testGroupId}`,
    'PATCH',
    {
      expectedRevision: 0,
      perUnitSurchargeVnd: '6000',
      isActive: true,
    },
    adminSession,
  );
  assert.equal(groupResponse.status, 200);

  const refreshedResponse = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    quotePayload(),
    customerSession,
  );
  assert.equal(refreshedResponse.status, 200);
  const refreshed = (await refreshedResponse.json()) as {
    quoteFingerprint: string;
    baseFeeVnd: string;
    groupSurchargeVnd: string;
    shippingFeeVnd: string;
    revisions: { fences: Record<string, number> };
  };
  assert.equal(refreshed.baseFeeVnd, '110000');
  assert.equal(refreshed.groupSurchargeVnd, '12000');
  assert.equal(refreshed.shippingFeeVnd, '122000');
  assert.notEqual(refreshed.quoteFingerprint, first.quoteFingerprint);
  assert.equal(refreshed.revisions.fences[`locality-rate:${testLocalityId}`], 2);
  assert.equal(refreshed.revisions.fences[`shipping-group:${testGroupId}`], 2);
  assert.equal(refreshed.revisions.fences[`variant-group:${variantId}`], 1);
});

test('CUSTOMER cannot submit client-controlled prices, fees, totals, stock, owner or role', async () => {
  const response = await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    {
      ...quotePayload(),
      unitPriceVnd: '1',
      baseFeeVnd: '0',
      groupSurchargeVnd: '0',
      totalVnd: '0',
      onHand: '999999',
      userId: new mongoose.Types.ObjectId().toString(),
      role: 'ADMIN',
    },
    customerSession,
  );
  assert.equal(response.status, 400);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'CHECKOUT_INVALID_INPUT');
});

test('STAFF cannot request a customer quote', async () => {
  const response = await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload(), staffSession);
  assert.equal(response.status, 403);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'FORBIDDEN');
});

test('ADMIN cannot request a customer quote through the storefront endpoint', async () => {
  const response = await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload(), adminSession);
  assert.equal(response.status, 403);
  assert.equal(((await response.json()) as { error: { code: string } }).error.code, 'FORBIDDEN');
});

test('quote requests do not change cart, inventory, orders, reservations or movement data', async () => {
  const cartBefore = await Cart.findById(customerCartId).lean().exec();
  const balanceBefore = await InventoryBalance.findOne({ variantId }).lean().exec();
  const countsBefore = {
    carts: await Cart.countDocuments(),
    balances: await InventoryBalance.countDocuments(),
    orders: await Order.countDocuments(),
    reservations: await InventoryReservation.countDocuments(),
    movements: await InventoryMovement.countDocuments(),
  };

  await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload());
  await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload(), customerSession);
  await checkoutApiRequest(
    '/api/checkout/quote',
    'POST',
    { ...quotePayload(), totalVnd: '0' },
    customerSession,
  );
  await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload(), staffSession);
  await checkoutApiRequest('/api/checkout/quote', 'POST', quotePayload(), adminSession);

  const cartAfter = await Cart.findById(customerCartId).lean().exec();
  const balanceAfter = await InventoryBalance.findOne({ variantId }).lean().exec();
  assert.equal(cartAfter?.version, cartBefore?.version);
  assert.deepEqual(cartAfter?.items, cartBefore?.items);
  assert.equal(balanceAfter?.onHand, balanceBefore?.onHand);
  assert.equal(balanceAfter?.reserved, balanceBefore?.reserved);
  assert.deepEqual(
    {
      carts: await Cart.countDocuments(),
      balances: await InventoryBalance.countDocuments(),
      orders: await Order.countDocuments(),
      reservations: await InventoryReservation.countDocuments(),
      movements: await InventoryMovement.countDocuments(),
    },
    countsBefore,
  );
});
