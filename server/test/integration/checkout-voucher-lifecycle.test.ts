import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import Cart from '../../src/models/Cart.js';
import CustomerFirstOrderVoucherBenefit from '../../src/models/CustomerFirstOrderVoucherBenefit.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import Voucher from '../../src/models/Voucher.js';
import VoucherCodeRegistry from '../../src/models/VoucherCodeRegistry.js';
import VoucherCustomerUsage from '../../src/models/VoucherCustomerUsage.js';
import VoucherUsage from '../../src/models/VoucherUsage.js';
import { setInternalOrderServiceTestHooks } from '../../src/orders/order-service.js';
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
import { VOUCHER_ATTEMPT_LIMIT } from '../../src/vouchers/voucher-rate-limit.js';

interface CartHandle {
  cartId: string;
  version: number;
}

interface QuoteBody {
  quoteFingerprint: string;
  subtotalVnd: string;
  shippingFeeVnd: string;
  discountVnd: string;
  totalVnd: string;
  voucherCode: string | null;
  voucherId: string | null;
  voucherAppliedLines: Array<{
    orderItemId: string;
    productId: string | null;
    quantity: string;
    eligibleSubtotalVnd: string;
    discountAllocationVnd: string;
  }>;
}

interface ErrorBody {
  error: { code: string; message: string };
}

after(stopCheckoutApiTest);

let adminSession: CheckoutTestSession;
let customerASession: CheckoutTestSession;
let customerBSession: CheckoutTestSession;
let newCustomerSession: CheckoutTestSession;
let rollbackCustomerSession: CheckoutTestSession;
let staffSession: CheckoutTestSession;
let adminId = '';
let customerAId = '';
let customerBId = '';
let newCustomerId = '';
let rollbackCustomerId = '';
let localityId = '';
let groupId = '';
const variantIds: string[] = [];

before(async () => {
  await startCheckoutApiTest();
  assert.match(mongoose.connection.name, /^webselling_auth_checkout_[a-z0-9_-]+_test$/);
  // Explicitly build the unique indexes used by duplicate/NEW_CUSTOMER guards.
  await Promise.all([
    Voucher.init(),
    VoucherCodeRegistry.init(),
    VoucherUsage.init(),
    VoucherCustomerUsage.init(),
    CustomerFirstOrderVoucherBenefit.init(),
  ]);

  const [admin, customerA, customerB, newCustomer, rollbackCustomer, staff] = await Promise.all([
    createCheckoutUser('ADMIN'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('CUSTOMER'),
    createCheckoutUser('STAFF'),
  ]);
  adminId = String(admin._id);
  customerAId = String(customerA._id);
  customerBId = String(customerB._id);
  newCustomerId = String(newCustomer._id);
  rollbackCustomerId = String(rollbackCustomer._id);
  [
    adminSession,
    customerASession,
    customerBSession,
    newCustomerSession,
    rollbackCustomerSession,
    staffSession,
  ] = await Promise.all([
    loginCheckoutUser(admin.email),
    loginCheckoutUser(customerA.email),
    loginCheckoutUser(customerB.email),
    loginCheckoutUser(newCustomer.email),
    loginCheckoutUser(rollbackCustomer.email),
    loginCheckoutUser(staff.email),
  ]);

  const shipping = await seedTestOnlyShippingFixture({ actorId: adminId });
  localityId = shipping.localityId;
  groupId = shipping.shippingGroupId;
  const variants = await Promise.all([createCheckoutVariant(), createCheckoutVariant()]);
  for (const variant of variants) {
    const assignment = await checkoutApiRequest(
      `/api/admin/catalog/variants/${variant.variantId}`,
      'PATCH',
      {
        shippingGroupId: groupId,
      },
      adminSession,
    );
    assert.equal(assignment.status, 200, await assignment.clone().text());
    // Many voucher cases place orders in one test file; give the two fixtures enough stock.
    await InventoryBalance.updateOne(
      { variantId: new mongoose.Types.ObjectId(variant.variantId) },
      { $set: { onHand: 1000n, reserved: 0n, openingStatus: 'OPENING_RECORDED' } },
    ).exec();
    variantIds.push(variant.variantId);
  }
});

function voucherBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const code = `TV-${randomBytes(5).toString('hex').toUpperCase()}`;
  return {
    code,
    name: `TEST_ONLY voucher ${code}`,
    discountType: 'FIXED_AMOUNT',
    discountValue: '500000',
    applicability: 'ALL',
    categoryIds: [],
    productIds: [],
    customerEligibility: 'ALL',
    customerIds: [],
    minOrderVnd: '0',
    maxDiscountVnd: null,
    usageLimit: null,
    perCustomerLimit: null,
    startsAt: new Date(Date.now() - 60_000).toISOString(),
    endsAt: new Date(Date.now() + 86_400_000).toISOString(),
    status: 'ACTIVE',
    ...overrides,
  };
}

