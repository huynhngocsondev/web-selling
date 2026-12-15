import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryCostBalance from '../models/InventoryCostBalance.js';
import InventoryCostEvent from '../models/InventoryCostEvent.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import Product from '../models/Product.js';
import Variant from '../models/Variant.js';
import { buildLocalStockPlan, localStockPlanHash } from './local-stock-plan.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Local development only.');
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
  throw new Error('Only loopback rs0/furniture_dev allowed.');

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Wrong database.');
  const [products, variants, balances, receipts, movements, costBalances, costEvents] = await Promise.all([
    Product.find().select('_id productCode').lean().exec(),
    Variant.find().select('_id productId sku attributeLabels').lean().exec(),
    InventoryBalance.find().lean().exec(),
    InventoryReceipt.find().lean().exec(),
    InventoryMovement.find().lean().exec(),
    InventoryCostBalance.find().lean().exec(),
    InventoryCostEvent.find().lean().exec(),
  ]);
  if (
    products.length !== 100 ||
    variants.length !== 234 ||
    balances.length !== 234 ||
    receipts.length !== 1 ||
    movements.length !== 234 ||
    costBalances.length !== 234 ||
    costEvents.length !== 234 ||
    variants.some((variant) => variant.attributeLabels.option !== 'Phối màu')
  )
    throw new Error('Unexpected local stock/ledger totals.');
  const voucher = receipts[0]!;
  if (
    voucher.kind !== 'OPENING_BALANCE' ||
    voucher.status !== 'POSTED' ||
    voucher.lines.length !== 234 ||
    !voucher.postedBy
  )
    throw new Error('Opening voucher not fully posted.');
  const productCode = new Map(products.map((product) => [String(product._id), product.productCode]));
  const plan = buildLocalStockPlan(
    variants.map((variant) => ({
      id: String(variant._id),
      productId: String(variant.productId),
      productCode: productCode.get(String(variant.productId)) ?? '',
      sku: variant.sku,
    })),
  );
  const byVariant = new Map(plan.map((line) => [line.variantId, line]));
  const voucherLines = new Map(voucher.lines.map((line) => [String(line.variantId), line]));
  const movementsByVariant = new Map(movements.map((movement) => [String(movement.variantId), movement]));
  const costsByVariant = new Map(costBalances.map((cost) => [String(cost.variantId), cost]));
  const costEventsByVariant = new Map(costEvents.map((event) => [String(event.variantId), event]));
  for (const balance of balances) {
    const id = String(balance.variantId);
    const expected = byVariant.get(id);
    const line = voucherLines.get(id);
    const movement = movementsByVariant.get(id);
    const cost = costsByVariant.get(id);
    const event = costEventsByVariant.get(id);
    if (
      !expected ||
      !line ||
      !movement ||
      !cost ||
      !event ||
      balance.openingStatus !== 'OPENING_RECORDED' ||
      balance.onHand.toString() !== String(expected.quantity) ||
      balance.reserved.toString() !== '0' ||
      line.quantity.toString() !== String(expected.quantity) ||
      line.skuSnapshot !== expected.sku ||
      movement.kind !== 'OPENING_BALANCE' ||
      String(movement.referenceId) !== String(voucher._id) ||
      movement.onHandAfter.toString() !== String(expected.quantity) ||
      movement.deltaOnHand.toString() !== String(expected.quantity) ||
      cost.costState !== 'INCOMPLETE' ||
      cost.onHandCostVnd !== null ||
      cost.onHandQuantitySnapshot.toString() !== String(expected.quantity) ||
      event.costState !== 'INCOMPLETE' ||
      event.deltaCostVnd !== null ||
      String(event.sourceId) !== String(voucher._id)
    )
      throw new Error(`Incorrect stock or cost ledger for ${id}.`);
  }
  const [orders, payments, reviews, reservations] = await Promise.all([
    db.collection('orders').countDocuments(),
    db.collection('payments').countDocuments(),
    db.collection('productreviews').countDocuments(),
    db.collection('inventoryreservations').countDocuments(),
  ]);
  if (orders || payments || reviews || reservations) throw new Error('Unrelated business data changed.');
  console.log(
    JSON.stringify({
      verified: true,
      voucherId: String(voucher._id),
      products: products.length,
      variants: variants.length,
      units: plan.reduce((sum, line) => sum + line.quantity, 0),
      openingMovements: movements.length,
      incompleteCostBalances: costBalances.length,
      unknownCostEvents: costEvents.length,
      planSha256: localStockPlanHash(plan),
      orders,
      payments,
      reviews,
      reservations,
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
