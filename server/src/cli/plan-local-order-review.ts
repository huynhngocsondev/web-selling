import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Product from '../models/Product.js';
import ProductReview from '../models/ProductReview.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { buildLocalOrderReviewPlan, localOrderReviewPlanHash } from './local-order-review-plan.js';

dotenv.config({ path: join(resolve(fileURLToPath(new URL('../../..', import.meta.url))), 'server', '.env') });
if (process.argv.length !== 3 || process.argv[2] !== '--dry-run') {
  throw new Error('Only --dry-run is supported; this tool never writes data.');
}
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Development loopback only.');
const target = new URL(uri);
if (
  target.protocol !== 'mongodb:' ||
  !['localhost', '127.0.0.1'].includes(target.hostname) ||
  target.port !== '27017' ||
  target.pathname !== '/furniture_dev' ||
  target.searchParams.get('replicaSet') !== 'rs0' ||
  target.username ||
  target.password
)
  throw new Error('Only local rs0/furniture_dev allowed.');

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const [products, variants, balances, users, orders, payments, reviews] = await Promise.all([
    Product.find().select('_id productCode').lean().exec(),
    Variant.find().select('_id productId sku priceVnd').lean().exec(),
    InventoryBalance.find().select('variantId onHand reserved openingStatus').lean().exec(),
    User.find().select('_id role isActive').lean().exec(),
    Order.countDocuments(),
    Payment.countDocuments(),
    ProductReview.countDocuments(),
  ]);
  if (
    products.length !== 100 ||
    variants.length !== 234 ||
    balances.length !== 234 ||
    users.length !== 8 ||
    users.filter((user) => user.role === 'CUSTOMER' && user.isActive).length !== 5 ||
    orders ||
    payments ||
    reviews
  )
    throw new Error('Expected exact unseeded local catalog and five active customers.');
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
    if (!product) throw new Error(`Orphan variant ${variant.sku}.`);
    product.variants.push({
      id: String(variant._id),
      sku: variant.sku,
      priceVnd: variant.priceVnd.toString(),
    });
  }
  const plan = buildLocalOrderReviewPlan(
    [...byProduct.values()],
    users.filter((user) => user.role === 'CUSTOMER' && user.isActive).map((user) => String(user._id)),
  );
  const planned = new Map<string, number>();
  for (const order of plan)
    for (const line of order.lines) {
      planned.set(line.variantId, (planned.get(line.variantId) ?? 0) + 1);
    }
  for (const balance of balances) {
    const requested = planned.get(String(balance.variantId)) ?? 0;
    if (
      balance.openingStatus !== 'OPENING_RECORDED' ||
      BigInt(balance.onHand.toString()) - BigInt(balance.reserved.toString()) < BigInt(requested)
    )
      throw new Error(`Unusable balance for ${String(balance.variantId)}.`);
  }
  console.log(
    JSON.stringify({
      mode: 'dry-run',
      target: 'furniture_dev only',
      customers: 5,
      products: products.length,
      variants: variants.length,
      plannedOrders: plan.length,
      orderLines: plan.reduce((sum, order) => sum + order.lines.length, 0),
      reviewSlots: 600,
      itemsPerOrder: 6,
      ordersPerCustomer: 20,
      stockUnitsNeededIfFulfilled: 600,
      onHandBefore: balances.reduce((sum, balance) => sum + Number(balance.onHand), 0),
      planSha256: localOrderReviewPlanHash(plan),
      note: 'Read-only allocation; no paid/delivery/customer-experience assertion.',
    }),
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