async function createVoucherApi(
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; code: string }> {
  const body = voucherBody(overrides);
  const response = await checkoutApiRequest('/api/admin/vouchers', 'POST', body, adminSession);
  assert.equal(response.status, 201, await response.clone().text());
  const created = (await response.json()) as { voucher: { id: string; code: string } };
  return created.voucher;
}

async function cartFor(customerId: string, variants = variantIds): Promise<CartHandle> {
  const existing = await Cart.findOne({
    ownerType: 'CUSTOMER',
    userId: new mongoose.Types.ObjectId(customerId),
    state: 'ACTIVE',
  })
    .lean()
    .exec();
  const existingVariantIds = new Set(
    (existing?.items ?? []).map((item: { variantId: unknown }) => String(item.variantId)),
  );
  let cart: CartHandle | undefined = existing
    ? { cartId: String(existing._id), version: existing.version }
    : undefined;
  for (const variantId of variants) {
    if (!existingVariantIds.has(variantId)) cart = await addCheckoutCartLine(customerId, variantId);
  }
  assert.ok(cart, 'A voucher test cart must contain at least one fixture line.');
  return cart;
}

/** Fresh customer => fresh ACTIVE cart, avoiding duplicate-line validation in reused fixtures. */
async function freshCustomer(): Promise<{ id: string; session: CheckoutTestSession }> {
  const user = await createCheckoutUser('CUSTOMER');
  return { id: String(user._id), session: await loginCheckoutUser(user.email) };
}

async function quoteFor(session: CheckoutTestSession, cart: CartHandle, voucherCode?: string) {
  const input = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY voucher recipient',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY voucher address',
    localityId,
    wardCode: '00004',
    ...(voucherCode === undefined ? {} : { voucherCode }),
  };
  const response = await checkoutApiRequest('/api/checkout/quote', 'POST', input, session);
  return { response, input };
}

async function successfulQuote(
  session: CheckoutTestSession,
  cart: CartHandle,
  voucherCode?: string,
): Promise<QuoteBody> {
  const { response } = await quoteFor(session, cart, voucherCode);
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()) as QuoteBody;
}

async function placeOrder(
  session: CheckoutTestSession,
  input: Record<string, unknown>,
  quoteFingerprint: string,
  idempotencyKey: string,
): Promise<Response> {
  return checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...input,
      quoteFingerprint,
      method: 'COD',
      idempotencyKey,
    },
    session,
  );
}

async function expectVoucherError(response: Response): Promise<void> {
  assert.equal(response.status, 400, await response.clone().text());
  const body = (await response.json()) as ErrorBody;
  assert.equal(body.error.code, 'CHECKOUT_INVALID_INPUT');
}

