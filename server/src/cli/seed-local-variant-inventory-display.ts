import { createHash } from 'node:crypto';
import { assertLegacyUnpricedReceiptSeedAllowed } from './legacy-inventory-seed-guard.js';
import { localVariantColorSamples } from './seed-local-variant-color-samples.js';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { EJSON } from 'bson';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import InventoryAdjustment from '../models/InventoryAdjustment.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryIssue from '../models/InventoryIssue.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { createVariant } from '../catalog/catalog-service.js';
import { initializeCatalogReadiness } from '../catalog/readiness.js';
import {
  createAdjustment,
  createIssue,
  createOpeningBalance,
  createReceipt,
  postAdjustment,
  postIssue,
  postOpeningBalance,
  postReceipt,
} from '../inventory/inventory-service.js';
import { initializeInventoryReadinessForDemoSeed } from '../inventory/readiness.js';

type ProductRecord = {
  _id: Types.ObjectId;
  name: string;
  productCode: string;
  categoryId: Types.ObjectId;
};
type VariantRecord = {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  priceVnd: bigint;
  attributes: Map<string, string>;
  attributeLabels: Map<string, string>;
  shippingGroupId: Types.ObjectId | null;
  isActive: boolean;
  isArchived: boolean;
};
type VariantPlan = {
  sku: string;
  productId: string;
  productCode: string;
  productName: string;
  ordinal: 2 | 3;
  color: string;
  colorHex: string;
  priceVnd: string;
  openingQuantity: string;
};
type VoucherIds = { posted: string[]; draft: string[] };
type Manifest = {
  schemaVersion: 1;
  target: string;
  startedAt: string;
  completedAt?: string;
  backupDir: string;
  variants: Array<{ sku: string; id: string }>;
  openingVoucherId?: string;
  receipts: VoucherIds;
  issues: VoucherIds;
  adjustments: VoucherIds;
};

dotenv.config();

