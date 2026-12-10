import { createHash } from 'node:crypto';
import { assertLegacyUnpricedReceiptSeedAllowed } from './legacy-inventory-seed-guard.js';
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
import User from '../models/User.js';
import Variant from '../models/Variant.js';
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

type VariantRecord = { _id: Types.ObjectId; sku: string; isActive: boolean; isArchived: boolean };
type BalanceRecord = {
  _id: Types.ObjectId;
  variantId: Types.ObjectId;
  onHand: bigint;
  reserved: bigint;
  openingStatus: 'OPENING_PENDING' | 'OPENING_RECORDED';
};
type VoucherIds = { posted: string[]; draft: string[] };
type SeedManifest = {
  schemaVersion: 1;
  target: string;
  startedAt: string;
  completedAt?: string;
  backupDir: string;
  existingOpeningId: string;
  created: {
    openingId?: string;
    receipts: VoucherIds;
    issues: VoucherIds;
    adjustments: VoucherIds;
  };
};

dotenv.config();

const apply = process.argv.includes('--apply');
const cliFlags = process.argv.slice(2).filter((arg) => arg.startsWith('--'));
if (cliFlags.some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
if (apply && process.env.APPLY_LOCAL_INVENTORY_DISPLAY_DATA !== 'YES') {
  throw new Error('Set APPLY_LOCAL_INVENTORY_DISPLAY_DATA=YES to confirm local inventory writes.');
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
  ? join(process.env.LOCALAPPDATA, 'Webselling', 'LocalInventoryDisplay')
  : join(homedir(), 'AppData', 'Local', 'Webselling', 'LocalInventoryDisplay');
const manifestPath = join(localRoot, 'manifest.json');

function quantityForOpening(index: number): string {
  if (index % 13 === 0) return '0';
  if (index % 7 === 0) return '2';
  return String(6 + (index % 7));
}

function positiveLines(variants: VariantRecord[], quantities: Map<string, string>, count: number) {
  const eligible = variants.filter((variant) => BigInt(quantities.get(String(variant._id)) ?? '0') >= 5n);
  if (eligible.length < count)
    throw new Error('Not enough positive opening balances to build the requested vouchers.');
  return eligible.slice(0, count);
}

function saveVoucherIds(manifest: SeedManifest): Promise<void> {
  return writeFile(manifestPath, JSON.stringify(manifest, null, 2), { flag: 'w' });
}

async function readManifest(): Promise<SeedManifest | null> {
  try {
    return JSON.parse(await readFile(manifestPath, 'utf8')) as SeedManifest;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
}

async function verifyBaseline(): Promise<{
  variants: VariantRecord[];
  balances: BalanceRecord[];
  existingOpeningId: string;
}> {
  const [variantRows, balanceRows, receipts, issues, adjustments, movements, reservations, orders] =
    await Promise.all([
      Variant.find().select('sku isActive isArchived').lean<VariantRecord[]>().exec(),
      InventoryBalance.find()
        .select('variantId onHand reserved openingStatus')
        .lean<BalanceRecord[]>()
        .exec(),
      InventoryReceipt.find().lean().exec(),
      InventoryIssue.find().lean().exec(),
      InventoryAdjustment.find().lean().exec(),
      InventoryMovement.find().lean().exec(),
      InventoryReservation.countDocuments().exec(),
      Order.countDocuments().exec(),
    ]);
  const variants = variantRows
    .filter((variant) => variant.isActive && !variant.isArchived)
    .sort((a, b) => a.sku.localeCompare(b.sku));
  const byVariant = new Map(variants.map((variant) => [String(variant._id), variant]));
  if (variants.length !== 30 || variantRows.length !== 30 || balanceRows.length !== 30) {
    throw new Error(
      `Expected exactly 30 active variants/balances; got ${variants.length}/${balanceRows.length}.`,
    );
  }
  if (balanceRows.some((balance) => !byVariant.has(String(balance.variantId)))) {
    throw new Error('A balance does not correspond to the active catalog variants.');
  }
  const recorded = balanceRows.filter((balance) => balance.openingStatus === 'OPENING_RECORDED');
  const pending = balanceRows.filter((balance) => balance.openingStatus === 'OPENING_PENDING');
  if (
    recorded.length !== 1 ||
    pending.length !== 29 ||
    BigInt(recorded[0]!.onHand) !== 13n ||
    BigInt(recorded[0]!.reserved) !== 0n ||
    recorded[0]!.variantId.toString() !==
      String(variants.find((variant) => variant.sku === 'NX-3102657-01')?._id)
  )
    throw new Error('Inventory baseline changed; refusing to overwrite any existing counts.');

  const openings = receipts.filter(
    (receipt) => receipt.kind === 'OPENING_BALANCE' && receipt.status === 'POSTED',
  );
  const opening = openings[0] as
    { _id: Types.ObjectId; lines: Array<{ skuSnapshot: string; quantity: bigint }> } | undefined;
  if (
    receipts.length !== 1 ||
    openings.length !== 1 ||
    opening?.lines.length !== 1 ||
    opening.lines[0]?.skuSnapshot !== 'NX-3102657-01' ||
    BigInt(opening.lines[0]?.quantity ?? 0) !== 13n ||
    issues.length !== 0 ||
    adjustments.length !== 0 ||
    movements.length !== 1 ||
    reservations !== 0 ||
    orders !== 0
  )
    throw new Error(
      'Existing inventory vouchers/movements or order activity differ from the reviewed baseline.',
    );
  return { variants, balances: balanceRows, existingOpeningId: String(opening._id) };
}

async function createBackup(): Promise<{ backupDir: string; sha256: string }> {
  const backupRoot = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'Webselling', 'Backups')
    : join(homedir(), 'AppData', 'Local', 'Webselling', 'Backups');
  const backupDir = join(
    backupRoot,
    `furniture_dev-inventory-display-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  );
  await mkdir(backupDir, { recursive: true });
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is unavailable.');
  const payload = {
    target,
    capturedAt: new Date().toISOString(),
    collections: {
      inventorybalances: await db.collection('inventorybalances').find({}).toArray(),
      inventoryreceipts: await db.collection('inventoryreceipts').find({}).toArray(),
      inventoryissues: await db.collection('inventoryissues').find({}).toArray(),
      inventoryadjustments: await db.collection('inventoryadjustments').find({}).toArray(),
      inventorymovements: await db.collection('inventorymovements').find({}).toArray(),
    },
  };
  const content = EJSON.stringify(payload, { relaxed: false }, 2);
  const sha256 = createHash('sha256').update(content).digest('hex');
  await writeFile(join(backupDir, 'inventory-before.ejson'), content, { flag: 'wx' });
  await writeFile(join(backupDir, 'inventory-before.sha256'), `${sha256}  inventory-before.ejson\n`, {
    flag: 'wx',
  });
  return { backupDir, sha256 };
}

async function createPostables(
  variants: VariantRecord[],
  admin: { id: Types.ObjectId; role: 'ADMIN' },
  manifest: SeedManifest,
) {
  const openingQuantities = new Map<string, string>();
  variants.forEach((variant, index) => openingQuantities.set(String(variant._id), quantityForOpening(index)));
  const pending = variants.filter((variant) => variant.sku !== 'NX-3102657-01');
  const openingPlan = pending.map((variant) => ({
    variantId: String(variant._id),
    quantity: openingQuantities.get(String(variant._id))!,
    countSource: 'Kiểm kê đầu kỳ',
    note: 'Số lượng ghi nhận ban đầu',
  }));

  if (!manifest.created.openingId) {
    const opening = await createOpeningBalance(
      {
        receivedAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        note: 'Kiểm kê tồn đầu kỳ',
        lines: openingPlan,
      },
      admin,
    );
    manifest.created.openingId = opening.id;
    await saveVoucherIds(manifest);
  }
  await postOpeningBalance(manifest.created.openingId, admin);

  const eligible = positiveLines(variants, openingQuantities, 15);
  const now = Date.now();
  const receiptPlans = [
    {
      key: 'receipt-posted-1',
      status: 'POSTED',
      daysAgo: 12,
      lines: eligible.slice(0, 4).map((variant, i) => ({ variant, quantity: String([2, 1, 3, 2][i]!) })),
    },
    {
      key: 'receipt-posted-2',
      status: 'POSTED',
      daysAgo: 5,
      lines: eligible.slice(4, 8).map((variant, i) => ({ variant, quantity: String([1, 2, 1, 3][i]!) })),
    },
    {
      key: 'receipt-draft',
      status: 'DRAFT',
      daysAgo: 0,
      lines: eligible.slice(8, 10).map((variant) => ({ variant, quantity: '2' })),
    },
  ] as const;
  for (const plan of receiptPlans) {
    const ids = plan.status === 'POSTED' ? manifest.created.receipts.posted : manifest.created.receipts.draft;
    const index = plan.status === 'POSTED' ? (plan.key === 'receipt-posted-1' ? 0 : 1) : 0;
    if (ids[index]) continue;
    const voucher = await createReceipt(
      {
        receivedAt: new Date(now - plan.daysAgo * 86_400_000).toISOString(),
        note: plan.key === 'receipt-draft' ? 'Phiếu nhập bổ sung' : 'Nhập hàng bổ sung',
        lines: plan.lines.map(({ variant, quantity }) => ({
          variantId: String(variant._id),
          quantity,
          note: 'Bổ sung hàng',
        })),
      },
      admin,
    );
    ids[index] = voucher.id;
    await saveVoucherIds(manifest);
    if (plan.status === 'POSTED') await postReceipt(voucher.id, admin);
  }

  const issuePlans = [
    {
      key: 'issue-posted-1',
      status: 'POSTED',
      daysAgo: 9,
      lines: eligible.slice(0, 3).map((variant) => ({ variant, quantity: '1' })),
    },
    {
      key: 'issue-posted-2',
      status: 'POSTED',
      daysAgo: 3,
      lines: eligible.slice(4, 7).map((variant) => ({ variant, quantity: '1' })),
    },
    {
      key: 'issue-draft',
      status: 'DRAFT',
      daysAgo: 0,
      lines: eligible.slice(10, 12).map((variant) => ({ variant, quantity: '1' })),
    },
  ] as const;
  for (const plan of issuePlans) {
    const ids = plan.status === 'POSTED' ? manifest.created.issues.posted : manifest.created.issues.draft;
    const index = plan.status === 'POSTED' ? (plan.key === 'issue-posted-1' ? 0 : 1) : 0;
    if (ids[index]) continue;
    const voucher = await createIssue(
      {
        issuedAt: new Date(now - plan.daysAgo * 86_400_000).toISOString(),
        note: plan.status === 'DRAFT' ? 'Phiếu xuất nội bộ' : 'Xuất hàng nội bộ',
        lines: plan.lines.map(({ variant, quantity }) => ({
          variantId: String(variant._id),
          quantity,
          note: 'Xuất hàng theo yêu cầu',
        })),
      },
      admin,
    );
    ids[index] = voucher.id;
    await saveVoucherIds(manifest);
    if (plan.status === 'POSTED') await postIssue(voucher.id, admin);
  }

  const adjustmentPlans = [
    {
      key: 'adjustment-increase',
      status: 'POSTED',
      reason: 'Cập nhật theo kết quả đối chiếu kho',
      variant: eligible[12]!,
      quantity: '1',
      direction: 'INCREASE',
    },
    {
      key: 'adjustment-decrease',
      status: 'POSTED',
      reason: 'Chênh lệch sau khi kiểm tra số lượng',
      variant: eligible[13]!,
      quantity: '1',
      direction: 'DECREASE',
    },
    {
      key: 'adjustment-draft',
      status: 'DRAFT',
      reason: 'Đối chiếu số lượng tại khu trưng bày',
      variant: eligible[14]!,
      quantity: '1',
      direction: 'INCREASE',
    },
  ] as const;
  for (const plan of adjustmentPlans) {
    const ids =
      plan.status === 'POSTED' ? manifest.created.adjustments.posted : manifest.created.adjustments.draft;
    const index = plan.status === 'POSTED' ? (plan.key === 'adjustment-increase' ? 0 : 1) : 0;
    if (ids[index]) continue;
    const voucher = await createAdjustment(
      {
        kind: 'COUNT_ADJUSTMENT',
        reason: plan.reason,
        lines: [{ variantId: String(plan.variant._id), quantity: plan.quantity, direction: plan.direction }],
      },
      admin,
    );
    ids[index] = voucher.id;
    await saveVoucherIds(manifest);
    if (plan.status === 'POSTED') await postAdjustment(voucher.id, admin);
  }
}

assertLegacyUnpricedReceiptSeedAllowed(uri);
await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
try {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true)
    throw new Error('Expected writable rs0 primary.');
  const readiness = await initializeInventoryReadinessForDemoSeed();
  if (!readiness.indexesReady || !readiness.transactionsSupported)
    throw new Error('Inventory transaction readiness is unavailable.');

  const existingManifest = await readManifest();
  if (existingManifest) {
    if (existingManifest.schemaVersion !== 1 || existingManifest.target !== target)
      throw new Error('Existing local inventory manifest does not match this target.');
    if (!apply) {
      console.log(
        JSON.stringify(
          { target, mode: 'dry-run', state: 'manifest-exists', created: existingManifest.created },
          null,
          2,
        ),
      );
    } else if (existingManifest.completedAt) {
      console.log(
        JSON.stringify(
          {
            target,
            status: 'already-applied',
            created: existingManifest.created,
            backupDir: existingManifest.backupDir,
          },
          null,
          2,
        ),
      );
    } else {
      throw new Error(
        'An incomplete manifest exists. Inspect its IDs and backup before resuming; no automatic duplicate writes were attempted.',
      );
    }
  } else {
    const baseline = await verifyBaseline();
    const pending = baseline.balances.filter((balance) => balance.openingStatus === 'OPENING_PENDING');
    const plan = {
      roots: 30,
      preserveExistingOpening: { sku: 'NX-3102657-01', onHand: 13 },
      openingLinesToCreate: pending.length,
      postedReceipts: 2,
      draftReceipts: 1,
      postedIssues: 2,
      draftIssues: 1,
      postedAdjustments: 2,
      draftAdjustments: 1,
      labelsOnUi: false,
      ordersOrReservations: 0,
    };
    console.log(JSON.stringify({ target, mode: apply ? 'apply' : 'dry-run', plan }, null, 2));

    if (!apply) {
      console.log('Dry run only. No database writes performed.');
    } else {
      await mkdir(localRoot, { recursive: true });
      const backup = await createBackup();
      const admin = await User.findOne({ role: 'ADMIN', isActive: true }).select('_id').exec();
      if (!admin) throw new Error('An active ADMIN is required for opening and adjustment records.');
      const manifest: SeedManifest = {
        schemaVersion: 1,
        target,
        startedAt: new Date().toISOString(),
        backupDir: backup.backupDir,
        existingOpeningId: baseline.existingOpeningId,
        created: {
          receipts: { posted: [], draft: [] },
          issues: { posted: [], draft: [] },
          adjustments: { posted: [], draft: [] },
        },
      };
      await saveVoucherIds(manifest);
      console.log(JSON.stringify({ backupDir: backup.backupDir, sha256: backup.sha256 }));
      await createPostables(baseline.variants, { id: admin._id, role: 'ADMIN' }, manifest);
      manifest.completedAt = new Date().toISOString();
      await saveVoucherIds(manifest);
      console.log(
        JSON.stringify(
          {
            target,
            status: 'applied',
            created: manifest.created,
            preservedOpeningId: manifest.existingOpeningId,
            backupDir: backup.backupDir,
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