test('ADMIN CRUD, list filtering and duplicate/invalid input guards keep auditable voucher state', async () => {
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  const rawCode = `  tv-crud-${suffix}  `;
  const expectedCode = `TV-CRUD-${suffix}`;
  const created = await createVoucherApi({ code: rawCode, name: '  TEST_ONLY mã crud  ' });
  assert.equal(created.code, expectedCode);

  const storedCreated = await Voucher.findById(created.id).lean();
  assert.ok(storedCreated);
  assert.equal(storedCreated.code, expectedCode);
  assert.equal(storedCreated.name, 'TEST_ONLY mã crud');
  assert.equal(String(storedCreated.createdBy), adminId);
  assert.equal(storedCreated.status, 'ACTIVE');
  assert.equal(storedCreated.usedCount, 0);
  assert.equal(storedCreated.version, 0);
  assert.ok(storedCreated.createdAt instanceof Date && storedCreated.updatedAt instanceof Date);
  const registry = await VoucherCodeRegistry.find({ code: expectedCode }).lean();
  assert.equal(registry.length, 1);
  assert.equal(String(registry[0]!.voucherId), created.id);
  assert.equal(registry[0]!.status, 'CURRENT');

  const list = await checkoutApiRequest(
    `/api/admin/vouchers?q=tv-crud-${suffix.toLowerCase()}&status=ACTIVE&type=FIXED_AMOUNT&page=999&limit=10`,
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(list.status, 200);
  const listBody = (await list.json()) as {
    items: Array<{ id: string; code: string; status: string; usedCount: number }>;
    page: number;
    totalItems: number;
    totalPages: number;
    pageSize: number;
  };
  assert.equal(listBody.totalItems, 1);
  assert.equal(listBody.totalPages, 1);
  assert.equal(listBody.page, 1);
  assert.equal(listBody.pageSize, 10);
  assert.deepEqual(
    listBody.items.map((item) => [item.id, item.code, item.status, item.usedCount]),
    [[created.id, expectedCode, 'ACTIVE', 0]],
  );

  const patch = await checkoutApiRequest(
    `/api/admin/vouchers/${created.id}`,
    'PATCH',
    {
      name: 'TEST_ONLY mã đã đổi',
      discountValue: '750000',
      status: 'INACTIVE',
    },
    adminSession,
  );
  assert.equal(patch.status, 200, await patch.clone().text());
  const patchBody = (await patch.json()) as { voucher: Record<string, unknown> };
  assert.equal(patchBody.voucher?.id, created.id);
  assert.equal(patchBody.voucher?.code, expectedCode);
  assert.equal(patchBody.voucher?.name, 'TEST_ONLY mã đã đổi');
  assert.equal(patchBody.voucher?.discountValue, '750000');
  assert.equal(patchBody.voucher?.status, 'INACTIVE');
  assert.equal(patchBody.voucher?.version, 1);
  assert.equal(patchBody.voucher?.updatedBy, adminId);
  assert.equal(patchBody.voucher?.voucher, undefined, 'PATCH response must not double-wrap the DTO');
  const storedPatched = await Voucher.findById(created.id).lean();
  assert.equal(storedPatched?.name, 'TEST_ONLY mã đã đổi');
  assert.equal(String(storedPatched?.discountValue), '750000');
  assert.equal(storedPatched?.status, 'INACTIVE');
  assert.equal(storedPatched?.version, 1);
  assert.equal(String(storedPatched?.createdBy), adminId);
  assert.equal(String(storedPatched?.updatedBy), adminId);
  assert.equal(await VoucherCodeRegistry.countDocuments({ code: expectedCode }), 1);

  const activate = await checkoutApiRequest(
    `/api/admin/vouchers/${created.id}/status`,
    'PATCH',
    { status: 'ACTIVE' },
    adminSession,
  );
  assert.equal(activate.status, 200);
  const activateBody = (await activate.json()) as { voucher: { id: string; status: string } };
  assert.equal(activateBody.voucher.id, created.id);
  assert.equal(activateBody.voucher.status, 'ACTIVE');
  const afterActivate = await Voucher.findById(created.id).lean();
  assert.equal(afterActivate?.status, 'ACTIVE');
  assert.equal(afterActivate?.version, 2);
  assert.equal(String(afterActivate?.updatedBy), adminId);

  const expiredStatus = await checkoutApiRequest(
    `/api/admin/vouchers/${created.id}/status`,
    'PATCH',
    { status: 'EXPIRED' },
    adminSession,
  );
  await expectVoucherError(expiredStatus);
  const afterBadStatus = await Voucher.findById(created.id).lean();
  assert.equal(afterBadStatus?.status, 'ACTIVE');
  assert.equal(afterBadStatus?.version, 2);

  const duplicate = await checkoutApiRequest(
    '/api/admin/vouchers',
    'POST',
    voucherBody({ code: expectedCode }),
    adminSession,
  );
  await expectVoucherError(duplicate);
  assert.equal(await Voucher.countDocuments({ code: expectedCode }), 1);
  assert.equal(await VoucherCodeRegistry.countDocuments({ code: expectedCode }), 1);

  const invalidCode = await checkoutApiRequest(
    '/api/admin/vouchers',
    'POST',
    voucherBody({ code: 'TV BAD CODE' }),
    adminSession,
  );
  await expectVoucherError(invalidCode);
  const negativeDiscount = await checkoutApiRequest(
    '/api/admin/vouchers',
    'POST',
    voucherBody({ discountValue: '-1' }),
    adminSession,
  );
  await expectVoucherError(negativeDiscount);
  const badDates = await checkoutApiRequest(
    '/api/admin/vouchers',
    'POST',
    voucherBody({
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 60_000).toISOString(),
    }),
    adminSession,
  );
  await expectVoucherError(badDates);
  assert.equal(await Voucher.countDocuments(), 1);

  const reads = await Promise.all([
    checkoutApiRequest('/api/admin/vouchers', 'GET', undefined, customerASession),
    checkoutApiRequest('/api/admin/vouchers', 'GET', undefined, staffSession),
    checkoutApiRequest('/api/admin/vouchers'),
  ]);
  assert.deepEqual(
    reads.map((response) => response.status),
    [403, 403, 401],
  );
  const writes = await Promise.all([
    checkoutApiRequest('/api/admin/vouchers', 'POST', voucherBody(), customerASession),
    checkoutApiRequest('/api/admin/vouchers', 'POST', voucherBody(), staffSession),
    checkoutApiRequest('/api/admin/vouchers', 'POST', voucherBody()),
    checkoutApiRequest('/api/admin/vouchers', 'POST', voucherBody(), { ...adminSession, csrfToken: '' }),
    checkoutApiRequest(
      `/api/admin/vouchers/${created.id}`,
      'PATCH',
      { name: 'không được sửa' },
      { ...adminSession, csrfToken: '' },
    ),
  ]);
  assert.deepEqual(
    writes.map((response) => response.status),
    [403, 403, 401, 403, 403],
  );
  const csrfBody = (await writes[3]!.json()) as ErrorBody;
  assert.equal(csrfBody.error.code, 'CSRF_INVALID');
  assert.equal(await Voucher.countDocuments(), 1);
});

