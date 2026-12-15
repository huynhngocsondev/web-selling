import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import Cart from '../models/Cart.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import ProductReview from '../models/ProductReview.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { getCustomerCart, putCustomerCartItem } from '../cart/cart-service.js';
import { initializeCartReadiness } from '../cart/readiness.js';
import { createCheckoutQuote } from '../checkout/quote-service.js';
import { createInternalOrder } from '../orders/order-service.js';
import { assertOrderTransactionReady, initializeOrderReadiness } from '../orders/readiness.js';
import { listCommuneWards } from '../shipping/commune-ward-catalog.js';
import { buildLocalOrderReviewPlan, localOrderReviewPlanHash } from './local-order-review-plan.js';

dotenv.config({ path: join(resolve(fileURLToPath(new URL('../../..', import.meta.url))), 'server', '.env') });
const uri = process.env.MONGODB_URI;
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run or --apply supported.');
}
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Development local only.');
const target = new URL(uri);
if (
  target.protocol !== 'mongodb:' ||
  !['localhost', '127.0.0.1'].includes(target.hostname) ||
  target.port !== '27017' ||
  target.pathname !== '/furniture_dev' ||
  target.searchParams.get('replicaSet') !== 'rs0' ||
  target.username ||
  target.password ||
  target.searchParams.has('authSource')
)
  throw new Error('Only unauthenticated loopback rs0/furniture_dev.');