const apply = process.argv.includes('--apply');
const cliFlags = process.argv.slice(2).filter((arg) => arg.startsWith('--'));
if (cliFlags.some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
if (apply && process.env.APPLY_LOCAL_VARIANT_INVENTORY_DATA !== 'YES') {
  throw new Error('Set APPLY_LOCAL_VARIANT_INVENTORY_DATA=YES to confirm local catalog/inventory writes.');
}
if (process.env.NODE_ENV !== 'development') {
  throw new Error('This operation is limited to NODE_ENV=development.');
}

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is required.');
const parsedUri = new URL(uri);
const database = decodeURIComponent(parsedUri.pathname.replace(/^\//, '').split('/')[0] ?? '');
if (
  parsedUri.protocol !== 'mongodb:' ||
  !['127.0.0.1', 'localhost'].includes(parsedUri.hostname) ||
  parsedUri.port !== '27017' ||
  database !== 'furniture_dev' ||
  parsedUri.searchParams.get('replicaSet') !== 'rs0'
)
  throw new Error('Refusing to run outside loopback furniture_dev on rs0.');

const target = `${database} / loopback:27017 / rs0 / development`;
const localRoot = process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Webselling', 'LocalVariantInventoryDisplay')
  : join(homedir(), 'AppData', 'Local', 'Webselling', 'LocalVariantInventoryDisplay');
const manifestPath = join(localRoot, 'manifest.json');
const samplesBySku = new Map(localVariantColorSamples.map((sample) => [sample.sku, sample]));

function readOpeningQuantity(index: number): string {
  if (index % 11 === 0) return '0';
  if (index % 7 === 0) return '2';
  return String(5 + (index % 6));
}

function derivePlan(products: ProductRecord[], variants: VariantRecord[]): VariantPlan[] {
  const existingByProduct = new Map<string, VariantRecord[]>();
  for (const variant of variants) {
    const key = String(variant.productId);
    existingByProduct.set(key, [...(existingByProduct.get(key) ?? []), variant]);
  }
  const pending: Array<Omit<VariantPlan, 'openingQuantity'>> = [];
  for (const [index, product] of products.entries()) {
    const current = existingByProduct.get(String(product._id)) ?? [];
    if (current.length !== 1)
      throw new Error(`Expected exactly one existing variant for ${product.productCode}.`);
    const totalVariants = index % 3 === 0 ? 3 : 2;
    for (let ordinal = 2; ordinal <= totalVariants; ordinal += 1) {
      const sku = `${product.productCode}-${String(ordinal).padStart(2, '0')}`;
      const sample = samplesBySku.get(sku);
      if (!sample) throw new Error(`Missing seed color sample for ${sku}.`);
      pending.push({
        sku,
        productId: String(product._id),
        productCode: product.productCode,
        productName: product.name,
        ordinal: ordinal as 2 | 3,
        color: sample.value,
        colorHex: sample.hex,
        priceVnd: current[0]!.priceVnd.toString(),
      });
    }
  }
  return pending.map((variant, index) => ({ ...variant, openingQuantity: readOpeningQuantity(index) }));
}

async function readManifest(): Promise<Manifest | null> {
  try {
    return JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
}

async function saveManifest(manifest: Manifest): Promise<void> {
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), { flag: 'w' });
}

async function backup(): Promise<{ directory: string; sha256: string }> {
  const backupRoot = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'Webselling', 'Backups')
    : join(homedir(), 'AppData', 'Local', 'Webselling', 'Backups');
  const directory = join(
    backupRoot,
    `furniture_dev-variants-inventory-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  );
  await mkdir(directory, { recursive: true });
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is unavailable.');
  const collections = Object.fromEntries(
    await Promise.all(
      [
        'categories',
        'products',
        'variants',
        'inventorybalances',
        'inventoryreceipts',
        'inventoryissues',
        'inventoryadjustments',
        'inventorymovements',
      ].map(async (name) => [name, await db.collection(name).find({}).toArray()]),
    ),
  );
  const contents = EJSON.stringify(
    { target, capturedAt: new Date().toISOString(), collections },
    { relaxed: false },
    2,
  );
  const sha256 = createHash('sha256').update(contents).digest('hex');
  await writeFile(join(directory, 'before.ejson'), contents, { flag: 'wx' });
  await writeFile(join(directory, 'before.sha256'), `${sha256}  before.ejson\n`, { flag: 'wx' });
  return { directory, sha256 };
}

async function verifyBaseline() {
  const [products, variants, balances, receipts, issues, adjustments, movements, reservations, orders] =
    await Promise.all([
      Product.find()
        .select('_id name productCode categoryId')
        .sort({ productCode: 1 })
        .lean<ProductRecord[]>()
        .exec(),
      Variant.find()
        .select('productId sku priceVnd attributes attributeLabels shippingGroupId isActive isArchived')
        .sort({ sku: 1 })
        .lean<VariantRecord[]>()
        .exec(),
      InventoryBalance.find().select('variantId onHand reserved openingStatus').lean().exec(),
      InventoryReceipt.find().select('kind status').lean().exec(),
      InventoryIssue.find().select('status').lean().exec(),
      InventoryAdjustment.find().select('status').lean().exec(),
      InventoryMovement.find().select('kind').lean().exec(),
      InventoryReservation.countDocuments().exec(),
      Order.countDocuments().exec(),
    ]);
  const variantsPerProduct = new Map<string, number>();
  for (const variant of variants)
    variantsPerProduct.set(
      String(variant.productId),
      (variantsPerProduct.get(String(variant.productId)) ?? 0) + 1,
    );
  const totalOnHand = balances.reduce((total, balance) => total + BigInt(balance.onHand), 0n);
  const totalReserved = balances.reduce((total, balance) => total + BigInt(balance.reserved), 0n);
  const recorded = balances.filter((balance) => balance.openingStatus === 'OPENING_RECORDED').length;
  const summary = {
    products: products.length,
    variants: variants.length,
    balances: balances.length,
    openingRecorded: recorded,
    onHand: totalOnHand.toString(),
    reserved: totalReserved.toString(),
    receipts: receipts.length,
    issues: issues.length,
    adjustments: adjustments.length,
    movements: movements.length,
    reservations,
    orders,
  };
  if (
    products.length !== 30 ||
    variants.length !== 30 ||
    products.some((product) => variantsPerProduct.get(String(product._id)) !== 1) ||
    balances.length !== 30 ||
    recorded !== 30 ||
    totalOnHand !== 242n ||
    totalReserved !== 0n ||
    receipts.length !== 5 ||
    issues.length !== 3 ||
    adjustments.length !== 3 ||
    movements.length !== 46 ||
    reservations !== 0 ||
    orders !== 0
  )
    throw new Error(
      `Current catalog/inventory differs from reviewed baseline; refusing writes. Baseline read: ${JSON.stringify(summary)}`,
    );
  return { products, variants, summary };
}

async function findActiveAdmin(): Promise<{ id: Types.ObjectId; role: 'ADMIN' }> {
  const admin = await User.findOne({ role: 'ADMIN', isActive: true }).select('_id').exec();
  if (!admin) throw new Error('An active ADMIN is required.');
  return { id: admin._id, role: 'ADMIN' };
}

async function createInventoryVouchers(
  plan: VariantPlan[],
  manifest: Manifest,
  admin: { id: Types.ObjectId; role: 'ADMIN' },
) {
  const variantIds = new Map(manifest.variants.map((variant) => [variant.sku, variant.id]));
  if (!manifest.openingVoucherId) {
    const opening = await createOpeningBalance(
      {
        receivedAt: new Date(Date.now() - 21 * 86_400_000).toISOString(),
        note: 'Ghi tồn đầu kỳ',
        lines: plan.map((variant) => ({
          variantId: variantIds.get(variant.sku)!,
          quantity: variant.openingQuantity,
          countSource: 'Số đầu kỳ',
          note: 'Ghi nhận tồn ban đầu',
        })),
      },
      admin,
    );
    manifest.openingVoucherId = opening.id;
    await saveManifest(manifest);
  }
  await postOpeningBalance(manifest.openingVoucherId, admin);

  const stockable = plan.filter((variant) => BigInt(variant.openingQuantity) >= 4n);
  const receiptPlans = [
    {
      status: 'POSTED',
      index: 0,
      daysAgo: 10,
      variants: stockable.slice(0, 5),
      quantities: ['2', '1', '3', '2', '1'],
    },
    {
      status: 'POSTED',
      index: 1,
      daysAgo: 4,
      variants: stockable.slice(5, 10),
      quantities: ['1', '2', '1', '3', '2'],
    },
    { status: 'DRAFT', index: 0, daysAgo: 0, variants: stockable.slice(10, 13), quantities: ['2', '2', '2'] },
  ] as const;
  for (const item of receiptPlans) {
    const ids = item.status === 'POSTED' ? manifest.receipts.posted : manifest.receipts.draft;
    if (ids[item.index]) continue;
    const voucher = await createReceipt(
      {
        receivedAt: new Date(Date.now() - item.daysAgo * 86_400_000).toISOString(),
        note: item.status === 'POSTED' ? 'Nhập bổ sung' : 'Phiếu nhập',
        lines: item.variants.map((variant, index) => ({
          variantId: variantIds.get(variant.sku)!,
          quantity: item.quantities[index]!,
          note: 'Hàng bổ sung',
        })),
      },
      admin,
    );
    ids[item.index] = voucher.id;
    await saveManifest(manifest);
    if (item.status === 'POSTED') await postReceipt(voucher.id, admin);
  }

  const issuePlans = [
    { status: 'POSTED', index: 0, daysAgo: 8, variants: stockable.slice(0, 4) },
    { status: 'POSTED', index: 1, daysAgo: 2, variants: stockable.slice(5, 9) },
    { status: 'DRAFT', index: 0, daysAgo: 0, variants: stockable.slice(13, 16) },
  ] as const;
  for (const item of issuePlans) {
    const ids = item.status === 'POSTED' ? manifest.issues.posted : manifest.issues.draft;
    if (ids[item.index]) continue;
    const voucher = await createIssue(
      {
        issuedAt: new Date(Date.now() - item.daysAgo * 86_400_000).toISOString(),
        note: item.status === 'POSTED' ? 'Xuất hàng nội bộ' : 'Phiếu xuất',
        lines: item.variants.map((variant) => ({
          variantId: variantIds.get(variant.sku)!,
          quantity: '1',
          note: 'Xuất hàng',
        })),
      },
      admin,
    );
    ids[item.index] = voucher.id;
    await saveManifest(manifest);
    if (item.status === 'POSTED') await postIssue(voucher.id, admin);
  }

  const adjustmentPlans = [
    {
      status: 'POSTED',
      index: 0,
      variant: stockable[10]!,
      direction: 'INCREASE',
      reason: 'Cập nhật sau khi đối chiếu hàng',
    },
    {
      status: 'POSTED',
      index: 1,
      variant: stockable[11]!,
      direction: 'DECREASE',
      reason: 'Điều chỉnh chênh lệch số lượng',
    },
    {
      status: 'DRAFT',
      index: 0,
      variant: stockable[12]!,
      direction: 'INCREASE',
      reason: 'Đối chiếu số lượng',
    },
  ] as const;
  for (const item of adjustmentPlans) {
    const ids = item.status === 'POSTED' ? manifest.adjustments.posted : manifest.adjustments.draft;
    if (ids[item.index]) continue;
    const voucher = await createAdjustment(
      {
        kind: 'COUNT_ADJUSTMENT',
        reason: item.reason,
        lines: [{ variantId: variantIds.get(item.variant.sku)!, quantity: '1', direction: item.direction }],
      },
      admin,
    );
    ids[item.index] = voucher.id;
    await saveManifest(manifest);
    if (item.status === 'POSTED') await postAdjustment(voucher.id, admin);
  }
}

assertLegacyUnpricedReceiptSeedAllowed(uri);
await mongoose.connect(uri, { serverSelectionTimeoutMS: 8_000 });
try {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true)
    throw new Error('Expected writable rs0 primary.');
  const [catalogReadiness, inventoryReadiness] = await Promise.all([
    initializeCatalogReadiness(),
    initializeInventoryReadinessForDemoSeed(),
  ]);
  if (
    !catalogReadiness.indexesReady ||
    !catalogReadiness.transactionsSupported ||
    !inventoryReadiness.indexesReady ||
    !inventoryReadiness.transactionsSupported
  ) {
    throw new Error('Catalog/inventory indexes or transactions are not ready.');
  }

  const existingManifest = await readManifest();
  if (existingManifest) {
    if (existingManifest.schemaVersion !== 1 || existingManifest.target !== target)
      throw new Error('Existing manifest does not match this database target.');
    if (existingManifest.completedAt) {
      console.log(
        JSON.stringify(
          {
            target,
            status: 'already-applied',
            variantsCreated: existingManifest.variants.length,
            backupDir: existingManifest.backupDir,
          },
          null,
          2,
        ),
      );
    } else {
      throw new Error(
        'An incomplete manifest exists. No automatic replay was attempted; inspect manifest and backup first.',
      );
    }
  } else {
    const baseline = await verifyBaseline();
    const plan = derivePlan(baseline.products, baseline.variants);
    const fullPlan = {
      ...baseline.summary,
      variantsToCreate: plan.length,
      resultingVariants: baseline.variants.length + plan.length,
      productsWithTwoVariants: 20,
      productsWithThreeVariants: 10,
      newOpeningLines: plan.length,
      postedReceipts: 2,
      draftReceipts: 1,
      postedIssues: 2,
      draftIssues: 1,
      postedAdjustments: 2,
      draftAdjustments: 1,
      pricePolicy: 'Reuse each product’s current variant price; no price increase.',
      labelsOnUi: false,
    };
    console.log(JSON.stringify({ target, mode: apply ? 'apply' : 'dry-run', plan: fullPlan }, null, 2));
    if (!apply) {
      console.log('Dry run only. No database writes performed.');
    } else {
      await mkdir(localRoot, { recursive: true });
      const backupResult = await backup();
      const admin = await findActiveAdmin();
      const manifest: Manifest = {
        schemaVersion: 1,
        target,
        startedAt: new Date().toISOString(),
        backupDir: backupResult.directory,
        variants: [],
        receipts: { posted: [], draft: [] },
        issues: { posted: [], draft: [] },
        adjustments: { posted: [], draft: [] },
      };
      await saveManifest(manifest);
      console.log(JSON.stringify({ backupDir: backupResult.directory, sha256: backupResult.sha256 }));

      for (const variant of plan) {
        const existing = await Variant.findOne({ sku: variant.sku })
          .select('_id productId priceVnd attributes attributeLabels')
          .exec();
        let variantId: string;
        if (existing) {
          const actualAttributes = Object.fromEntries(existing.attributes);
          const actualLabels = Object.fromEntries(existing.attributeLabels);
          if (
            String(existing.productId) !== variant.productId ||
            BigInt(existing.priceVnd) !== BigInt(variant.priceVnd) ||
            actualAttributes.color !== variant.color ||
            actualLabels.color !== 'Màu sắc'
          )
            throw new Error(`SKU ${variant.sku} already exists with unexpected data.`);
          variantId = String(existing._id);
        } else {
          const created = await createVariant(variant.productId, {
            sku: variant.sku,
            priceVnd: variant.priceVnd,
            attributeRows: [{ key: 'color', label: 'Màu sắc', value: variant.color }],
            isActive: true,
            shippingGroupId: null,
          });
          variantId = created.id;
        }
        await Product.updateOne(
          { _id: variant.productId, 'colorSamples.value': { $ne: variant.color } },
          { $push: { colorSamples: { value: variant.color, hex: variant.colorHex } } },
          { runValidators: true },
        ).exec();
        manifest.variants.push({ sku: variant.sku, id: variantId });
        await saveManifest(manifest);
      }

      await createInventoryVouchers(plan, manifest, admin);
      manifest.completedAt = new Date().toISOString();
      await saveManifest(manifest);
      console.log(
        JSON.stringify(
          {
            target,
            status: 'applied',
            variantsCreated: manifest.variants.length,
            resultingVariants: baseline.variants.length + manifest.variants.length,
            openingVoucherId: manifest.openingVoucherId,
            receipts: manifest.receipts,
            issues: manifest.issues,
            adjustments: manifest.adjustments,
            backupDir: backupResult.directory,
            manifestPath,
          },
          null,
          2,
        ),
      );
    }
  }
} finally {
  await mongoose.disconnect();
}