test('quote is non-consuming and COD order stores immutable snapshot with discounted payment amount', async () => {
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  const code = `TV-CAP-${suffix}`;
  const voucher = await createVoucherApi({
    code,
    discountType: 'PERCENTAGE',
    discountValue: '10',
    maxDiscountVnd: '3000000',
  });
  const cart = await cartFor(customerAId);
  const plain = await successfulQuote(customerASession, cart);
  assert.equal(plain.discountVnd, '0');
  assert.equal(plain.voucherCode, null);
  const discounted = await successfulQuote(customerASession, cart, `  ${code.toLowerCase()}  `);
  assert.equal(discounted.discountVnd, '3000000');
  assert.equal(discounted.voucherCode, code);
  assert.equal(discounted.voucherId, voucher.id);
  assert.equal(
    BigInt(discounted.totalVnd),
    BigInt(plain.subtotalVnd) + BigInt(plain.shippingFeeVnd) - BigInt(discounted.discountVnd),
  );
  assert.notEqual(discounted.quoteFingerprint, plain.quoteFingerprint);
  assert.equal(discounted.voucherAppliedLines.length, 2);
  assert.deepEqual(
    discounted.voucherAppliedLines.map((line) => line.eligibleSubtotalVnd),
    ['25000000', '25000000'],
  );
  assert.deepEqual(
    discounted.voucherAppliedLines.map((line) => line.discountAllocationVnd),
    ['2500000', '500000'],
  );
  assert.equal(await VoucherUsage.countDocuments({ voucherId: voucher.id }), 0);
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 0);

  const key = `TEST-VOUCHER-ORDER-${suffix}`;
  const placementInput = (await quoteFor(customerASession, cart, code)).input;
  const placed = await placeOrder(customerASession, placementInput, discounted.quoteFingerprint, key);
  assert.equal(placed.status, 201, await placed.clone().text());
  const placedBody = (await placed.json()) as {
    order: { id: string; version: number; discountVnd: string; voucherCode: string | null; totalVnd: string };
  };
  const orderId = placedBody.order.id;
  assert.equal(placedBody.order.discountVnd, '3000000');
  assert.equal(placedBody.order.voucherCode, code);
  assert.equal(placedBody.order.totalVnd, discounted.totalVnd);

  const storedOrder = await Order.findById(orderId).lean();
  assert.ok(storedOrder);
  assert.equal(storedOrder.voucherCode, code);
  assert.equal(String(storedOrder.voucherId), voucher.id);
  assert.equal(storedOrder.voucherType, 'PERCENTAGE');
  assert.equal(String(storedOrder.voucherValue), '10');
  assert.equal(storedOrder.voucherApplicability, 'ALL');
  assert.equal(String(storedOrder.discountVnd), '3000000');
  assert.equal(String(storedOrder.totalVnd), discounted.totalVnd);
  assert.equal(storedOrder.voucherAppliedLines.length, 2);
  for (const line of storedOrder.voucherAppliedLines) {
    assert.ok(mongoose.Types.ObjectId.isValid(line.orderItemId));
    assert.equal(String(line.productId?.toString()), String(line.productId));
    assert.equal(line.quantity.toString(), '2');
    assert.ok(BigInt(line.eligibleSubtotalVnd) > 0n);
  }
  assert.deepEqual(
    storedOrder.voucherAppliedLines.map((line) => line.discountAllocationVnd.toString()),
    ['2500000', '500000'],
  );
  assert.equal(
    storedOrder.items.some(
      (item) => String(item._id) === storedOrder.voucherAppliedLines[0]!.orderItemId.toString(),
    ),
    true,
  );

  const payment = await Payment.findOne({ orderId }).lean();
  assert.ok(payment);
  assert.equal(payment.method, 'COD');
  assert.equal(payment.status, 'UNPAID');
  assert.equal(String(payment.amountDueVnd), discounted.totalVnd);

  const usage = await VoucherUsage.find({ voucherId: voucher.id }).lean();
  assert.equal(usage.length, 1);
  assert.equal(String(usage[0]!.orderId), orderId);
  assert.equal(String(usage[0]!.customerId), customerAId);
  assert.equal(String(usage[0]!.discountVnd), '3000000');
  assert.equal(usage[0]!.appliedLines.length, 2);
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 1);

  // Idempotent replay must send the exact same fingerprinted request, even though the cart was cleared.
  const retry = await placeOrder(customerASession, placementInput, discounted.quoteFingerprint, key);
  assert.equal(retry.status, 200);
  const retryBody = (await retry.json()) as { order: { id: string } };
  assert.equal(retryBody.order.id, orderId);
  assert.equal(await VoucherUsage.countDocuments({ voucherId: voucher.id }), 1);
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 1);

  const cancel = await checkoutApiRequest(
    `/api/orders/${orderId}/cancel`,
    'POST',
    {
      expectedVersion: placedBody.order.version,
    },
    customerASession,
  );
  assert.equal(cancel.status, 200, await cancel.clone().text());
  assert.equal((await Order.findById(orderId).lean())?.status, 'CANCELLED');
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 1);
  assert.equal(await VoucherUsage.countDocuments({ voucherId: voucher.id }), 1);

  await checkoutApiRequest(
    `/api/admin/vouchers/${voucher.id}`,
    'PATCH',
    {
      name: 'TEST_ONLY sau khi sửa',
      discountValue: '5',
    },
    adminSession,
  ).then(async (response) => assert.equal(response.status, 200, await response.clone().text()));
  const afterEditOrder = await Order.findById(orderId).lean();
  assert.equal(afterEditOrder?.voucherCode, code);
  assert.equal(String(afterEditOrder?.discountVnd), '3000000');
  assert.equal(String(afterEditOrder?.totalVnd), discounted.totalVnd);
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 1);

  const futureCart = await addCheckoutCartLine(customerBId, variantIds[0]!);
  const futureQuote = await successfulQuote(customerBSession, futureCart, code);
  assert.equal(futureQuote.discountVnd, '1250000');
  assert.equal(await VoucherUsage.countDocuments({ voucherId: voucher.id }), 1);

  const forbiddenQuotes = await Promise.all([
    checkoutApiRequest('/api/checkout/quote', 'POST', placementInput, adminSession),
    checkoutApiRequest('/api/checkout/quote', 'POST', placementInput, staffSession),
    checkoutApiRequest('/api/checkout/quote', 'POST', placementInput),
    checkoutApiRequest('/api/checkout/quote', 'POST', placementInput, { ...customerBSession, csrfToken: '' }),
  ]);
  assert.deepEqual(
    forbiddenQuotes.map((response) => response.status),
    [403, 403, 401, 403],
  );
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 1);
});

