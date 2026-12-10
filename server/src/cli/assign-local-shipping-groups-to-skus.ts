import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { EJSON } from 'bson';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { updateVariant } from '../catalog/catalog-service.js';
import { initializeCatalogReadiness } from '../catalog/readiness.js';
import { assertOrderTransactionReady, initializeOrderReadiness } from '../orders/readiness.js';

type CategoryRecord = { _id: Types.ObjectId; name: string };
type ProductRecord = { _id: Types.ObjectId; categoryId: Types.ObjectId; productCode: string };
type VariantRecord = {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  shippingGroupId: Types.ObjectId | null;
  isActive: boolean;
  isArchived: boolean;
};
type GroupRecord = {
  _id: Types.ObjectId;
  code: string;
  name: string;
  perUnitSurchargeVnd: bigint;
  isActive: boolean;
  demoOnly: boolean;
};
type Assignment = { sku: string; variantId: string; groupCode: string };
type Manifest = {
  schemaVersion: 1;
  target: string;
  startedAt: string;
  completedAt?: string;
  backupDir: string;
  assignments: Assignment[];
};

dotenv.config();

const apply = process.argv.includes('--apply');
const cliFlags = process.argv.slice(2).filter((arg) => arg.startsWith('--'));
if (cliFlags.some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
if (apply && process.env.APPLY_LOCAL_SHIPPING_GROUP_ASSIGNMENTS !== 'YES') {
  throw new Error('Set APPLY_LOCAL_SHIPPING_GROUP_ASSIGNMENTS=YES to confirm local SKU assignments.');
}
if (process.env.NODE_ENV !== 'development')
  throw new Error('This operation is limited to NODE_ENV=development.');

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
  ? join(process.env.LOCALAPPDATA, 'Webselling', 'LocalShippingGroupDisplay')
  : join(homedir(), 'AppData', 'Local', 'Webselling', 'LocalShippingGroupDisplay');
const manifestPath = join(localRoot, 'assignment-manifest.json');
const groupFees = new Map([
  ['local-demo-compact', 5_000n],
  ['local-demo-standard', 15_000n],
  ['local-demo-bulky', 30_000n],
]);

function groupCodeForCategory(categoryName: string): string {
  switch (categoryName.toLocaleLowerCase('vi')) {
    case 'ghế ăn':
      return 'local-demo-compact';
    case 'armchair':
    case 'bàn nước':
      return 'local-demo-standard';
    case 'sofa băng':
    case 'sofa góc':
    case 'bàn ăn':
    case 'giường':
    case 'tủ tivi':
      return 'local-demo-bulky';
    default:
      throw new Error(`No local display shipping group mapping for category “${categoryName}”.`);
  }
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
    `furniture_dev-shipping-assignments-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  );
  await mkdir(directory, { recursive: true });
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is unavailable.');
  const collections = Object.fromEntries(
    await Promise.all(
      ['categories', 'products', 'variants', 'shippinggroups', 'shippingrates', 'shippingconfigfences'].map(
        async (name) => [name, await db.collection(name).find({}).toArray()],
      ),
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

async function readState() {
  const [categories, products, variants, groups, rates, orderCount] = await Promise.all([
    Category.find().select('_id name').lean<CategoryRecord[]>().exec(),
    Product.find().select('_id categoryId productCode').lean<ProductRecord[]>().exec(),
    Variant.find()
      .select('_id productId sku shippingGroupId isActive isArchived')
      .sort({ sku: 1 })
      .lean<VariantRecord[]>()
      .exec(),
    ShippingGroup.find()
      .select('_id code name perUnitSurchargeVnd isActive demoOnly')
      .lean<GroupRecord[]>()
      .exec(),
    ShippingRate.countDocuments().exec(),
    Order.countDocuments().exec(),
  ]);
  if (![70, 71].includes(variants.length) || rates !== 0 || orderCount !== 0 || groups.length !== 3) {
    throw new Error(
      `Shipping assignment baseline changed (variants=${variants.length}, groups=${groups.length}, rates=${rates}, orders=${orderCount}).`,
    );
  }
  const groupByCode = new Map(groups.map((group) => [group.code, group]));
  for (const [code, surcharge] of groupFees) {
    const group = groupByCode.get(code);
    if (
      !group ||
      group.isActive !== true ||
      group.demoOnly !== true ||
      BigInt(group.perUnitSurchargeVnd) !== surcharge
    ) {
      throw new Error(`Expected active demo-only shipping group ${code} with the reviewed surcharge.`);
    }
  }
  if (groups.some((group) => !groupFees.has(group.code)))
    throw new Error('An unexpected shipping group exists; refusing assignments.');
  const categoryById = new Map(categories.map((category) => [String(category._id), category.name]));
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const assignments: Assignment[] = variants.map((variant) => {
    if (!variant.isActive || variant.isArchived)
      throw new Error(`Unexpected inactive/archived SKU ${variant.sku}.`);
    const product = productById.get(String(variant.productId));
    if (!product) throw new Error(`SKU ${variant.sku} refers to a missing product.`);
    const categoryName = categoryById.get(String(product.categoryId));
    if (!categoryName) throw new Error(`Product ${product.productCode} has a missing category.`);
    const groupCode = groupCodeForCategory(categoryName);
    const group = groupByCode.get(groupCode);
    if (!group) throw new Error(`Missing group ${groupCode}.`);
    if (variant.shippingGroupId && String(variant.shippingGroupId) !== String(group._id)) {
      throw new Error(`SKU ${variant.sku} has an unexpected pre-existing group assignment.`);
    }
    return { sku: variant.sku, variantId: String(variant._id), groupCode };
  });
  return { assignments, groupByCode };
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 8_000 });
try {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true)
    throw new Error('Expected writable rs0 primary.');
  const [catalogReadiness, orderReadiness] = await Promise.all([
    initializeCatalogReadiness(),
    initializeOrderReadiness(),
  ]);
  if (!catalogReadiness.indexesReady || !catalogReadiness.transactionsSupported)
    throw new Error('Catalog transactions/indexes are unavailable.');
  assertOrderTransactionReady(orderReadiness);

  const existingManifest = await readManifest();
  if (existingManifest) {
    if (existingManifest.schemaVersion !== 1 || existingManifest.target !== target)
      throw new Error('Existing manifest does not match this target.');
    if (existingManifest.completedAt) {
      console.log(
        JSON.stringify(
          {
            target,
            status: 'already-applied',
            assignments: existingManifest.assignments.length,
            backupDir: existingManifest.backupDir,
          },
          null,
          2,
        ),
      );
    } else {
      const { assignments } = await readState();
      if (
        assignments.length !== existingManifest.assignments.length ||
        assignments.some(
          (assignment, index) =>
            assignment.sku !== existingManifest.assignments[index]?.sku ||
            assignment.variantId !== existingManifest.assignments[index]?.variantId ||
            assignment.groupCode !== existingManifest.assignments[index]?.groupCode,
        )
      ) {
        throw new Error('Incomplete manifest assignments do not match the current SKU/category mapping.');
      }
      for (const assignment of assignments) {
        const variant = await Variant.findById(assignment.variantId).select('shippingGroupId').lean().exec();
        const group = await ShippingGroup.findOne({ code: assignment.groupCode }).select('_id').lean().exec();
        if (!variant || !group) throw new Error(`Missing SKU/group while resuming ${assignment.sku}.`);
        if (String(variant.shippingGroupId ?? '') !== String(group._id)) {
          await updateVariant(assignment.variantId, { shippingGroupId: String(group._id) });
        }
      }
      existingManifest.completedAt = new Date().toISOString();
      await saveManifest(existingManifest);
      console.log(
        JSON.stringify(
          {
            target,
            status: 'resumed-and-applied',
            assignments: assignments.length,
            backupDir: existingManifest.backupDir,
          },
          null,
          2,
        ),
      );
    }
  } else {
    const { assignments, groupByCode } = await readState();
    const counts = assignments.reduce<Record<string, number>>((result, item) => {
      result[item.groupCode] = (result[item.groupCode] ?? 0) + 1;
      return result;
    }, {});
    console.log(
      JSON.stringify(
        {
          target,
          mode: apply ? 'apply' : 'dry-run',
          assignments: counts,
          totalSkus: assignments.length,
          existingExtraSkuPreserved: assignments.some((assignment) => assignment.sku === 'NX-3117793-V001'),
          ratesChanged: 0,
          ordersChanged: 0,
        },
        null,
        2,
      ),
    );
    if (!apply) {
      console.log('Dry run only. No database writes performed.');
    } else {
      const admin = await User.findOne({ role: 'ADMIN', isActive: true }).select('_id').exec();
      if (!admin) throw new Error('An active ADMIN is required.');
      await mkdir(localRoot, { recursive: true });
      const backupResult = await backup();
      const manifest: Manifest = {
        schemaVersion: 1,
        target,
        startedAt: new Date().toISOString(),
        backupDir: backupResult.directory,
        assignments,
      };
      await saveManifest(manifest);
      console.log(JSON.stringify({ backupDir: backupResult.directory, sha256: backupResult.sha256 }));

      for (const assignment of assignments) {
        const group = groupByCode.get(assignment.groupCode);
        if (!group) throw new Error(`Missing shipping group ${assignment.groupCode}.`);
        const current = await Variant.findById(assignment.variantId).select('shippingGroupId').lean().exec();
        if (!current) throw new Error(`SKU ${assignment.sku} disappeared.`);
        if (current.shippingGroupId && String(current.shippingGroupId) !== String(group._id)) {
          throw new Error(`SKU ${assignment.sku} was assigned to a different group during apply.`);
        }
        if (!current.shippingGroupId)
          await updateVariant(assignment.variantId, { shippingGroupId: String(group._id) });
      }
      manifest.completedAt = new Date().toISOString();
      await saveManifest(manifest);
      console.log(
        JSON.stringify(
          {
            target,
            status: 'applied',
            assigned: assignments.length,
            assignments: counts,
            ratesChanged: 0,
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
