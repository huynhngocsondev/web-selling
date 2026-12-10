import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import CustomerFirstOrderVoucherBenefit from '../../src/models/CustomerFirstOrderVoucherBenefit.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import Order from '../../src/models/Order.js';
import Payment from '../../src/models/Payment.js';
import Voucher from '../../src/models/Voucher.js';
import VoucherCustomerUsage from '../../src/models/VoucherCustomerUsage.js';
import VoucherUsage from '../../src/models/VoucherUsage.js';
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
import { consumeVoucherUsage } from '../../src/vouchers/voucher-service.js';

interface CartHandle {
  cartId: string;
  version: number;
}

interface QuoteBody {
  quoteFingerprint: string;
  discountVnd: string;
  voucherCode: string | null;
  voucherId: string | null;
}

interface PlacementResult {
  status: number;
  body: { order?: { id: string; voucherCode?: string | null }; error?: { code: string } };
}

after(stopCheckoutApiTest);

let adminSession: CheckoutTestSession;
let localityId = '';
let groupId = '';
const variantIds: string[] = [];

before(async () => {
  await startCheckoutApiTest();
  assert.match(mongoose.connection.name, /^webselling_auth_checkout_[a-z0-9_-]+_test$/);
  await Promise.all([
    Voucher.init(),
    VoucherUsage.init(),
    VoucherCustomerUsage.init(),
    CustomerFirstOrderVoucherBenefit.init(),
  ]);
  const admin = await createCheckoutUser('ADMIN');
  adminSession = await loginCheckoutUser(admin.email);
  const shipping = await seedTestOnlyShippingFixture({ actorId: String(admin._id) });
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
    await InventoryBalance.updateOne(
      { variantId: new Types.ObjectId(variant.variantId) },
      { $set: { onHand: 1000n, reserved: 0n, openingStatus: 'OPENING_RECORDED' } },
    ).exec();
    variantIds.push(variant.variantId);
  }
});

async function freshCustomer(): Promise<{ id: string; session: CheckoutTestSession }> {
  const user = await createCheckoutUser('CUSTOMER');
  return { id: String(user._id), session: await loginCheckoutUser(user.email) };
}

async function createVoucherApi(overrides: Record<string, unknown>): Promise<{ id: string; code: string }> {
  const code = `TV-RACE-${randomBytes(5).toString('hex').toUpperCase()}`;
  const response = await checkoutApiRequest(
    '/api/admin/vouchers',
    'POST',
    {
      code,
      name: `TEST_ONLY race voucher ${code}`,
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
    },
    adminSession,
  );
  assert.equal(response.status, 201, await response.clone().text());
  return ((await response.json()) as { voucher: { id: string; code: string } }).voucher;
}

async function quoteFor(
  session: CheckoutTestSession,
  cart: CartHandle,
  code: string,
): Promise<{
  input: Record<string, unknown>;
  quote: QuoteBody;
}> {
  const input = {
    expectedCartId: cart.cartId,
    expectedCartVersion: cart.version,
    recipientName: 'TEST_ONLY voucher race',
    phone: '0000000000',
    streetAddress: 'TEST_ONLY voucher race address',
    localityId,
    wardCode: '00004',
    voucherCode: code,
  };
  const response = await checkoutApiRequest('/api/checkout/quote', 'POST', input, session);
  assert.equal(response.status, 200, await response.clone().text());
  return { input, quote: (await response.json()) as QuoteBody };
}

async function place(
  session: CheckoutTestSession,
  input: Record<string, unknown>,
  quote: QuoteBody,
  key: string,
): Promise<Response> {
  return checkoutApiRequest(
    '/api/orders',
    'POST',
    {
      ...input,
      quoteFingerprint: quote.quoteFingerprint,
      method: 'COD',
      idempotencyKey: key,
    },
    session,
  );
}

/**
 * Holds both order transactions at the service boundary before letting them run,
 * so the usage-limit and benefit races are exercised deterministically.
 * A short timer is a safety valve if a request is rejected before reaching the hook.
 */
async function placeConcurrently(requests: Array<() => Promise<Response>>): Promise<PlacementResult[]> {
  const connection = mongoose.connection;
  const originalTransaction = connection.transaction;
  let arrivals = 0;
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const safetyTimer = setTimeout(release, 3_000);
  connection.transaction = (async (...args: Parameters<typeof originalTransaction>) => {
    arrivals += 1;
    if (arrivals >= requests.length) release();
    await barrier;
    return originalTransaction.apply(connection, args);
  }) as typeof originalTransaction;
  try {
    const responses = await Promise.all(requests.map((request) => request()));
    return await Promise.all(
      responses.map(async (response) => ({
        status: response.status,
        body: (await response.json()) as PlacementResult['body'],
      })),
    );
  } finally {
    clearTimeout(safetyTimer);
    connection.transaction = originalTransaction;
  }
}

function assertOneWinner(results: PlacementResult[]): string {
  const winners = results.filter((result) => result.status === 201);
  assert.equal(winners.length, 1, JSON.stringify(results));
  assert.equal(results.length - winners.length, 1);
  assert.ok(winners[0]?.body.order?.id);
  return winners[0].body.order.id;
}

/**
 * A customer has only one ACTIVE cart, so same-customer races are exercised at the
 * voucher consumption service instead of the cart CAS boundary.
 */