test('quote rejects expired, not-started, inactive, minimum-order and non-eligible voucher states', async () => {
  const expired = await createVoucherApi({
    startsAt: new Date(Date.now() - 86_400_000).toISOString(),
    endsAt: new Date(Date.now() - 3_600_000).toISOString(),
  });
  const notStarted = await createVoucherApi({ startsAt: new Date(Date.now() + 3_600_000).toISOString() });
  const inactive = await createVoucherApi({ status: 'INACTIVE' });
  const tooExpensive = await createVoucherApi({ minOrderVnd: '999999999' });
  const otherCustomer = await createCheckoutUser('CUSTOMER');
  const specific = await createVoucherApi({
    customerEligibility: 'SPECIFIC_CUSTOMERS',
    customerIds: [String(otherCustomer._id)],
  });
  const emptyCartCustomer = await createCheckoutUser('CUSTOMER');
  const emptyCartSession = await loginCheckoutUser(emptyCartCustomer.email);
  const cart = await cartFor(String(emptyCartCustomer._id), [variantIds[0]!]);

  for (const [voucher, session] of [
    [expired, emptyCartSession],
    [notStarted, emptyCartSession],
    [inactive, emptyCartSession],
    [tooExpensive, emptyCartSession],
    [specific, customerASession],
  ] as const) {
    const usedCart = session === emptyCartSession ? cart : await cartFor(customerAId, [variantIds[0]!]);
    const { response } = await quoteFor(session, usedCart, voucher.code);
    await expectVoucherError(response);
    assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 0);
  }
  assert.equal(
    await VoucherUsage.countDocuments({
      voucherId: { $in: [expired.id, notStarted.id, inactive.id, tooExpensive.id, specific.id] },
    }),
    0,
  );
});

