// Intentionally illustrative, local-only variant and price data; never use for provider/production.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import Category from '../models/Category.js';
import InventoryBalance from '../models/InventoryBalance.js';
import Product from '../models/Product.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import Variant from '../models/Variant.js';
import { buildLocalVariantPlan, localVariantPlanHash } from './local-variant-plan.js';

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
  const file = process.env.LOCAL_VARIANT_BACKUP_FILE;
  const expected = process.env.LOCAL_VARIANT_BACKUP_SHA256;
  if (!file || !expected || !/^[a-f0-9]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('Verified full-database archive outside Git required.');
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
  if (hash.digest('hex') !== expected) throw new Error('Backup SHA-256 mismatch.');
}

function userDigest(users: Array<Record<string, unknown>>) {
  const hash = createHash('sha256');
  for (const user of users) hash.update(mongoose.mongo.BSON.serialize(user));
  return hash.digest('hex');
}

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Unexpected database.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) throw new Error('Writable local rs0 required.');
  const [
    products,
    categories,
    assets,
    users,
    variantCount,
    balanceCount,
    orders,
    payments,
    reviews,
    movements,
  ] = await Promise.all([
    Product.find().select('_id productCode slug categoryId lifecycleVersion isArchived').lean().exec(),
    Category.find().select('_id name').lean().exec(),
    ProductImageAsset.countDocuments(),
    db.collection('users').find({}).sort({ _id: 1 }).toArray(),
    Variant.countDocuments(),
    InventoryBalance.countDocuments(),
    db.collection('orders').countDocuments(),
    db.collection('payments').countDocuments(),
    db.collection('productreviews').countDocuments(),
    db.collection('inventorymovements').countDocuments(),
  ]);
  const digest = userDigest(users);
  if (
    products.length !== 100 ||
    products.some((product) => product.isArchived) ||
    categories.length !== 67 ||
    assets !== 127 ||
    digest !== 'fed19fd158a45bd5b503bbc5f41f559697c4e9fb0de6f01ccac8e35c9bf0980d' ||
    variantCount ||
    balanceCount ||
    orders ||
    payments ||
    reviews ||
    movements
  )
    throw new Error('Local catalog differs from reviewed 100-product baseline; abort.');
  const categoryById = new Map(categories.map((category) => [String(category._id), category.name]));
  const plan = buildLocalVariantPlan(
    products.map((product) => ({
      id: String(product._id),
      code: product.productCode,
      slug: product.slug,
      category: categoryById.get(String(product.categoryId)) ?? '',
    })),
  );
  const hash = localVariantPlanHash(plan);
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      target: 'furniture_dev only',
      products: products.length,
      variants: plan.length,
      withTwo: 66,
      withThree: 34,
      minPriceVnd: Math.min(...plan.map((item) => Number(item.priceVnd))),
      maxPriceVnd: Math.max(...plan.map((item) => Number(item.priceVnd))),
      sample: plan.slice(0, 4).map(({ slug, sku, option, priceVnd }) => ({ slug, sku, option, priceVnd })),
      planSha256: hash,
      note: 'Illustrative local-only options and prices, no confirmed inventory.',
    }),
  );
  if (!apply) return;
  if (process.env.APPLY_LOCAL_VARIANTS_100 !== 'YES' || process.env.LOCAL_VARIANT_PLAN_SHA256 !== hash)
    throw new Error('Explicit apply flag and exact plan SHA-256 required.');
  await verifiedBackup();
  await Promise.all([Variant.init(), InventoryBalance.init()]);
  const variantIds = plan.map(() => new Types.ObjectId());
  const variantDocs = plan.map((item, index) => ({
    _id: variantIds[index]!,
    productId: new Types.ObjectId(item.productId),
    sku: item.sku,
    attributes: new Map([['option', item.option]]),
    attributeLabels: new Map([['option', 'Phối màu (minh họa)']]),
    priceVnd: BigInt(item.priceVnd),
    isActive: true,
    isArchived: false,
    image: null,
    shippingGroupId: null,
  }));
  for (const document of variantDocs) await new Variant(document).validate();
  await mongoose.connection.transaction(async (session) => {
    if (
      (await Variant.countDocuments().session(session)) !== 0 ||
      (await InventoryBalance.countDocuments().session(session)) !== 0 ||
      (await Product.countDocuments().session(session)) !== 100
    ) {
      throw new Error('Concurrent catalog change; abort.');
    }
    await Variant.insertMany(variantDocs, { session, ordered: true });
    await InventoryBalance.insertMany(
      variantIds.map((variantId) => ({
        variantId,
        onHand: 0n,
        reserved: 0n,
        openingStatus: 'OPENING_PENDING',
      })),
      { session, ordered: true },
    );
    const updated = await Product.bulkWrite(
      products.map((product) => ({
        updateOne: {
          filter: { _id: product._id, lifecycleVersion: product.lifecycleVersion },
          update: { $inc: { lifecycleVersion: 1 } },
        },
      })),
      { session, ordered: true },
    );
    if (updated.modifiedCount !== 100) throw new Error('Concurrent product change; abort.');
  });
  const [variantsAfter, balancesAfter, usersAfter, ordersAfter] = await Promise.all([
    Variant.countDocuments(),
    InventoryBalance.countDocuments(),
    db.collection('users').find({}).sort({ _id: 1 }).toArray(),
    db.collection('orders').countDocuments(),
  ]);
  if (variantsAfter !== 234 || balancesAfter !== 234 || userDigest(usersAfter) !== digest || ordersAfter)
    throw new Error('Post-commit readback failed; investigate, never blindly retry.');
  console.log(
    JSON.stringify({
      complete: true,
      variants: variantsAfter,
      pendingBalances: balancesAfter,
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
