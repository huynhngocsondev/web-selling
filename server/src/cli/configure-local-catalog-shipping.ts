import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import Category from '../models/Category.js';
import InventoryBalance from '../models/InventoryBalance.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { assertOrderTransactionReady, initializeOrderReadiness } from '../orders/readiness.js';
import { DECISION_19_PROVINCE_CATALOGUE } from '../shipping/locality-import.js';
import { planLocalDemoRates } from '../shipping/local-demo-rate-plan.js';
import { advanceShippingConfigFence } from '../shipping/shipping-fence.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Usage: --dry-run | --apply');
}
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
  throw new Error('Only unauthenticated local rs0/furniture_dev allowed.');

const groups = [
  { code: 'compact', name: 'Hàng nhỏ gọn', surcharge: 5_000n },
  { code: 'standard', name: 'Nội thất tiêu chuẩn', surcharge: 15_000n },
  { code: 'bulky', name: 'Nội thất cồng kềnh', surcharge: 30_000n },
] as const;
const categoryGroups: Record<string, (typeof groups)[number]['code']> = {
  'Ghế ăn': 'compact',
  Armchair: 'standard',
  'Bàn nước': 'standard',
  'Tủ đầu giường': 'standard',
  'Sofa băng': 'bulky',
  'Sofa góc': 'bulky',
  'Bàn ăn': 'bulky',
  Giường: 'bulky',
  'Tủ tivi': 'bulky',
  'Bàn làm việc': 'bulky',
  'Kệ trưng bày': 'bulky',
  'Tủ ly': 'bulky',
  'Tủ rượu': 'bulky',
};