test('usage limit, per-customer limit and NEW_CUSTOMER eligibility are enforced in the database', async () => {
  const limited = await createVoucherApi({ usageLimit: 1 });
  const cartB = await cartFor(customerBId, [variantIds[0]!]);
  const quoteB = await successfulQuote(customerBSession, cartB, limited.code);
  const first = await placeOrder(
    customerBSession,
    (await quoteFor(customerBSession, cartB, limited.code)).input,
    quoteB.quoteFingerprint,
    'TEST-VOUCHER-LIMIT-B',
  );
  assert.equal(first.status, 201, await first.clone().text());
  assert.equal((await Voucher.findById(limited.id).lean())?.usedCount, 1);
  const cartA = await cartFor(customerAId, [variantIds[0]!]);
  const rejected = await quoteFor(customerASession, cartA, limited.code);
  await expectVoucherError(rejected.response);
  assert.equal(await VoucherUsage.countDocuments({ voucherId: limited.id }), 1);

  const perCustomer = await createVoucherApi({ perCustomerLimit: 1 });
  const aCart1 = await cartFor(customerAId, [variantIds[0]!]);
  const perQuote = await successfulQuote(customerASession, aCart1, perCustomer.code);
  const perOrder = await placeOrder(
    customerASession,
    (await quoteFor(customerASession, aCart1, perCustomer.code)).input,
    perQuote.quoteFingerprint,
    'TEST-VOUCHER-PERCUSTOMER-A',
  );
  assert.equal(perOrder.status, 201, await perOrder.clone().text());
  const perCustomerUsage = await VoucherCustomerUsage.find({
    voucherId: perCustomer.id,
    customerId: customerAId,
  }).lean();
  assert.equal(perCustomerUsage.length, 1);
  assert.equal(perCustomerUsage[0]!.count, 1);
  const aCart2 = await cartFor(customerAId, [variantIds[0]!]);
  const secondPerQuote = await quoteFor(customerASession, aCart2, perCustomer.code);
  await expectVoucherError(secondPerQuote.response);
  assert.equal(
    (await VoucherCustomerUsage.find({ voucherId: perCustomer.id, customerId: customerAId }).lean())[0]!
      .count,
    1,
  );
  assert.equal((await Voucher.findById(perCustomer.id).lean())?.usedCount, 1);

  const newCustomerOnly = await createVoucherApi({ customerEligibility: 'NEW_CUSTOMER' });
  const priorCart = await cartFor(customerAId, [variantIds[0]!]);
  const priorRejected = await quoteFor(customerASession, priorCart, newCustomerOnly.code);
  await expectVoucherError(priorRejected.response);
  assert.equal(await CustomerFirstOrderVoucherBenefit.countDocuments({ voucherId: newCustomerOnly.id }), 0);

  const freshCart = await cartFor(newCustomerId, [variantIds[0]!]);
  const freshQuote = await successfulQuote(newCustomerSession, freshCart, newCustomerOnly.code);
  const freshOrder = await placeOrder(
    newCustomerSession,
    (await quoteFor(newCustomerSession, freshCart, newCustomerOnly.code)).input,
    freshQuote.quoteFingerprint,
    'TEST-VOUCHER-NEWCUSTOMER-01',
  );
  assert.equal(freshOrder.status, 201, await freshOrder.clone().text());
  const freshOrderId = ((await freshOrder.json()) as { order: { id: string } }).order.id;
  const benefits = await CustomerFirstOrderVoucherBenefit.find({ customerId: newCustomerId }).lean();
  assert.equal(benefits.length, 1);
  assert.equal(String(benefits[0]!._id), newCustomerId);
  assert.equal(String(benefits[0]!.voucherId), newCustomerOnly.id);
  assert.equal(String(benefits[0]!.orderId), freshOrderId);
  assert.equal(await VoucherUsage.countDocuments({ voucherId: newCustomerOnly.id }), 1);
});