async function verifyBackup() {
  const file = process.env.LOCAL_ORDER_BACKUP_FILE;
  const expected = process.env.LOCAL_ORDER_BACKUP_SHA256;
  if (!file || !expected || !/^[a-f0-9]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('Full DB backup file and SHA-256 required.');
  }
  const canonical = await realpath(file);
  const folder = await realpath(join(process.env.LOCALAPPDATA, 'Webselling', 'Backups'));
  if (
    !canonical.toLowerCase().startsWith(`${folder.toLowerCase()}${sep}`) ||
    !basename(canonical).endsWith('.archive.gz') ||
    (await stat(canonical)).size < 1024
  )
    throw new Error('Backup must be outside Git.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(canonical)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw new Error('Backup checksum mismatch.');
}

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Wrong database.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) throw new Error('Local PRIMARY required.');
  const [
    products,
    variants,
    balances,
    customers,
    users,
    orders,
    payments,
    reviews,
    reservations,
    carts,
    groups,
    rates,
  ] = await Promise.all([
    Product.find().select('_id productCode').lean().exec(),
    Variant.find().select('_id productId sku priceVnd shippingGroupId').lean().exec(),
    InventoryBalance.find().select('variantId openingStatus onHand reserved').lean().exec(),
    User.find({ role: 'CUSTOMER', isActive: true }).select('_id displayName').lean().exec(),
    User.countDocuments(),
    Order.countDocuments(),
    Payment.countDocuments(),
    ProductReview.countDocuments(),
    InventoryReservation.countDocuments(),
    Cart.countDocuments({ ownerType: 'CUSTOMER' }),
    ShippingGroup.countDocuments(),
    ShippingRate.countDocuments(),
  ]);
  if (
    products.length !== 100 ||
    variants.length !== 234 ||
    balances.length !== 234 ||
    customers.length !== 5 ||
    users !== 8 ||
    groups !== 3 ||
    rates !== 34 ||
    orders ||
    payments ||
    reviews ||
    reservations ||
    carts ||
    variants.some((variant) => !variant.shippingGroupId)
  )
    throw new Error('Local catalog/account/cart/payment baseline changed.');
  const byProduct = new Map(
    products.map((product) => [
      String(product._id),
      {
        id: String(product._id),
        code: product.productCode,
        variants: [] as Array<{ id: string; sku: string; priceVnd: string }>,
      },
    ]),
  );
  for (const variant of variants) {
    const product = byProduct.get(String(variant.productId));
    if (!product) throw new Error(`Orphan SKU ${variant.sku}.`);
    product.variants.push({
      id: String(variant._id),
      sku: variant.sku,
      priceVnd: variant.priceVnd.toString(),
    });
  }
  const plan = buildLocalOrderReviewPlan(
    [...byProduct.values()],
    customers.map((user) => String(user._id)),
  );
  const planSha256 = localOrderReviewPlanHash(plan);
  const plannedByVariant = new Map<string, number>();
  for (const order of plan)
    for (const line of order.lines) {
      plannedByVariant.set(line.variantId, (plannedByVariant.get(line.variantId) ?? 0) + 1);
    }
  if (
    balances.some(
      (balance) =>
        balance.openingStatus !== 'OPENING_RECORDED' ||
        BigInt(balance.onHand.toString()) - BigInt(balance.reserved.toString()) <
          BigInt(plannedByVariant.get(String(balance.variantId)) ?? 0),
    )
  )
    throw new Error('Insufficient opening balance for planned checkout.');
  const locality = await AdministrativeLocality.findOne({ sourceLocalityCode: '01' }).lean().exec();
  const ward = listCommuneWards('01')?.[0];
  if (!locality || !ward) throw new Error('Missing Hanoi/ward configuration.');
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      target: 'furniture_dev only',
      customers: 5,
      orders: plan.length,
      lines: 600,
      orderMethod: 'COD',
      planSha256,
      note: 'Orders remain CONFIRMED/UNPAID; no claimed collection/delivery.',
    }),
  );
  if (!apply) return;
  if (process.env.APPLY_LOCAL_COD_100 !== 'YES' || process.env.LOCAL_ORDER_PLAN_SHA256 !== planSha256) {
    throw new Error('Explicit apply flag and matching plan SHA-256 required.');
  }
  await verifyBackup();
  const cartReady = await initializeCartReadiness();
  const orderReady = await initializeOrderReadiness();
  if (!cartReady.indexesReady) throw new Error('Cart indexes unavailable.');
  assertOrderTransactionReady(orderReady);

  const nameById = new Map(customers.map((customer) => [String(customer._id), customer.displayName]));
  // A commit may succeed before a later order fails. Stop on the first mismatch; never blindly replay.
  for (const [index, entry] of plan.entries()) {
    const existing = await Order.countDocuments();
    if (existing !== index) throw new Error(`Order count changed at ${index}; inspect before continuing.`);
    let cart = (await getCustomerCart(entry.customerId)).dto;
    if (cart.owner !== 'CUSTOMER' || cart.items.length) throw new Error('Unexpected existing customer cart.');
    for (const line of entry.lines) {
      const result = await putCustomerCartItem(entry.customerId, {
        expectedOwner: 'CUSTOMER',
        expectedCartId: cart.cartId,
        expectedVersion: cart.version,
        variantId: line.variantId,
        quantity: '1',
      });
      cart = result.dto;
    }
    const request = {
      expectedCartId: cart.cartId,
      expectedCartVersion: cart.version,
      recipientName: nameById.get(entry.customerId)!,
      phone: '0000000000',
      streetAddress: `Số ${entry.orderOrdinal}, Đường Mộc, Hà Nội`,
      localityId: String(locality._id),
      wardCode: ward.code,
    };
    const quote = await createCheckoutQuote(entry.customerId, request);
    const intendedSubtotal = entry.lines.reduce((sum, line) => sum + BigInt(line.priceVnd), 0n);
    if (BigInt(quote.subtotalVnd) !== intendedSubtotal || quote.lines.length !== 6) {
      throw new Error(`Quote differs from catalog snapshot for order ${index}; inspect cart.`);
    }
    const created = await createInternalOrder(
      entry.customerId,
      request,
      quote.quoteFingerprint,
      `local-order-presentation-20261212-${String(index + 1).padStart(3, '0')}`,
      { paymentMethod: 'COD' },
    );
    if (created.idempotent) throw new Error('Unexpected order replay.');
    const [order, payment, held] = await Promise.all([
      Order.findById(created.id).lean().exec(),
      Payment.findOne({ orderId: created.id }).lean().exec(),
      InventoryReservation.countDocuments({ orderId: created.id, status: 'ALLOCATED' }),
    ]);
    if (
      !order ||
      order.status !== 'CONFIRMED' ||
      order.items.length !== 6 ||
      !payment ||
      payment.method !== 'COD' ||
      payment.status !== 'UNPAID' ||
      payment.verifiedReceivedAmountVnd.toString() !== '0' ||
      held !== 6
    )
      throw new Error(`Post-commit readback failed at order ${index + 1}; do not retry blindly.`);
    console.log(JSON.stringify({ committed: index + 1, code: order.orderCode, items: order.items.length }));
  }
  console.log(
    JSON.stringify({ complete: true, orders: 100, unpaidPayments: 100, allocatedReservations: 600 }),
  );
}
main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
