// Local presentation inventory only. Opening voucher is posted through the inventory service.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import InventoryMovement from '../models/InventoryMovement.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { costStockTransitionStaged } from '../inventory/cost-stock-transition.js';
import { createOpeningBalance, postOpeningBalance } from '../inventory/inventory-service.js';
import { initializeInventoryReadinessForDemoSeed } from '../inventory/readiness.js';
import { buildLocalStockPlan, localStockPlanHash } from './local-stock-plan.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Usage: --dry-run | --apply');
}
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Development loopback required.');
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
  throw new Error('Only unauthenticated local rs0/furniture_dev allowed.');

async function verifiedBackup() {
  const file = process.env.LOCAL_STOCK_BACKUP_FILE;
  const expected = process.env.LOCAL_STOCK_BACKUP_SHA256;
  if (!file || !expected || !/^[a-f0-9]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('Verified full-database backup required.');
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

function userDigest(users: Array<Record<string, unknown>>) {
  const hash = createHash('sha256');
  for (const user of users) hash.update(mongoose.mongo.BSON.serialize(user));
  return hash.digest('hex');
}

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Wrong database.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary || !costStockTransitionStaged()) {
    throw new Error('Local rs0 and active development cost ledger required.');
  }
  const [products, variants, balances, receipts, movements, orders, payments, reviews, users, admin] =
    await Promise.all([
      Product.find().select('_id productCode').lean().exec(),
      Variant.find().select('_id productId sku attributes attributeLabels priceVnd image').lean().exec(),
      InventoryBalance.find().lean().exec(),
      InventoryReceipt.countDocuments(),
      InventoryMovement.countDocuments(),
      db.collection('orders').countDocuments(),
      db.collection('payments').countDocuments(),
      db.collection('productreviews').countDocuments(),
      db.collection('users').find({}).sort({ _id: 1 }).toArray(),
      User.findOne({ role: 'ADMIN', isActive: true }).select('_id').lean().exec(),
    ]);
  const beforeUsers = userDigest(users);
  if (
    products.length !== 100 ||
    variants.length !== 234 ||
    balances.length !== 234 ||
    receipts ||
    movements ||
    orders ||
    payments ||
    reviews ||
    users.length !== 8 ||
    beforeUsers !== 'fed19fd158a45bd5b503bbc5f41f559697c4e9fb0de6f01ccac8e35c9bf0980d' ||
    !admin ||
    balances.some(
      (balance) =>
        balance.openingStatus !== 'OPENING_PENDING' ||
        balance.onHand.toString() !== '0' ||
        balance.reserved.toString() !== '0',
    ) ||
    variants.some(
      (variant) =>
        variant.attributeLabels.option !== 'Phối màu (minh họa)' ||
        !variant.attributes.option ||
        variant.image,
    )
  )
    throw new Error('Expected exact untouched local 100-product/234-SKU baseline.');
  const productById = new Map(products.map((product) => [String(product._id), product.productCode]));
  const plan = buildLocalStockPlan(
    variants.map((variant) => ({
      id: String(variant._id),
      productId: String(variant.productId),
      productCode: productById.get(String(variant.productId)) ?? '',
      sku: variant.sku,
    })),
  );
  const planHash = localStockPlanHash(plan);
  const totalUnits = plan.reduce((sum, line) => sum + line.quantity, 0);
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      target: 'furniture_dev only',
      products: products.length,
      skuLines: plan.length,
      totalUnits,
      minPerProduct: Math.min(...plan.map((line) => line.productTotal)),
      maxPerProduct: Math.max(...plan.map((line) => line.productTotal)),
      sample: plan.slice(0, 5).map(({ sku, quantity, productTotal }) => ({ sku, quantity, productTotal })),
      planSha256: planHash,
      source: 'Local presentation allocation; not a physical stocktake.',
    }),
  );
  if (!apply) return;
  if (process.env.APPLY_LOCAL_STOCK_100 !== 'YES' || process.env.LOCAL_STOCK_PLAN_SHA256 !== planHash)
    throw new Error('Explicit apply flag and exact stock plan SHA-256 required.');
  await verifiedBackup();
  const ready = await initializeInventoryReadinessForDemoSeed();
  if (!ready.indexesReady || !ready.transactionsSupported)
    throw new Error('Inventory transaction unavailable.');
  // Remove the presentation label without changing SKU identity, attributes, price or source images.
  await mongoose.connection.transaction(async (session) => {
    if (
      (await InventoryReceipt.countDocuments().session(session)) !== 0 ||
      (await InventoryMovement.countDocuments().session(session)) !== 0
    ) {
      throw new Error('Concurrent inventory write; abort.');
    }
    const result = await Variant.updateMany(
      {
        _id: { $in: variants.map((variant) => variant._id) },
        'attributeLabels.option': 'Phối màu (minh họa)',
      },
      { $set: { 'attributeLabels.option': 'Phối màu' } },
      { session },
    );
    if (result.modifiedCount !== 234) throw new Error('Concurrent variant change; abort.');
  });
  const actor = { id: admin._id, role: 'ADMIN' as const };
  const draft = await createOpeningBalance(
    {
      lines: plan.map((line) => ({
        variantId: line.variantId,
        quantity: String(line.quantity),
        countSource: 'Dữ liệu khởi tạo catalog local',
      })),
      note: 'Khởi tạo tồn catalog local theo phân bổ từng sản phẩm',
      receivedAt: new Date().toISOString(),
    },
    actor,
  );
  console.log(JSON.stringify({ draftId: draft.id, lines: draft.lines.length, status: draft.status }));
  const posted = await postOpeningBalance(draft.id, actor);
  if (posted.status !== 'POSTED') throw new Error('Opening voucher did not post.');
  const [after, movementsAfter, usersAfter] = await Promise.all([
    InventoryBalance.find().lean().exec(),
    InventoryMovement.countDocuments(),
    db.collection('users').find({}).sort({ _id: 1 }).toArray(),
  ]);
  const expectedById = new Map(plan.map((line) => [line.variantId, line.quantity]));
  if (
    after.length !== 234 ||
    after.some(
      (balance) =>
        balance.openingStatus !== 'OPENING_RECORDED' ||
        balance.onHand.toString() !== String(expectedById.get(String(balance.variantId))) ||
        balance.reserved.toString() !== '0',
    ) ||
    movementsAfter !== 234 ||
    userDigest(usersAfter) !== beforeUsers
  )
    throw new Error('Post-commit readback failed; investigate, never blindly retry.');
  console.log(
    JSON.stringify({
      complete: true,
      voucherId: draft.id,
      products: 100,
      sku: 234,
      units: totalUnits,
      movements: movementsAfter,
      usersPreserved: true,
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