test('failed COD transaction rolls back voucher usage, benefit, stock and cart together', async () => {
  const voucher = await createVoucherApi({ customerEligibility: 'NEW_CUSTOMER' });
  const cart = await cartFor(rollbackCustomerId);
  const quote = await successfulQuote(rollbackCustomerSession, cart, voucher.code);
  const before = {
    orders: await Order.countDocuments({ customerId: rollbackCustomerId }),
    payments: await Payment.countDocuments({ customerId: rollbackCustomerId }),
    usage: await VoucherUsage.countDocuments({ voucherId: voucher.id }),
    benefits: await CustomerFirstOrderVoucherBenefit.countDocuments({ customerId: rollbackCustomerId }),
    customerUsage: await VoucherCustomerUsage.countDocuments({ voucherId: voucher.id }),
    cart: await Cart.findById(cart.cartId).lean(),
    balances: await InventoryBalance.find({ variantId: { $in: variantIds } })
      .sort({ variantId: 1 })
      .lean(),
  };
  let reachedLaterLine = false;
  const restore = setInternalOrderServiceTestHooks({
    beforeReserveLine: ({ index }) => {
      if (index === 1) {
        reachedLaterLine = true;
        throw new Error('TEST_ONLY voucher rollback');
      }
    },
  });
  let response: Response;
  try {
    response = await placeOrder(
      rollbackCustomerSession,
      (await quoteFor(rollbackCustomerSession, cart, voucher.code)).input,
      quote.quoteFingerprint,
      'TEST-VOUCHER-ROLLBACK-01',
    );
  } finally {
    restore();
  }
  assert.equal(reachedLaterLine, true);
  assert.notEqual(response!.status, 201);
  assert.equal(await Order.countDocuments({ customerId: rollbackCustomerId }), before.orders);
  assert.equal(await Payment.countDocuments({ customerId: rollbackCustomerId }), before.payments);
  assert.equal(await VoucherUsage.countDocuments({ voucherId: voucher.id }), before.usage);
  assert.equal(
    await CustomerFirstOrderVoucherBenefit.countDocuments({ customerId: rollbackCustomerId }),
    before.benefits,
  );
  assert.equal(await VoucherCustomerUsage.countDocuments({ voucherId: voucher.id }), before.customerUsage);
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 0);
  assert.deepEqual(await Cart.findById(cart.cartId).lean(), before.cart);
  assert.deepEqual(
    await InventoryBalance.find({ variantId: { $in: variantIds } })
      .sort({ variantId: 1 })
      .lean(),
    before.balances,
  );
});

test('code change keeps registry history and never rewrites consumed order snapshots', async () => {
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  const oldCode = `TV-OLD-${suffix}`;
  const newCode = `TV-NEW-${suffix}`;
  const newestCode = `TV-NEWER-${suffix}`;
  const voucher = await createVoucherApi({ code: oldCode });
  const cart = await cartFor(customerBId, [variantIds[0]!]);
  const quote = await successfulQuote(customerBSession, cart, oldCode);
  const placed = await placeOrder(
    customerBSession,
    (await quoteFor(customerBSession, cart, oldCode)).input,
    quote.quoteFingerprint,
    `TEST-VOUCHER-CODE-${suffix}`,
  );
  assert.equal(placed.status, 201, await placed.clone().text());
  const orderId = ((await placed.json()) as { order: { id: string } }).order.id;

  const change = await checkoutApiRequest(
    `/api/admin/vouchers/${voucher.id}`,
    'PATCH',
    { code: newCode },
    adminSession,
  );
  assert.equal(change.status, 200, await change.clone().text());
  const changed = await Voucher.findById(voucher.id).lean();
  assert.equal(changed?.code, newCode);
  assert.deepEqual(changed?.previousCodes, [oldCode]);
  assert.equal(changed?.usedCount, 1);
  assert.equal(changed?.version, 2);
  assert.equal(
    await VoucherCodeRegistry.countDocuments({ code: oldCode, voucherId: voucher.id, status: 'HISTORICAL' }),
    1,
  );
  assert.equal(
    await VoucherCodeRegistry.countDocuments({ code: newCode, voucherId: voucher.id, status: 'CURRENT' }),
    1,
  );

  const usageAfterChange = await VoucherUsage.find({ voucherId: voucher.id }).lean();
  assert.equal(usageAfterChange.length, 1);
  assert.equal(String(usageAfterChange[0]!.orderId), orderId);
  const orderAfterChange = await Order.findById(orderId).lean();
  assert.equal(orderAfterChange?.voucherCode, oldCode);
  assert.equal(String(orderAfterChange?.discountVnd), '500000');
  assert.equal(await VoucherUsage.countDocuments({ voucherId: voucher.id }), 1);

  const oldQuote = await quoteFor(customerASession, await cartFor(customerAId, [variantIds[0]!]), oldCode);
  await expectVoucherError(oldQuote.response);
  const newQuote = await successfulQuote(
    customerASession,
    await cartFor(customerAId, [variantIds[0]!]),
    newCode,
  );
  assert.equal(newQuote.voucherId, voucher.id);
  assert.equal(await VoucherUsage.countDocuments({ voucherId: voucher.id }), 1);

  const oldReuse = await checkoutApiRequest(
    '/api/admin/vouchers',
    'POST',
    voucherBody({ code: oldCode }),
    adminSession,
  );
  await expectVoucherError(oldReuse);
  assert.equal(await Voucher.countDocuments({ code: oldCode }), 0);
  assert.equal(await Voucher.countDocuments({ code: newCode }), 1);
  assert.equal(await VoucherCodeRegistry.countDocuments({ code: oldCode }), 1);

  const secondChange = await checkoutApiRequest(
    `/api/admin/vouchers/${voucher.id}`,
    'PATCH',
    { code: newestCode },
    adminSession,
  );
  assert.equal(secondChange.status, 200, await secondChange.clone().text());
  const twiceChanged = await Voucher.findById(voucher.id).lean();
  assert.deepEqual(twiceChanged?.previousCodes, [oldCode, newCode]);
  assert.equal(await VoucherCodeRegistry.countDocuments({ code: newCode, status: 'HISTORICAL' }), 1);
  assert.equal(await VoucherCodeRegistry.countDocuments({ code: newestCode, status: 'CURRENT' }), 1);
  assert.equal((await Order.findById(orderId).lean())?.voucherCode, oldCode);
});

