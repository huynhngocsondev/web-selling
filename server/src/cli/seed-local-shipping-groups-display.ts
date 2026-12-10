import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { EJSON } from 'bson';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import Order from '../models/Order.js';
import { initializeOrderReadiness, assertOrderTransactionReady } from '../orders/readiness.js';
import { advanceShippingConfigFence } from '../shipping/shipping-fence.js';

type GroupPlan = {
  code: string;
  name: string;
  description: string;
  perUnitSurchargeVnd: bigint;
  isActive: true;
  demoOnly: true;
};
type Manifest = {
  schemaVersion: 1;
  target: string;
  startedAt: string;
  completedAt?: string;
  backupDir: string;
  groupIds: string[];
};

dotenv.config();

const apply = process.argv.includes('--apply');
const cliFlags = process.argv.slice(2).filter((arg) => arg.startsWith('--'));
if (cliFlags.some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
if (apply && process.env.APPLY_LOCAL_SHIPPING_GROUP_DATA !== 'YES') {
  throw new Error('Set APPLY_LOCAL_SHIPPING_GROUP_DATA=YES to confirm local shipping group writes.');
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
const manifestPath = join(localRoot, 'manifest.json');
const plan: GroupPlan[] = [
  {
    code: 'local-demo-compact',
    name: 'Hàng nhỏ gọn',
    description: 'Dữ liệu minh họa local; phụ phí chưa phải mức phí kinh doanh.',
    perUnitSurchargeVnd: 5_000n,
    isActive: true,
    demoOnly: true,
  },
  {
    code: 'local-demo-standard',
    name: 'Nội thất tiêu chuẩn',
    description: 'Dữ liệu minh họa local; phụ phí chưa phải mức phí kinh doanh.',
    perUnitSurchargeVnd: 15_000n,
    isActive: true,
    demoOnly: true,
  },
  {
    code: 'local-demo-bulky',
    name: 'Nội thất cồng kềnh',
    description: 'Dữ liệu minh họa local; phụ phí chưa phải mức phí kinh doanh.',
    perUnitSurchargeVnd: 30_000n,
    isActive: true,
    demoOnly: true,
  },
];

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
    `furniture_dev-shipping-groups-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  );
  await mkdir(directory, { recursive: true });
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is unavailable.');
  const collections = Object.fromEntries(
    await Promise.all(
      ['shippinggroups', 'shippingrates', 'shippingconfigfences'].map(async (name) => [
        name,
        await db.collection(name).find({}).toArray(),
      ]),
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
  const [groups, rates, variants, orderCount] = await Promise.all([
    ShippingGroup.countDocuments().exec(),
    ShippingRate.countDocuments().exec(),
    Variant.find().select('shippingGroupId').lean().exec(),
    Order.countDocuments().exec(),
  ]);
  const assigned = variants.filter((variant) => variant.shippingGroupId != null).length;
  if (
    groups !== 0 ||
    rates !== 0 ||
    ![70, 71].includes(variants.length) ||
    assigned !== 0 ||
    orderCount !== 0
  ) {
    throw new Error(
      `Shipping baseline changed; refusing writes (groups=${groups}, rates=${rates}, variants=${variants.length}, assigned=${assigned}, orders=${orderCount}).`,
    );
  }
  return { groups, rates, variants: variants.length, assigned, orders: orderCount };
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 8_000 });
try {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true)
    throw new Error('Expected writable rs0 primary.');
  const readiness = await initializeOrderReadiness();
  assertOrderTransactionReady(readiness);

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
            groupIds: existingManifest.groupIds,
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
    console.log(
      JSON.stringify(
        {
          target,
          mode: apply ? 'apply' : 'dry-run',
          baseline,
          plannedGroups: plan.map((group) => ({
            code: group.code,
            name: group.name,
            perUnitSurchargeVnd: group.perUnitSurchargeVnd.toString(),
            active: group.isActive,
            demoOnly: group.demoOnly,
          })),
          variantAssignmentsChanged: 0,
          shippingRatesChanged: 0,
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
        groupIds: [],
      };
      await saveManifest(manifest);
      console.log(JSON.stringify({ backupDir: backupResult.directory, sha256: backupResult.sha256 }));

      for (const item of plan) {
        const groupId = new Types.ObjectId();
        await mongoose.connection.transaction(async (session) => {
          await ShippingGroup.create(
            [
              {
                _id: groupId,
                ...item,
                revision: 0,
                createdBy: admin._id,
                updatedBy: admin._id,
              },
            ],
            { session },
          );
          await advanceShippingConfigFence(`shipping-group:${groupId}`, session);
        });
        manifest.groupIds.push(String(groupId));
        await saveManifest(manifest);
      }

      manifest.completedAt = new Date().toISOString();
      await saveManifest(manifest);
      console.log(
        JSON.stringify(
          {
            target,
            status: 'applied',
            groupsCreated: manifest.groupIds.length,
            groupIds: manifest.groupIds,
            variantAssignmentsChanged: 0,
            shippingRatesChanged: 0,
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