async function verifyBackup() {
  const file = process.env.LOCAL_SHIPPING_BACKUP_FILE;
  const expected = process.env.LOCAL_SHIPPING_BACKUP_SHA256;
  if (!file || !expected || !/^[a-f0-9]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('Explicit full-database backup and checksum required.');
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
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Wrong DB.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) throw new Error('Local primary required.');
  const ready = await initializeOrderReadiness();
  assertOrderTransactionReady(ready);
  const [
    catalogue,
    localities,
    oldGroups,
    oldRates,
    products,
    categories,
    variants,
    balances,
    users,
    admin,
    orders,
    payments,
    reviews,
  ] = await Promise.all([
    LocalityCatalogVersion.findOne({ status: 'CURRENT' }).lean().exec(),
    AdministrativeLocality.find().lean().exec(),
    ShippingGroup.countDocuments(),
    ShippingRate.countDocuments(),
    Product.find().select('_id categoryId').lean().exec(),
    Category.find().select('_id name').lean().exec(),
    Variant.find().select('_id productId sku shippingGroupId').lean().exec(),
    InventoryBalance.countDocuments(),
    User.countDocuments(),
    User.findOne({ role: 'ADMIN', isActive: true }).select('_id').lean().exec(),
    Order.countDocuments(),
    db.collection('payments').countDocuments(),
    db.collection('productreviews').countDocuments(),
  ]);
  if (
    !catalogue ||
    catalogue.sourceVersion !== DECISION_19_PROVINCE_CATALOGUE.sourceVersion ||
    catalogue.checksumSha256 !== 'e3f35e068dfe69b22ea0b305c2c665a23a7a32cce35f7c9b478fd838b013d1a9' ||
    localities.length !== 34 ||
    localities.some((locality) => String(locality.catalogVersionId) !== String(catalogue._id)) ||
    oldGroups ||
    oldRates ||
    products.length !== 100 ||
    variants.length !== 234 ||
    variants.some((variant) => variant.shippingGroupId) ||
    balances !== 234 ||
    users !== 8 ||
    !admin ||
    orders ||
    payments ||
    reviews
  )
    throw new Error('Local shipping baseline changed; refusing to write.');
  const rates = planLocalDemoRates(localities);
  const categoryById = new Map(categories.map((category) => [String(category._id), category.name]));
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const assignment = variants
    .map((variant) => {
      const product = productById.get(String(variant.productId));
      const name = product && categoryById.get(String(product.categoryId));
      const group = name && categoryGroups[name];
      if (!group) throw new Error(`No reviewed group mapping for SKU ${variant.sku} / category ${name}.`);
      return { variantId: variant._id, sku: variant.sku, group };
    })
    .sort((a, b) => a.sku.localeCompare(b.sku, 'en'));
  const categoryCounts: Record<string, number> = {};
  for (const item of assignment) categoryCounts[item.group] = (categoryCounts[item.group] ?? 0) + 1;
  const plan = {
    source: catalogue.sourceVersion,
    rates: rates
      .map((rate) => ({ code: rate.sourceLocalityCode, fee: rate.baseFeeVnd.toString() }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    groups: groups.map((group) => ({ code: group.code, fee: group.surcharge.toString() })),
    assignments: assignment.map((item) => ({ sku: item.sku, group: item.group })),
  };
  const planSha256 = createHash('sha256').update(JSON.stringify(plan)).digest('hex');
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      target: 'furniture_dev only',
      localities: localities.length,
      rates: rates.length,
      groups: groups.length,
      skuAssignments: assignment.length,
      byGroup: categoryCounts,
      planSha256,
    }),
  );
  if (!apply) return;
  if (
    process.env.APPLY_LOCAL_SHIPPING_100 !== 'YES' ||
    process.env.LOCAL_SHIPPING_PLAN_SHA256 !== planSha256
  ) {
    throw new Error('Explicit apply flag and exact plan SHA-256 required.');
  }
  await verifyBackup();
  const groupIds = new Map(groups.map((group) => [group.code, new Types.ObjectId()]));
  await mongoose.connection.transaction(async (session) => {
    if (
      (await ShippingGroup.countDocuments().session(session)) ||
      (await ShippingRate.countDocuments().session(session)) ||
      (await Order.countDocuments().session(session))
    )
      throw new Error('Concurrent shipping/order write detected.');
    await ShippingGroup.create(
      groups.map((group) => ({
        _id: groupIds.get(group.code),
        code: group.code,
        name: group.name,
        description: null,
        perUnitSurchargeVnd: group.surcharge,
        isActive: true,
        demoOnly: true,
        createdBy: admin._id,
        updatedBy: admin._id,
      })),
      { session, ordered: true },
    );
    for (const group of groups)
      await advanceShippingConfigFence(`shipping-group:${groupIds.get(group.code)}`, session);
    const localityByCode = new Map(localities.map((locality) => [locality.sourceLocalityCode, locality]));
    await ShippingRate.create(
      rates.map((rate) => ({
        localityId: localityByCode.get(rate.sourceLocalityCode)!._id,
        baseFeeVnd: rate.baseFeeVnd,
        isServed: true,
        demoOnly: true,
        createdBy: admin._id,
        updatedBy: admin._id,
      })),
      { session, ordered: true },
    );
    for (const rate of rates) {
      await advanceShippingConfigFence(
        `locality-rate:${localityByCode.get(rate.sourceLocalityCode)!._id}`,
        session,
      );
    }
    const updated = await Variant.bulkWrite(
      assignment.map((item) => ({
        updateOne: {
          filter: { _id: item.variantId, shippingGroupId: null },
          update: { $set: { shippingGroupId: groupIds.get(item.group) } },
        },
      })),
      { session },
    );
    if (updated.modifiedCount !== 234)
      throw new Error('Concurrent variant edit; rollback all shipping changes.');
    for (const item of assignment)
      await advanceShippingConfigFence(`variant-group:${item.variantId}`, session);
  });
  const [savedGroups, savedRates, assigned, afterOrders] = await Promise.all([
    ShippingGroup.find().lean().exec(),
    ShippingRate.find().lean().exec(),
    Variant.find().select('_id shippingGroupId').lean().exec(),
    Order.countDocuments(),
  ]);
  if (
    savedGroups.length !== 3 ||
    savedRates.length !== 34 ||
    assigned.length !== 234 ||
    afterOrders ||
    assignment.some(
      (item) =>
        String(assigned.find((v) => String(v._id) === String(item.variantId))?.shippingGroupId) !==
        String(groupIds.get(item.group)),
    ) ||
    savedRates.some((rate) => !rate.isServed || !rate.demoOnly) ||
    savedGroups.some((group) => !group.isActive || !group.demoOnly)
  )
    throw new Error('Post-commit shipping readback failed; investigate, do not retry blindly.');
  console.log(
    JSON.stringify({
      complete: true,
      localities: 34,
      groups: 3,
      rates: 34,
      assigned: 234,
      orders: 0,
      planSha256,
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