async function consumeVoucherUsageConcurrently(input: {
  voucherId: string;
  customerId: string;
  orderIds: string[];
  isNewCustomer: boolean;
}): Promise<PromiseSettledResult<void>[]> {
  const connection = mongoose.connection;
  const originalTransaction = connection.transaction;
  let arrivals = 0;
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const safetyTimer = setTimeout(release, 3_000);
  connection.transaction = (async (...args: Parameters<typeof originalTransaction>) => {
    arrivals += 1;
    if (arrivals >= input.orderIds.length) release();
    await barrier;
    return originalTransaction.apply(connection, args);
  }) as typeof originalTransaction;
  try {
    return await Promise.allSettled(
      input.orderIds.map((orderId) =>
        connection.transaction(async (session) => {
          await consumeVoucherUsage({
            voucherId: input.voucherId,
            orderId,
            customerId: input.customerId,
            discountVnd: 500000n,
            appliedLines: [
              {
                orderItemId: String(new Types.ObjectId()),
                productId: null,
                quantity: '1',
                eligibleSubtotalVnd: '1000000',
                discountAllocationVnd: '500000',
              },
            ],
            isNewCustomer: input.isNewCustomer,
            session,
          });
        }),
      ),
    );
  } finally {
    clearTimeout(safetyTimer);
    connection.transaction = originalTransaction;
  }
}

function assertOneConsumptionSucceeded(results: PromiseSettledResult<void>[]): void {
  const succeeded = results.filter((result) => result.status === 'fulfilled');
  assert.equal(
    succeeded.length,
    1,
    results
      .map((result) => (result.status === 'fulfilled' ? 'fulfilled' : `rejected: ${String(result.reason)}`))
      .join(' | '),
  );
  assert.equal(results.length - succeeded.length, 1);
}

test('usageLimit=1 with two concurrent customers produces exactly one consumed usage', async () => {
  const voucher = await createVoucherApi({ usageLimit: 1 });
  const [customerA, customerB] = await Promise.all([freshCustomer(), freshCustomer()]);
  const cartA = await addCheckoutCartLine(customerA.id, variantIds[0]!);
  const cartB = await addCheckoutCartLine(customerB.id, variantIds[1]!);
  const [quoteA, quoteB] = await Promise.all([
    quoteFor(customerA.session, cartA, voucher.code),
    quoteFor(customerB.session, cartB, voucher.code),
  ]);
  assert.equal(quoteA.quote.discountVnd, '500000');
  assert.equal(quoteB.quote.discountVnd, '500000');
  assert.equal(await VoucherUsage.countDocuments({ voucherId: voucher.id }), 0);

  const results = await placeConcurrently([
    () => place(customerA.session, quoteA.input, quoteA.quote, 'TEST-RACE-LIMIT-A'),
    () => place(customerB.session, quoteB.input, quoteB.quote, 'TEST-RACE-LIMIT-B'),
  ]);
  const winnerId = assertOneWinner(results);
  const usage = await VoucherUsage.find({ voucherId: voucher.id }).lean();
  assert.equal(usage.length, 1);
  assert.equal(String(usage[0]!.orderId), winnerId);
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 1);
  const orders = await Order.find({ voucherCode: voucher.code }).lean();
  assert.equal(orders.length, 1);
  assert.equal(String(orders[0]!._id), winnerId);
  assert.equal(await Payment.countDocuments({ orderId: winnerId }), 1);
});

test('two concurrent NEW_CUSTOMER voucher consumptions grant at most one benefit', async () => {
  const customer = await freshCustomer();
  const voucher = await createVoucherApi({ customerEligibility: 'NEW_CUSTOMER' });
  const orderIds = [String(new Types.ObjectId()), String(new Types.ObjectId())];
  assert.equal(await CustomerFirstOrderVoucherBenefit.countDocuments({ customerId: customer.id }), 0);

  const results = await consumeVoucherUsageConcurrently({
    voucherId: voucher.id,
    customerId: customer.id,
    orderIds,
    isNewCustomer: true,
  });
  assertOneConsumptionSucceeded(results);
  const benefits = await CustomerFirstOrderVoucherBenefit.find({ customerId: customer.id }).lean();
  assert.equal(benefits.length, 1);
  assert.equal(String(benefits[0]!._id), customer.id);
  assert.equal(String(benefits[0]!.voucherId), voucher.id);
  assert.ok(orderIds.includes(String(benefits[0]!.orderId)));
  const usage = await VoucherUsage.find({ voucherId: voucher.id }).lean();
  assert.equal(usage.length, 1);
  assert.ok(orderIds.includes(String(usage[0]!.orderId)));
  assert.equal(String(usage[0]!.orderId), String(benefits[0]!.orderId));
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 1);
});

test('perCustomerLimit=1 with concurrent same-customer consumption records one usage', async () => {
  const customer = await freshCustomer();
  const voucher = await createVoucherApi({ perCustomerLimit: 1 });
  const orderIds = [String(new Types.ObjectId()), String(new Types.ObjectId())];

  const results = await consumeVoucherUsageConcurrently({
    voucherId: voucher.id,
    customerId: customer.id,
    orderIds,
    isNewCustomer: false,
  });
  assertOneConsumptionSucceeded(results);
  const customerUsages = await VoucherCustomerUsage.find({
    voucherId: voucher.id,
    customerId: customer.id,
  }).lean();
  assert.equal(customerUsages.length, 1);
  assert.equal(customerUsages[0]!.count, 1);
  const usage = await VoucherUsage.find({ voucherId: voucher.id }).lean();
  assert.equal(usage.length, 1);
  assert.ok(orderIds.includes(String(usage[0]!.orderId)));
  assert.equal((await Voucher.findById(voucher.id).lean())?.usedCount, 1);
});