test('REGRESSION: COD checkout without voucher keeps normal total, payment and idempotent retry', async () => {
  const customer = await freshCustomer();
  const beforeUsageCount = await VoucherUsage.countDocuments();
  const cart = await addCheckoutCartLine(customer.id, variantIds[0]!);
  const quote = await successfulQuote(customer.session, cart);
  assert.equal(quote.discountVnd, '0');
  assert.equal(quote.voucherCode, null);
  assert.equal(quote.voucherId, null);
  const input = (await quoteFor(customer.session, cart)).input;
  const key = `TEST-VOUCHER-REGRESSION-${randomBytes(4).toString('hex').toUpperCase()}`;
  const placed = await placeOrder(customer.session, input, quote.quoteFingerprint, key);
  assert.equal(placed.status, 201, await placed.clone().text());
  const orderId = ((await placed.json()) as { order: { id: string } }).order.id;

  const order = await Order.findById(orderId).lean();
  assert.ok(order);
  assert.equal(order.voucherCode, null);
  assert.equal(order.voucherId, null);
  assert.equal(String(order.discountVnd), '0');
  assert.equal(String(order.totalVnd), quote.totalVnd);
  const payment = await Payment.findOne({ orderId }).lean();
  assert.ok(payment);
  assert.equal(payment.method, 'COD');
  assert.equal(String(payment.amountDueVnd), quote.totalVnd);
  assert.equal(await VoucherUsage.countDocuments(), beforeUsageCount);

  const retry = await placeOrder(customer.session, input, quote.quoteFingerprint, key);
  assert.equal(retry.status, 200, await retry.clone().text());
  assert.equal(((await retry.json()) as { order: { id: string } }).order.id, orderId);
  assert.equal(await Order.countDocuments({ customerId: customer.id }), 1);
  assert.equal(await VoucherUsage.countDocuments(), beforeUsageCount);
});

test('voucher code attempts are rate limited per customer without blocking plain quotes', async () => {
  const customer = await freshCustomer();
  const voucher = await createVoucherApi({ code: `TV-RATE-${randomBytes(4).toString('hex').toUpperCase()}` });
  const cart = await cartFor(customer.id);

  for (let attempt = 0; attempt < VOUCHER_ATTEMPT_LIMIT; attempt += 1) {
    const { response } = await quoteFor(customer.session, cart, voucher.code);
    assert.equal(response.status, 200, `attempt ${attempt + 1}: ${await response.clone().text()}`);
  }

  const limited = await quoteFor(customer.session, cart, voucher.code);
  assert.equal(limited.response.status, 429, await limited.response.clone().text());
  const limitedBody = (await limited.response.json()) as ErrorBody;
  assert.equal(limitedBody.error.code, 'VOUCHER_RATE_LIMITED');

  // The limiter applies only to code attempts; ordinary checkout still works.
  const plain = await quoteFor(customer.session, cart);
  assert.equal(plain.response.status, 200, await plain.response.clone().text());
});
