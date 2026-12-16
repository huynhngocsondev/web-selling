import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import dotenv from 'dotenv';
import { EJSON } from 'bson';
import mongoose, { Types } from 'mongoose';
import User from '../models/User.js';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Variant from '../models/Variant.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import InventoryIssue from '../models/InventoryIssue.js';
import InventoryAdjustment from '../models/InventoryAdjustment.js';
import Cart from '../models/Cart.js';
import { registerCustomer } from '../auth/account-service.js';
import { createStaffAccount, setManagedAccountStatus } from '../auth/admin-account-service.js';
import { initializeAuthIndexes } from '../auth/readiness.js';
import {
  createCategory,
  createProduct,
  createVariant,
  updateProduct,
  updateVariant,
} from '../catalog/catalog-service.js';
import { initializeCatalogReadiness } from '../catalog/readiness.js';
import {
  cancelAdjustment,
  cancelIssue,
  cancelReceipt,
  createAdjustment,
  createIssue,
  createOpeningBalance,
  createReceipt,
  postAdjustment,
  postIssue,
  postOpeningBalance,
  postReceipt,
} from '../inventory/inventory-service.js';
import { getCustomerCart, putCustomerCartItem } from '../cart/cart-service.js';
import { assertLegacyUnpricedReceiptSeedAllowed } from './legacy-inventory-seed-guard.js';
import { initializeCartReadiness } from '../cart/readiness.js';
import { initializeInventoryReadinessForDemoSeed } from '../inventory/readiness.js';
import {
  demoBundleKey,
  demoCategories,
  demoCarts,
  demoCustomers,
  demoIssues,
  demoMarker,
  demoProducts,
  demoProductImage,
  demoReceipts,
  demoStaff,
  variantSku,
  type DemoCategorySpec,
  type DemoProductSpec,
  type DemoVoucherSpec,
} from './demo-seed-data.js';

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const repositoryDirectory = resolve(serverDirectory, '..');
const demoDirectory = join(serverDirectory, '.demo-seed');
const manifestPath = join(demoDirectory, 'manifest.json');
const credentialsPath = join(demoDirectory, 'credentials.local.json');
const manifestVersion = 1;
const businessCollections = [
  'users',
  'sessions',
  'categories',
  'products',
  'variants',
  'inventorybalances',
  'inventoryreceipts',
  'inventoryissues',
  'inventorymovements',
  'inventoryadjustments',
  'carts',
  'orders',
  'payments',
  'refundcases',
] as const;

type Counts = Record<(typeof businessCollections)[number], number>;
type Signature = Record<string, unknown>;

interface Manifest {
  schemaVersion: number;
  bundleKey: string;
  createdAt: string;
  updatedAt: string;
  progress?: string;
  lastFailure?: string;
  baselineCounts: Counts;
  backupPath: string;
  entities: {
    users: Record<
      string,
      {
        id: string;
        email: string;
        role: 'CUSTOMER' | 'STAFF';
        expectedActive: boolean;
        statusFinalized: boolean;
        createdBySeed: boolean;
      }
    >;
    categories: Record<string, { id: string; signature: Signature }>;
    products: Record<
      string,
      { id: string; signature: Signature; initialSignature: Signature; statusFinalized: boolean }
    >;
    variants: Record<string, { id: string; signature: Signature; statusFinalized: boolean }>;
    openingBalance?: { id: string; signature: Signature; targetStatus: string };
    receipts: Record<string, { id: string; signature: Signature; targetStatus: string }>;
    issues: Record<string, { id: string; signature: Signature; targetStatus: string }>;
    adjustments: Record<
      string,
      {
        id: string;
        signature: Signature;
        targetStatus: string;
        sourceVoucherId?: string;
        sourceLineId?: string;
      }
    >;
    carts: Record<
      string,
      {
        id: string;
        userId: string;
        lines: Array<{ sku: string; variantId: string; quantity: string }>;
        seeded: boolean;
      }
    >;
  };
  skipped: string[];
}

interface DemoCredentials {
  schemaVersion: 1;
  bundleKey: string;
  generatedAt: string;
  accounts: Record<string, { email: string; password: string; role: 'CUSTOMER' | 'STAFF' }>;
}

interface DbTarget {
  uri: string;
  database: string;
}

const indexModels = [
  User,
  Category,
  Product,
  Variant,
  InventoryBalance,
  InventoryMovement,
  InventoryReceipt,
  InventoryIssue,
  InventoryAdjustment,
  Cart,
];

function requireSingleMode(args: string[]): 'dry-run' | 'apply' {
  const modes = args.filter(
    (arg): arg is '--dry-run' | '--apply' => arg === '--dry-run' || arg === '--apply',
  );
  if (modes.length !== 1 || args.some((arg) => arg !== '--dry-run' && arg !== '--apply')) {
    throw new Error('Usage: npm run demo:seed --workspace=server -- --dry-run | --apply');
  }
  return modes[0] === '--dry-run' ? 'dry-run' : 'apply';
}

function readDevTarget(envFile: Record<string, string>): DbTarget {
  const uri = envFile.MONGODB_URI?.trim();
  if (!uri) throw new Error('server/.env không có MONGODB_URI; dừng trước mọi thao tác.');
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('MONGODB_URI trong server/.env không hợp lệ.');
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (
    parsed.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1'].includes(parsed.hostname) ||
    parsed.port !== '27017' ||
    database !== 'furniture_dev' ||
    parsed.searchParams.get('replicaSet') !== 'rs0'
  ) {
    throw new Error('Từ chối chạy: server/.env phải trỏ tới loopback furniture_dev trên rs0 hiện có.');
  }
  return { uri, database };
}

async function verifyWritablePrimary(expectedDatabase: string) {
  const connection = mongoose.connection;
  if (connection.readyState !== 1 || connection.name !== expectedDatabase || !connection.db) {
    throw new Error('MongoDB connection không ở đúng furniture_dev; dừng seed.');
  }
  const hello = await connection.db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true) {
    throw new Error('MongoDB hiện không phải rs0 PRIMARY; dừng seed.');
  }
  const status = await connection.db.admin().command({ replSetGetStatus: 1 });
  const self = (
    status.members as Array<{ self?: boolean; stateStr?: string; health?: number }> | undefined
  )?.find((member) => member.self === true);
  if (status.set !== 'rs0' || self?.stateStr !== 'PRIMARY' || self.health !== 1) {
    throw new Error('Replica set không xác nhận node này là PRIMARY khỏe mạnh; dừng seed.');
  }
  return { setName: hello.setName as string, state: self.stateStr, health: self.health };
}

function stable(value: unknown): unknown {
  if (value instanceof Types.ObjectId) return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Map) return stable(Object.fromEntries(value.entries()));
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, stable(item)]),
    );
  }
  return value;
}

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(stable(left)) === JSON.stringify(stable(right));
}

async function verifyRequiredIndexes(): Promise<Array<{ collection: string; missing: string[] }>> {
  const problems: Array<{ collection: string; missing: string[] }> = [];
  for (const model of indexModels) {
    let actual: Array<Record<string, unknown>> = [];
    try {
      actual = (await model.collection.listIndexes().toArray()) as unknown as Array<Record<string, unknown>>;
    } catch (error) {
      if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 26) throw error;
    }
    const missing: string[] = [];
    for (const [key, options] of model.schema.indexes()) {
      const found = actual.find((candidate) => {
        if (!same(candidate.key, key)) return false;
        if (options.unique === true && candidate.unique !== true) return false;
        if (
          options.expireAfterSeconds !== undefined &&
          candidate.expireAfterSeconds !== options.expireAfterSeconds
        )
          return false;
        if (
          options.partialFilterExpression !== undefined &&
          !same(candidate.partialFilterExpression, options.partialFilterExpression)
        )
          return false;
        return true;
      });
      if (!found) missing.push(options.name ?? JSON.stringify(key));
    }
    if (missing.length) problems.push({ collection: model.collection.name, missing });
  }
  return problems;
}

async function getCollectionCounts(): Promise<Counts> {
  const database = mongoose.connection.db;
  if (!database) throw new Error('MongoDB database handle is unavailable.');
  const names = new Set(
    (await database.listCollections({}, { nameOnly: true }).toArray()).map((collection) => collection.name),
  );
  const result = {} as Counts;
  for (const name of businessCollections) {
    result[name] = names.has(name) ? await database.collection(name).countDocuments() : 0;
  }
  return result;
}

async function findSeedMarkers() {
  const [users, categories, products, variants, receipts, issues, adjustments] = await Promise.all([
    User.countDocuments({ email: /^demo\+webselling-furniture-/i }),
    Category.countDocuments({ name: /\(Demo 2026\)$/ }),
    Product.countDocuments({ productCode: /^DEMO26-NT-/ }),
    Variant.countDocuments({ sku: /^DEMO26-NT-/ }),
    InventoryReceipt.countDocuments({ note: { $regex: `\\[demo-seed:${demoBundleKey}:` } }),
    InventoryIssue.countDocuments({ note: { $regex: `\\[demo-seed:${demoBundleKey}:` } }),
    InventoryAdjustment.countDocuments({ reason: { $regex: `\\[demo-seed:${demoBundleKey}:` } }),
  ]);
  return { users, categories, products, variants, receipts, issues, adjustments };
}

async function readManifest(): Promise<Manifest | null> {
  try {
    const parsed = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
    if (parsed.schemaVersion !== manifestVersion || parsed.bundleKey !== demoBundleKey || !parsed.entities) {
      throw new Error(
        'Local demo manifest has an unsupported version or bundle key; refusing to overwrite it.',
      );
    }
    return parsed;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
}

async function assertLocalDirectoryIsIgnored(): Promise<void> {
  const pathFromRepo = `${relative(repositoryDirectory, demoDirectory).split(sep).join('/')}/`;
  try {
    execFileSync('git', ['check-ignore', '--quiet', pathFromRepo], {
      cwd: repositoryDirectory,
      stdio: 'ignore',
    });
  } catch {
    throw new Error('server/.demo-seed/ không được Git ignore; từ chối ghi manifest/credentials.');
  }
}

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Unknown failure';
  return message
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi, '[MongoDB URI redacted]')
    .replace(
      /(password|passwordHash|sessionSecret|sessionStoreEncryptionKey)\s*[:=]\s*[^\s,;]+/gi,
      '$1=[redacted]',
    );
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolvePromise, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolvePromise());
  });
  return hash.digest('hex');
}

async function createVerifiedBackup(): Promise<string> {
  const destinationParent = 'C:\\Users\\Acer\\AppData\\Local\\WebsellingBackups\\MongoDB';
  const parentStat = await stat(destinationParent).catch(() => null);
  if (!parentStat?.isDirectory())
    throw new Error('Verified backup parent directory is missing; no database write was made.');
  const available = await statfs(destinationParent).catch(() => null);
  if (available && Number(available.bavail) * Number(available.bsize) < 100_000_000) {
    throw new Error('Backup destination has less than 100 MB free; no database write was made.');
  }
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  const backupPath = join(destinationParent, `demo-seed-pre-${stamp}`);
  if (
    await stat(backupPath)
      .then(() => true)
      .catch(() => false)
  )
    throw new Error('Backup destination already exists; refusing to overwrite it.');
  await mkdir(backupPath, { recursive: false });
  const database = mongoose.connection.db!;
  const session = await mongoose.startSession();
  let transactionStarted = false;
  let committed = false;
  try {
    await verifyWritablePrimary('furniture_dev');
    const collectionSpecs = (await database.listCollections({}, { nameOnly: false }).toArray()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const metadata = await Promise.all(
      collectionSpecs.map(async (collection) => ({
        name: collection.name,
        type: collection.type ?? 'collection',
        options: collection.options ?? {},
        indexes:
          collection.type === 'view'
            ? []
            : await database.collection(collection.name).listIndexes().toArray(),
      })),
    );
    const metadataBefore = EJSON.stringify(metadata, { relaxed: false });
    const databaseStats = await database.stats();
    const estimatedBytes = Number(databaseStats.dataSize ?? 0) + Number(databaseStats.indexSize ?? 0);
    if (
      available &&
      Number(available.bavail) * Number(available.bsize) < estimatedBytes + Math.ceil(estimatedBytes * 0.5)
    ) {
      throw new Error(
        'Backup destination does not have enough space for the furniture_dev logical snapshot.',
      );
    }

    session.startTransaction({
      readConcern: { level: 'snapshot' },
      readPreference: 'primary',
      writeConcern: { w: 'majority' },
    });
    transactionStarted = true;
    const collectionReports: Array<{
      name: string;
      type: string;
      count: number;
      file: string;
      bytes: number;
      sha256: string;
    }> = [];
    const dataDirectory = join(backupPath, 'furniture_dev');
    await mkdir(dataDirectory, { recursive: false });
    let totalDocuments = 0;
    let totalBytes = 0;
    for (const collection of collectionSpecs) {
      const fileName = `${encodeURIComponent(collection.name)}.ejsonl`;
      const filePath = join(dataDirectory, fileName);
      const documents =
        collection.type === 'view'
          ? []
          : await database.collection(collection.name).find({}, { session }).sort({ _id: 1 }).toArray();
      const content = documents.map((document) => EJSON.stringify(document, { relaxed: false })).join('\n');
      const encoded = content ? `${content}\n` : '';
      await writeFile(filePath, encoded, { flag: 'wx' });
      const actualBytes = Buffer.byteLength(encoded, 'utf8');
      const digest = await sha256File(filePath);
      const reread = await readFile(filePath, 'utf8');
      const lines = reread.split('\n').filter(Boolean);
      if (
        Buffer.byteLength(reread, 'utf8') !== actualBytes ||
        lines.length !== documents.length ||
        lines.some((line) => !EJSON.parse(line))
      ) {
        throw new Error(`Logical backup verification failed for collection ${collection.name}.`);
      }
      collectionReports.push({
        name: collection.name,
        type: collection.type ?? 'collection',
        count: documents.length,
        file: fileName,
        bytes: actualBytes,
        sha256: digest,
      });
      totalDocuments += documents.length;
      totalBytes += actualBytes;
    }
    await session.commitTransaction();
    committed = true;
    transactionStarted = false;

    const collectionSpecsAfter = (await database.listCollections({}, { nameOnly: false }).toArray()).sort(
      (a, b) => a.name.localeCompare(b.name),
    );
    const metadataAfter = await Promise.all(
      collectionSpecsAfter.map(async (collection) => ({
        name: collection.name,
        type: collection.type ?? 'collection',
        options: collection.options ?? {},
        indexes:
          collection.type === 'view'
            ? []
            : await database.collection(collection.name).listIndexes().toArray(),
      })),
    );
    if (!same(metadataBefore, EJSON.stringify(metadataAfter, { relaxed: false }))) {
      throw new Error('Collection/index metadata changed during the logical backup; refusing to seed.');
    }
    const backupManifest = {
      purpose: 'Pre-demo-seed snapshot backup of furniture_dev',
      database: 'furniture_dev',
      replicaSet: 'rs0',
      readConcern: 'snapshot',
      transactionCommittedWith: 'majority',
      createdAt: new Date().toISOString(),
      totalDocuments,
      totalBytes,
      collections: collectionReports,
      collectionMetadata: metadataAfter,
      verification:
        'Snapshot transaction committed; each EJSONL document parsed back; collection counts, byte sizes and SHA-256 digests recorded; collection/index metadata was stable during export.',
    };
    await writeFile(
      join(backupPath, 'backup-manifest.json'),
      `${JSON.stringify(backupManifest, null, 2)}\n`,
      { flag: 'wx' },
    );
    console.log(
      `Backup verified: ${backupPath} (${collectionReports.length} collections, ${totalDocuments} documents, ${totalBytes} bytes; URI/passwords redacted).`,
    );
    return backupPath;
  } catch (error) {
    if (transactionStarted && session.inTransaction())
      await session.abortTransaction().catch(() => undefined);
    await rm(backupPath, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  } finally {
    if (!committed && session.inTransaction()) await session.abortTransaction().catch(() => undefined);
    await session.endSession();
  }
}

async function persistManifest(manifest: Manifest): Promise<void> {
  manifest.updatedAt = new Date().toISOString();
  const temporaryPath = `${manifestPath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'w' });
  await rename(temporaryPath, manifestPath);
}

async function setPhase(manifest: Manifest, phase: string): Promise<void> {
  manifest.progress = phase;
  manifest.lastFailure = undefined;
  await persistManifest(manifest);
}

async function readCredentials(
  manifest: Manifest | null,
  createIfMissing: boolean,
): Promise<DemoCredentials> {
  const knownAccounts = [...demoCustomers, ...demoStaff];
  try {
    const existing = JSON.parse(await readFile(credentialsPath, 'utf8')) as DemoCredentials;
    if (existing.schemaVersion !== 1 || existing.bundleKey !== demoBundleKey || !existing.accounts) {
      throw new Error('Local credential file is not in the supported demo format; refusing to replace it.');
    }
    for (const account of knownAccounts) {
      if (manifest?.entities.users[account.key] && !existing.accounts[account.email]) {
        throw new Error(
          `Local credentials are missing a previously seeded account (${account.key}); refusing to reset its password.`,
        );
      }
      if (!existing.accounts[account.email] && createIfMissing) {
        existing.accounts[account.email] = {
          email: account.email,
          password: `${randomBytes(24).toString('base64url')}Aa1!`,
          role: account.key.startsWith('customer-') ? 'CUSTOMER' : 'STAFF',
        };
      }
    }
    if (createIfMissing) await writeCredentials(existing);
    return existing;
  } catch (error) {
    if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 'ENOENT')
      throw error;
    if (!createIfMissing) {
      return {
        schemaVersion: 1,
        bundleKey: demoBundleKey,
        generatedAt: '',
        accounts: {},
      };
    }
    if (manifest && Object.keys(manifest.entities.users).length > 0) {
      throw new Error(
        'Local credentials are missing for already seeded demo accounts; refusing to reset passwords.',
        { cause: error },
      );
    }
    const created: DemoCredentials = {
      schemaVersion: 1,
      bundleKey: demoBundleKey,
      generatedAt: new Date().toISOString(),
      accounts: {},
    };
    for (const account of knownAccounts) {
      created.accounts[account.email] = {
        email: account.email,
        password: `${randomBytes(24).toString('base64url')}Aa1!`,
        role: account.key.startsWith('customer-') ? 'CUSTOMER' : 'STAFF',
      };
    }
    await writeCredentials(created);
    return created;
  }
}

async function writeCredentials(credentials: DemoCredentials): Promise<void> {
  const temporaryPath = `${credentialsPath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(credentials, null, 2)}\n`, { flag: 'w', mode: 0o600 });
  await rename(temporaryPath, credentialsPath);
}

function newManifest(baselineCounts: Counts, backupPath: string): Manifest {
  const now = new Date().toISOString();
  return {
    schemaVersion: manifestVersion,
    bundleKey: demoBundleKey,
    createdAt: now,
    updatedAt: now,
    progress: 'prepared',
    baselineCounts,
    backupPath,
    entities: {
      users: {},
      categories: {},
      products: {},
      variants: {},
      receipts: {},
      issues: {},
      adjustments: {},
      carts: {},
    },
    skipped: [],
  };
}

function noteSkip(manifest: Manifest, message: string): void {
  if (!manifest.skipped.includes(message)) manifest.skipped.push(message);
  console.log(`Bỏ qua và giữ nguyên dữ liệu: ${message}`);
}

function markerFor(key: string): string {
  return `${demoMarker}:${key}]`;
}

function openingQuantity(sku: string): string | null {
  const pending = new Set([
    'DEMO26-NT-015-V2',
    'DEMO26-NT-018-V2',
    'DEMO26-NT-019-V1',
    'DEMO26-NT-019-V2',
    'DEMO26-NT-020-V1',
    'DEMO26-NT-020-V2',
  ]);
  if (pending.has(sku)) return null;
  const low = new Set([
    'DEMO26-NT-003-V1',
    'DEMO26-NT-009-V1',
    'DEMO26-NT-014-V1',
    'DEMO26-NT-016-V1',
    'DEMO26-NT-018-V1',
  ]);
  const zero = new Set(['DEMO26-NT-003-V2', 'DEMO26-NT-006-V2', 'DEMO26-NT-013-V2', 'DEMO26-NT-016-V2']);
  const stockWarning = new Set(['DEMO26-NT-005-V1', 'DEMO26-NT-008-V1', 'DEMO26-NT-012-V1']);
  if (zero.has(sku)) return '0';
  if (low.has(sku)) return '1';
  if (stockWarning.has(sku)) return '6';
  return '8';
}

function expectedOpeningLines() {
  return demoProducts.flatMap((product) =>
    ([1, 2] as const).flatMap((variant) => {
      const sku = variantSku(product, variant);
      const quantity = openingQuantity(sku);
      return quantity === null ? [] : [{ sku, quantity }];
    }),
  );
}

function voucherSignature(
  lines: Array<{ sku: string; quantity: string; note?: string }>,
  note: string,
  createdBy: string,
): Signature {
  return { lines: [...lines].sort((a, b) => a.sku.localeCompare(b.sku)), note, createdBy };
}

async function ensureNoOrphanedSeedData(manifest: Manifest | null): Promise<void> {
  if (manifest) return;
  const markers = await findSeedMarkers();
  if (Object.values(markers).some((count) => count > 0)) {
    throw new Error(
      `Demo marker records exist without the local manifest ${manifestPath}; refusing to duplicate or reconstruct unowned data.`,
    );
  }
}

async function verifyDemoIllustrations(): Promise<number> {
  for (const product of demoProducts) {
    const assetPath = join(repositoryDirectory, 'client', 'public', 'demo-furniture', `${product.slug}.svg`);
    const content = await readFile(assetPath, 'utf8');
    if (
      !content.includes('<svg ') ||
      content.includes('<script') ||
      /\shref\s*=\s*["']https?:/i.test(content)
    ) {
      throw new Error(
        `Demo illustration is missing/unsafe for ${product.key}; refusing to write its URL to catalog.`,
      );
    }
  }
  return demoProducts.length;
}

async function createDemoSeedLock(): Promise<() => Promise<void>> {
  await assertLocalDirectoryIsIgnored();
  await mkdir(demoDirectory, { recursive: true });
  const lockPath = join(demoDirectory, 'seed.lock');
  let handle;
  try {
    handle = await open(lockPath, 'wx', 0o600);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST') {
      let prior: { bundleKey?: string; pid?: number; startedAt?: string } | null = null;
      try {
        const parsed = JSON.parse(await readFile(lockPath, 'utf8')) as {
          bundleKey?: string;
          pid?: number;
          startedAt?: string;
        };
        prior = parsed;
      } catch {
        /* preserve an unreadable lock */
      }
      if (prior?.bundleKey !== demoBundleKey || !Number.isSafeInteger(prior.pid)) {
        throw new Error(
          'A demo seed lock exists but cannot be identified; inspect server/.demo-seed/seed.lock before resuming.',
          { cause: error },
        );
      }
      let processStillRunning = true;
      try {
        process.kill(prior.pid!, 0);
      } catch (processError) {
        processStillRunning = !(
          typeof processError === 'object' &&
          processError !== null &&
          'code' in processError &&
          processError.code === 'ESRCH'
        );
      }
      if (processStillRunning)
        throw new Error('Another demo seed process is still running; refusing parallel writes.', {
          cause: error,
        });
      await rm(lockPath);
      console.log(
        'Removed stale local demo-seed lock from a process that is no longer running; database records were not changed by this recovery step.',
      );
      handle = await open(lockPath, 'wx', 0o600);
    } else throw error;
  }
  await handle.writeFile(
    JSON.stringify({ bundleKey: demoBundleKey, pid: process.pid, startedAt: new Date().toISOString() }),
  );
  await handle.close();
  return async () => {
    await rm(lockPath, { force: true });
  };
}

function signatureForCategory(category: {
  name: string;
  parentId?: Types.ObjectId | null;
  isActive?: boolean;
}) {
  return {
    name: category.name,
    parentId: category.parentId ? String(category.parentId) : null,
    isActive: category.isActive ?? true,
  };
}

function signatureForProduct(product: {
  name: string;
  productCode: string;
  slug: string;
  categoryId: Types.ObjectId | string;
  description: string;
  images: Array<{ url: string; altText: string }>;
  businessStatus: string;
}) {
  return {
    name: product.name,
    productCode: product.productCode,
    slug: product.slug,
    categoryId: String(product.categoryId),
    description: product.description,
    images: (product.images ?? []).map((image) => ({ url: image.url, altText: image.altText })),
    businessStatus: product.businessStatus,
  };
}

function signatureForVariant(variant: {
  productId: Types.ObjectId | string;
  sku: string;
  attributes: Map<string, string> | Record<string, string>;
  priceVnd: bigint | string;
  isActive: boolean;
}) {
  return {
    productId: String(variant.productId),
    sku: variant.sku,
    attributes:
      variant.attributes instanceof Map ? Object.fromEntries(variant.attributes) : variant.attributes,
    priceVnd: String(variant.priceVnd),
    isActive: variant.isActive,
  };
}

async function ensureUser(
  spec: { key: string; email: string; displayName: string; isActive: boolean },
  role: 'CUSTOMER' | 'STAFF',
  credentials: DemoCredentials,
  manifest: Manifest,
): Promise<string | null> {
  const entry = manifest.entities.users[spec.key];
  let user = entry ? await User.findById(entry.id).select('+isInitialAdmin').exec() : null;
  if (entry && !user) {
    noteSkip(manifest, `${spec.key}: account was removed after it was seeded; it will not be recreated.`);
    await persistManifest(manifest);
    return null;
  }
  if (!user) user = await User.findOne({ email: spec.email }).select('+isInitialAdmin').exec();
  if (user) {
    if (user.email !== spec.email || user.role !== role || user.isInitialAdmin) {
      noteSkip(
        manifest,
        `${spec.key}: reserved demo email is occupied by a different identity; account was not changed.`,
      );
      await persistManifest(manifest);
      return null;
    }
    if (user.displayName !== spec.displayName && entry) {
      noteSkip(
        manifest,
        `${spec.key}: display name was edited manually; account and password were preserved.`,
      );
    }
  } else {
    const localCredential = credentials.accounts[spec.email];
    if (!localCredential)
      throw new Error(`Local credential entry missing for ${spec.key}; no password will be reset.`);
    try {
      user =
        role === 'CUSTOMER'
          ? await registerCustomer({
              email: spec.email,
              displayName: spec.displayName,
              password: localCredential.password,
            })
          : await createStaffAccount({
              email: spec.email,
              displayName: spec.displayName,
              password: localCredential.password,
              role: 'STAFF',
            });
    } catch (error) {
      const conflict = typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
      if (!conflict) throw error;
      user = await User.findOne({ email: spec.email }).select('+isInitialAdmin').exec();
      if (!user || user.role !== role || user.isInitialAdmin) throw error;
    }
    manifest.entities.users[spec.key] = {
      id: String(user._id),
      email: spec.email,
      role,
      expectedActive: true,
      statusFinalized: false,
      createdBySeed: true,
    };
    await persistManifest(manifest);
  }

  const currentEntry = manifest.entities.users[spec.key] ?? {
    id: String(user._id),
    email: spec.email,
    role,
    expectedActive: user.isActive,
    statusFinalized: false,
    createdBySeed: true,
  };
  if (!manifest.entities.users[spec.key]) {
    manifest.entities.users[spec.key] = currentEntry;
    await persistManifest(manifest);
  }
  if (currentEntry.statusFinalized && user.isActive !== currentEntry.expectedActive) {
    noteSkip(manifest, `${spec.key}: active status was edited manually; status was preserved.`);
    await persistManifest(manifest);
    return String(user._id);
  }
  if (user.isActive !== spec.isActive) {
    user = await setManagedAccountStatus(String(user._id), { isActive: spec.isActive });
  }
  manifest.entities.users[spec.key] = {
    ...currentEntry,
    id: String(user._id),
    expectedActive: user.isActive,
    statusFinalized: user.isActive === spec.isActive,
  };
  await persistManifest(manifest);
  return String(user._id);
}

async function ensureCategory(
  spec: DemoCategorySpec,
  categoryIds: Map<string, string>,
  manifest: Manifest,
): Promise<string | null> {
  const parentId = spec.parentKey ? categoryIds.get(spec.parentKey) : null;
  if (spec.parentKey && !parentId) {
    noteSkip(manifest, `${spec.key}: parent category was skipped; category left untouched.`);
    return null;
  }
  const expected = { name: spec.name, parentId, isActive: true };
  const entry = manifest.entities.categories[spec.key];
  let category = entry ? await Category.findById(entry.id).exec() : null;
  if (entry && !category) {
    noteSkip(manifest, `${spec.key}: category was removed after seed; it will not be recreated.`);
    await persistManifest(manifest);
    return null;
  }
  if (!category)
    category = await Category.findOne({
      name: spec.name,
      parentId: parentId ? new Types.ObjectId(parentId) : null,
    }).exec();
  if (category) {
    const actual = signatureForCategory(category);
    if (!same(actual, expected)) {
      noteSkip(
        manifest,
        `${spec.key}: category was changed or collides with non-demo data; it was preserved.`,
      );
      await persistManifest(manifest);
      return null;
    }
  } else {
    const created = await createCategory({ name: spec.name, parentId });
    category = await Category.findById(created.id).exec();
    if (!category) throw new Error(`Created category ${spec.key} could not be re-read.`);
  }
  const id = String(category._id);
  categoryIds.set(spec.key, id);
  manifest.entities.categories[spec.key] = { id, signature: expected };
  await persistManifest(manifest);
  return id;
}

function initialProductStatus(spec: DemoProductSpec): 'ACTIVE' | 'DISCONTINUED' {
  return spec.key === 'product-19' ? 'DISCONTINUED' : 'ACTIVE';
}

async function ensureProduct(
  spec: DemoProductSpec,
  categoryIds: Map<string, string>,
  manifest: Manifest,
): Promise<string | null> {
  const categoryId = categoryIds.get(spec.categoryKey);
  if (!categoryId) {
    noteSkip(manifest, `${spec.key}: leaf category was skipped; product and variants were not created.`);
    await persistManifest(manifest);
    return null;
  }
  const expected = {
    name: spec.name,
    productCode: spec.code,
    slug: spec.slug,
    categoryId,
    description: spec.description,
    images: demoProductImage(spec),
    businessStatus: initialProductStatus(spec),
  };
  const entry = manifest.entities.products[spec.key];
  let product = entry ? await Product.findById(entry.id).exec() : null;
  if (entry && !product) {
    noteSkip(manifest, `${spec.key}: product was removed after seed; it will not be recreated.`);
    await persistManifest(manifest);
    return null;
  }
  if (!product) {
    const byCode = await Product.findOne({ productCode: spec.code }).exec();
    const bySlug = await Product.findOne({ slug: spec.slug }).exec();
    if ((byCode && !byCode.slug) || (bySlug && bySlug.productCode !== spec.code)) {
      noteSkip(
        manifest,
        `${spec.key}: productCode/slug collides with a different catalog record; it was preserved.`,
      );
      await persistManifest(manifest);
      return null;
    }
    product = byCode ?? bySlug;
  }
  if (product) {
    let actual = signatureForProduct(product);
    const prior = entry?.signature ?? entry?.initialSignature;
    if (entry && prior) {
      const { images: actualImages, ...actualWithoutImages } = actual;
      const { images: priorImages, ...priorWithoutImages } = prior;
      const unchangedLegacyProduct =
        same(actual, prior) &&
        Array.isArray(actualImages) &&
        actualImages.length === 0 &&
        Array.isArray(priorImages) &&
        priorImages.length === 0;
      const imageUpdateCommittedBeforeManifest =
        same(actualWithoutImages, priorWithoutImages) &&
        same(actualImages, expected.images) &&
        Array.isArray(priorImages) &&
        priorImages.length === 0;
      if (unchangedLegacyProduct) {
        await updateProduct(String(product._id), { images: expected.images });
        product = await Product.findById(product._id).exec();
        if (!product) throw new Error(`Product ${spec.key} disappeared during image update.`);
        actual = signatureForProduct(product);
        entry.signature = { ...entry.signature, images: expected.images };
        entry.initialSignature = { ...entry.initialSignature, images: expected.images };
        await persistManifest(manifest);
      } else if (imageUpdateCommittedBeforeManifest) {
        entry.signature = { ...entry.signature, images: expected.images };
        entry.initialSignature = { ...entry.initialSignature, images: expected.images };
        await persistManifest(manifest);
      } else {
        if (!same(actual, prior)) {
          noteSkip(
            manifest,
            `${spec.key}: product fields/images were manually changed; they were preserved.`,
          );
          await persistManifest(manifest);
          return null;
        }
      }
    }
    if (!entry && !same(actual, expected)) {
      noteSkip(
        manifest,
        `${spec.key}: existing product fields/images do not match this demo definition; it was preserved.`,
      );
      await persistManifest(manifest);
      return null;
    }
  } else {
    const created = await createProduct(expected);
    product = await Product.findById(created.id).exec();
    if (!product) throw new Error(`Created product ${spec.key} could not be re-read.`);
  }
  const id = String(product._id);
  manifest.entities.products[spec.key] = {
    id,
    signature: entry?.signature ?? expected,
    initialSignature: entry?.initialSignature ?? expected,
    statusFinalized: entry?.statusFinalized ?? expected.businessStatus === 'DISCONTINUED',
  };
  await persistManifest(manifest);
  return id;
}

async function ensureVariant(
  productSpec: DemoProductSpec,
  index: 1 | 2,
  productId: string | null,
  manifest: Manifest,
): Promise<string | null> {
  const key = `${productSpec.key}-variant-${index}`;
  if (!productId) {
    noteSkip(manifest, `${key}: parent product was skipped; variant was not created.`);
    await persistManifest(manifest);
    return null;
  }
  const attributes = index === 1 ? productSpec.variantOne : productSpec.variantTwo;
  const expected = {
    productId,
    sku: variantSku(productSpec, index),
    attributes,
    priceVnd: (productSpec.basePriceVnd + (index === 2 ? 1_250_000n : 0n)).toString(),
    isActive: true,
  };
  const entry = manifest.entities.variants[key];
  let variant = entry ? await Variant.findById(entry.id).exec() : null;
  if (entry && !variant) {
    noteSkip(manifest, `${key}: variant was removed after seed; it will not be recreated.`);
    await persistManifest(manifest);
    return null;
  }
  if (!variant) variant = await Variant.findOne({ sku: expected.sku }).exec();
  if (variant) {
    const actual = signatureForVariant(variant);
    const prior = entry?.signature;
    if (prior ? !same(actual, prior) : !same(actual, expected)) {
      noteSkip(
        manifest,
        `${key}: SKU record was manually changed or collides with another product; it was preserved.`,
      );
      await persistManifest(manifest);
      return null;
    }
  } else {
    const created = await createVariant(productId, {
      sku: expected.sku,
      attributes: expected.attributes,
      priceVnd: expected.priceVnd,
      isActive: true,
    });
    variant = await Variant.findById(created.id).exec();
    if (!variant) throw new Error(`Created variant ${key} could not be re-read.`);
  }
  const id = String(variant._id);
  manifest.entities.variants[key] = {
    id,
    signature: entry?.signature ?? expected,
    statusFinalized: entry?.statusFinalized ?? false,
  };
  await persistManifest(manifest);
  return id;
}

async function resolveVariantId(sku: string): Promise<string> {
  const variant = await Variant.findOne({ sku }).select('_id').exec();
  if (!variant) throw new Error(`Required demo SKU is missing: ${sku}`);
  return String(variant._id);
}

async function readExistingOpening(marker: string, entryId?: string) {
  if (entryId) return InventoryReceipt.findOne({ _id: entryId, kind: 'OPENING_BALANCE' }).exec();
  const matches = await InventoryReceipt.find({
    kind: 'OPENING_BALANCE',
    note: { $regex: marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') },
  }).exec();
  if (matches.length > 1)
    throw new Error('Multiple opening vouchers have the same demo marker; refusing to continue.');
  return matches[0] ?? null;
}

function actualOpeningSignature(voucher: NonNullable<Awaited<ReturnType<typeof readExistingOpening>>>) {
  return voucherSignature(
    voucher.lines.map((line) => ({
      sku: line.skuSnapshot,
      quantity: line.quantity.toString(),
      note: line.countSource || line.note,
    })),
    voucher.note,
    String(voucher.createdBy),
  );
}

async function ensureOpeningBalance(manifest: Manifest, admin: { id: Types.ObjectId; role: 'ADMIN' }) {
  const key = 'opening-balance';
  const marker = markerFor(key);
  const linePlan = expectedOpeningLines();
  const expected = voucherSignature(
    linePlan.map((line) => ({ ...line, note: `Kiểm kê demo ${demoBundleKey}` })),
    `Tồn đầu kỳ kiểm kê bộ nội thất demo ${marker}`,
    String(admin.id),
  );
  let entry = manifest.entities.openingBalance;
  let voucher = await readExistingOpening(marker, entry?.id);
  if (entry && !voucher) {
    noteSkip(manifest, 'opening-balance: opening voucher missing; it was not recreated.');
    await persistManifest(manifest);
    return null;
  }
  if (!voucher) {
    const created = await createOpeningBalance(
      {
        receivedAt: new Date(Date.now() - 21 * 86_400_000).toISOString(),
        note: `Tồn đầu kỳ kiểm kê bộ nội thất demo ${marker}`,
        lines: await Promise.all(
          linePlan.map(async (line) => ({
            variantId: await resolveVariantId(line.sku),
            quantity: line.quantity,
            countSource: `Kiểm kê demo ${demoBundleKey}`,
            note: `Số đếm vật lý demo ${demoBundleKey}`,
          })),
        ),
      },
      admin,
    );
    voucher = await InventoryReceipt.findOne({ _id: created.id, kind: 'OPENING_BALANCE' }).exec();
    if (!voucher) throw new Error('Created opening voucher could not be re-read.');
    entry = { id: String(voucher._id), signature: expected, targetStatus: 'POSTED' };
    manifest.entities.openingBalance = entry;
    await persistManifest(manifest);
  }
  const expectedActual = actualOpeningSignature(voucher);
  if (!same(expectedActual, entry?.signature ?? expected)) {
    noteSkip(
      manifest,
      'opening-balance: voucher fields were edited; the existing voucher and balances were preserved.',
    );
    await persistManifest(manifest);
    return null;
  }
  if (!entry) {
    entry = { id: String(voucher._id), signature: expected, targetStatus: 'POSTED' };
    manifest.entities.openingBalance = entry;
    await persistManifest(manifest);
  }
  if (voucher.status === 'POSTED') return String(voucher._id);
  if (voucher.status !== 'DRAFT') {
    noteSkip(manifest, `opening-balance: status is ${voucher.status}; no replacement voucher was created.`);
    await persistManifest(manifest);
    return null;
  }
  const posted = await postOpeningBalance(String(voucher._id), admin);
  entry = { id: posted.id, signature: expected, targetStatus: 'POSTED' };
  manifest.entities.openingBalance = entry;
  await persistManifest(manifest);
  return posted.id;
}

function lineSignatureFromVoucher(voucher: {
  lines: Array<{ skuSnapshot: string; quantity: bigint; note?: string }>;
  note: string;
  createdBy: Types.ObjectId;
}) {
  return voucherSignature(
    voucher.lines.map((line) => ({
      sku: line.skuSnapshot,
      quantity: line.quantity.toString(),
      note: line.note ?? '',
    })),
    voucher.note,
    String(voucher.createdBy),
  );
}

async function ensureReceipt(
  spec: DemoVoucherSpec,
  staff: { id: Types.ObjectId; role: 'STAFF' },
  manifest: Manifest,
): Promise<string | null> {
  const marker = markerFor(spec.key);
  const note = `Phiếu nhập demo ${marker}`;
  const rowNote = `Hàng nhập thử nghiệm ${demoBundleKey}`;
  const expected = voucherSignature(
    spec.lines.map((line) => ({ ...line, note: rowNote })),
    note,
    String(staff.id),
  );
  const entry = manifest.entities.receipts[spec.key];
  let voucher = entry ? await InventoryReceipt.findOne({ _id: entry.id, kind: 'RECEIPT' }).exec() : null;
  if (entry && !voucher) {
    noteSkip(manifest, `${spec.key}: receipt was removed after seed; it will not be recreated.`);
    await persistManifest(manifest);
    return null;
  }
  if (!voucher) {
    const regex = new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const matches = await InventoryReceipt.find({ kind: 'RECEIPT', note: regex }).exec();
    if (matches.length > 1) throw new Error(`${spec.key}: duplicate marker receipts; refusing to continue.`);
    voucher = matches[0] ?? null;
  }
  if (!voucher) {
    const created = await createReceipt(
      {
        receivedAt: new Date(Date.now() - 14 * 86_400_000).toISOString(),
        note,
        lines: await Promise.all(
          spec.lines.map(async (line) => ({
            variantId: await resolveVariantId(line.sku),
            quantity: line.quantity,
            note: rowNote,
          })),
        ),
      },
      staff,
    );
    voucher = await InventoryReceipt.findOne({ _id: created.id, kind: 'RECEIPT' }).exec();
    if (!voucher) throw new Error(`${spec.key}: created receipt could not be re-read.`);
    manifest.entities.receipts[spec.key] = {
      id: String(voucher._id),
      signature: expected,
      targetStatus: spec.status,
    };
    await persistManifest(manifest);
  }
  const currentSignature = lineSignatureFromVoucher(voucher);
  const storedSignature = entry?.signature ?? expected;
  if (!same(currentSignature, storedSignature)) {
    noteSkip(
      manifest,
      `${spec.key}: receipt was edited manually; it was preserved and not posted/cancelled by the seed.`,
    );
    await persistManifest(manifest);
    return null;
  }
  if (!entry) {
    manifest.entities.receipts[spec.key] = {
      id: String(voucher._id),
      signature: expected,
      targetStatus: spec.status,
    };
    await persistManifest(manifest);
  }
  if (voucher.status === spec.status) return String(voucher._id);
  if (voucher.status !== 'DRAFT') {
    noteSkip(
      manifest,
      `${spec.key}: receipt status ${voucher.status} differs from planned ${spec.status}; it was preserved.`,
    );
    await persistManifest(manifest);
    return null;
  }
  if (spec.status === 'POSTED') await postReceipt(String(voucher._id), staff);
  else if (spec.status === 'CANCELLED')
    await cancelReceipt(String(voucher._id), staff, `Hủy phiếu demo trước ghi sổ ${marker}`, voucher.__v);
  manifest.entities.receipts[spec.key] = {
    id: String(voucher._id),
    signature: storedSignature,
    targetStatus: spec.status,
  };
  await persistManifest(manifest);
  return String(voucher._id);
}

async function ensureIssue(
  spec: DemoVoucherSpec,
  staff: { id: Types.ObjectId; role: 'STAFF' },
  manifest: Manifest,
): Promise<string | null> {
  const marker = markerFor(spec.key);
  const note = `Phiếu xuất demo ${marker}`;
  const rowNote = spec.key.includes('stock-warning')
    ? `Giảm tồn demo sau khi khách đã thêm vào giỏ ${demoBundleKey}`
    : `Giao dịch xuất thử nghiệm ${demoBundleKey}`;
  const expected = voucherSignature(
    spec.lines.map((line) => ({ ...line, note: rowNote })),
    note,
    String(staff.id),
  );
  const entry = manifest.entities.issues[spec.key];
  let voucher = entry ? await InventoryIssue.findById(entry.id).exec() : null;
  if (entry && !voucher) {
    noteSkip(manifest, `${spec.key}: issue was removed after seed; it will not be recreated.`);
    await persistManifest(manifest);
    return null;
  }
  if (!voucher) {
    const regex = new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const matches = await InventoryIssue.find({ note: regex }).exec();
    if (matches.length > 1) throw new Error(`${spec.key}: duplicate marker issues; refusing to continue.`);
    voucher = matches[0] ?? null;
  }
  if (!voucher) {
    const created = await createIssue(
      {
        issuedAt: new Date(Date.now() - 7 * 86_400_000).toISOString(),
        note,
        lines: await Promise.all(
          spec.lines.map(async (line) => ({
            variantId: await resolveVariantId(line.sku),
            quantity: line.quantity,
            note: rowNote,
          })),
        ),
      },
      staff,
    );
    voucher = await InventoryIssue.findById(created.id).exec();
    if (!voucher) throw new Error(`${spec.key}: created issue could not be re-read.`);
    manifest.entities.issues[spec.key] = {
      id: String(voucher._id),
      signature: expected,
      targetStatus: spec.status,
    };
    await persistManifest(manifest);
  }
  const currentSignature = lineSignatureFromVoucher(voucher);
  const storedSignature = entry?.signature ?? expected;
  if (!same(currentSignature, storedSignature)) {
    noteSkip(
      manifest,
      `${spec.key}: issue was edited manually; it was preserved and not posted/cancelled by the seed.`,
    );
    await persistManifest(manifest);
    return null;
  }
  if (!entry) {
    manifest.entities.issues[spec.key] = {
      id: String(voucher._id),
      signature: expected,
      targetStatus: spec.status,
    };
    await persistManifest(manifest);
  }
  if (voucher.status === spec.status) return String(voucher._id);
  if (voucher.status !== 'DRAFT') {
    noteSkip(
      manifest,
      `${spec.key}: issue status ${voucher.status} differs from planned ${spec.status}; it was preserved.`,
    );
    await persistManifest(manifest);
    return null;
  }
  if (spec.status === 'POSTED') await postIssue(String(voucher._id), staff);
  else if (spec.status === 'CANCELLED')
    await cancelIssue(String(voucher._id), staff, `Hủy phiếu demo trước ghi sổ ${marker}`, voucher.__v);
  manifest.entities.issues[spec.key] = {
    id: String(voucher._id),
    signature: storedSignature,
    targetStatus: spec.status,
  };
  await persistManifest(manifest);
  return String(voucher._id);
}

async function ensureCustomerCart(
  customerSpec: (typeof demoCustomers)[number],
  userId: string,
  manifest: Manifest,
): Promise<void> {
  const spec = demoCarts.find((cart) => cart.customerKey === customerSpec.key);
  if (!spec) throw new Error(`Cart definition missing for ${customerSpec.key}.`);
  const expectedLines = await Promise.all(
    spec.lines.map(async (line) => ({
      sku: line.sku,
      variantId: await resolveVariantId(line.sku),
      quantity: line.quantity,
    })),
  );
  const targetMap = new Map(expectedLines.map((line) => [line.variantId, line]));
  let cartDto = (await getCustomerCart(userId)).dto;
  const entry = manifest.entities.carts[customerSpec.key];
  if (entry && (entry.id !== cartDto.cartId || entry.userId !== userId)) {
    noteSkip(manifest, `${customerSpec.key}: cart ownership/id changed; current cart was preserved.`);
    await persistManifest(manifest);
    return;
  }
  const currentMap = new Map(cartDto.items.map((line) => [line.variantId, line]));
  if (entry?.seeded) {
    const unchanged =
      currentMap.size === expectedLines.length &&
      expectedLines.every((line) => {
        const current = currentMap.get(line.variantId);
        return current?.quantity === line.quantity;
      });
    if (!unchanged) {
      noteSkip(
        manifest,
        `${customerSpec.key}: cart was edited manually after seed; quantities were preserved.`,
      );
      await persistManifest(manifest);
      return;
    }
    return;
  }

  for (const current of cartDto.items) {
    const expected = targetMap.get(current.variantId);
    if (!expected || expected.quantity !== current.quantity) {
      noteSkip(
        manifest,
        `${customerSpec.key}: an unplanned or manually changed line exists; cart was preserved.`,
      );
      await persistManifest(manifest);
      return;
    }
  }

  manifest.entities.carts[customerSpec.key] = {
    id: cartDto.cartId,
    userId,
    lines: expectedLines,
    seeded: false,
  };
  await persistManifest(manifest);
  for (const line of expectedLines) {
    const existing = cartDto.items.find((item) => item.variantId === line.variantId);
    if (existing) continue;
    const result = await putCustomerCartItem(userId, {
      expectedOwner: 'CUSTOMER',
      expectedCartId: cartDto.cartId,
      expectedVersion: cartDto.version,
      variantId: line.variantId,
      quantity: line.quantity,
    });
    if (
      !result.changed &&
      !result.dto.items.some((item) => item.variantId === line.variantId && item.quantity === line.quantity)
    ) {
      throw new Error(`Cart service did not apply the expected line for ${customerSpec.key}/${line.sku}.`);
    }
    cartDto = result.dto;
    await persistManifest(manifest);
  }
  manifest.entities.carts[customerSpec.key] = {
    id: cartDto.cartId,
    userId,
    lines: expectedLines,
    seeded: true,
  };
  await persistManifest(manifest);
}

async function finalizeCatalogStatuses(manifest: Manifest): Promise<void> {
  const productSpec = demoProducts.find((item) => item.key === 'product-18')!;
  const productEntry = manifest.entities.products[productSpec.key];
  if (productEntry) {
    const product = await Product.findById(productEntry.id).exec();
    if (!product) noteSkip(manifest, `${productSpec.key}: missing; discontinued status was not applied.`);
    else {
      const current = signatureForProduct(product);
      const initial = productEntry.initialSignature;
      const final = { ...initial, businessStatus: 'DISCONTINUED' };
      if (productEntry.statusFinalized) {
        if (!same(current, productEntry.signature))
          noteSkip(
            manifest,
            `${productSpec.key}: catalog fields were edited after seed; changes were preserved.`,
          );
      } else if (same(current, initial)) {
        await updateProduct(String(product._id), { businessStatus: 'DISCONTINUED' });
        productEntry.signature = final;
        productEntry.statusFinalized = true;
        await persistManifest(manifest);
      } else if (same(current, final)) {
        productEntry.signature = final;
        productEntry.statusFinalized = true;
        await persistManifest(manifest);
      } else
        noteSkip(manifest, `${productSpec.key}: product fields were edited; not changing business status.`);
    }
  }

  const inactiveKeys = ['product-17-variant-2', 'product-20-variant-2'];
  for (const key of inactiveKeys) {
    const variantEntry = manifest.entities.variants[key];
    if (!variantEntry) {
      noteSkip(manifest, `${key}: missing; inactive state was not applied.`);
      continue;
    }
    const variant = await Variant.findById(variantEntry.id).exec();
    if (!variant) {
      noteSkip(manifest, `${key}: variant was removed; inactive state was not applied.`);
      continue;
    }
    const current = signatureForVariant(variant);
    const initial = { ...variantEntry.signature, isActive: true };
    const final = { ...variantEntry.signature, isActive: false };
    if (variantEntry.statusFinalized) {
      if (!same(current, variantEntry.signature))
        noteSkip(manifest, `${key}: variant fields were edited after seed; changes were preserved.`);
    } else if (same(current, initial)) {
      await updateVariant(String(variant._id), { isActive: false });
      variantEntry.signature = final;
      variantEntry.statusFinalized = true;
      await persistManifest(manifest);
    } else if (same(current, final)) {
      variantEntry.signature = final;
      variantEntry.statusFinalized = true;
      await persistManifest(manifest);
    } else noteSkip(manifest, `${key}: variant fields were edited; not changing active status.`);
  }
}

interface AdjustmentPlan {
  key: string;
  kind: 'COUNT_ADJUSTMENT' | 'REVERSAL';
  targetStatus: 'POSTED' | 'DRAFT' | 'CANCELLED';
  sku: string;
  quantity: string;
  direction: 'INCREASE' | 'DECREASE';
  reason: string;
  physicalGoodsConfirmed?: boolean;
}

async function ensureAdjustment(
  plan: AdjustmentPlan,
  admin: { id: Types.ObjectId; role: 'ADMIN' },
  manifest: Manifest,
  source?: { voucherId: string; lineId: string },
): Promise<string | null> {
  const marker = markerFor(plan.key);
  const reason = `${plan.reason} ${marker}`;
  const variantId = await resolveVariantId(plan.sku);
  const sourceVoucherId = plan.kind === 'REVERSAL' ? (source?.voucherId ?? null) : null;
  const sourceLineId = plan.kind === 'REVERSAL' ? (source?.lineId ?? null) : null;
  if (plan.kind === 'REVERSAL' && (!sourceVoucherId || !sourceLineId)) {
    noteSkip(manifest, `${plan.key}: source adjustment unavailable; reversal not created.`);
    await persistManifest(manifest);
    return null;
  }
  const expected = {
    kind: plan.kind,
    reason,
    sourceVoucherId,
    sourceLineId,
    createdBy: String(admin.id),
    lines: [
      {
        variantId,
        sku: plan.sku,
        quantity: plan.quantity,
        direction: plan.direction,
        physicalGoodsConfirmed: plan.physicalGoodsConfirmed === true,
      },
    ],
  };
  const entry = manifest.entities.adjustments[plan.key];
  let adjustment = entry ? await InventoryAdjustment.findById(entry.id).exec() : null;
  if (entry && !adjustment) {
    noteSkip(manifest, `${plan.key}: adjustment was removed after seed; it will not be recreated.`);
    await persistManifest(manifest);
    return null;
  }
  if (!adjustment) {
    const regex = new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const matches = await InventoryAdjustment.find({ reason: regex }).exec();
    if (matches.length > 1)
      throw new Error(`${plan.key}: duplicate marker adjustments; refusing to continue.`);
    adjustment = matches[0] ?? null;
  }
  if (!adjustment) {
    const created = await createAdjustment(
      {
        kind: plan.kind,
        reason,
        sourceVoucherId,
        sourceLineId,
        lines: [
          {
            variantId,
            quantity: plan.quantity,
            direction: plan.direction,
            physicalGoodsConfirmed: plan.physicalGoodsConfirmed === true,
          },
        ],
      },
      admin,
    );
    adjustment = await InventoryAdjustment.findById(created.id).exec();
    if (!adjustment) throw new Error(`${plan.key}: created adjustment could not be re-read.`);
    manifest.entities.adjustments[plan.key] = {
      id: String(adjustment._id),
      signature: expected,
      targetStatus: plan.targetStatus,
      sourceVoucherId: sourceVoucherId ?? undefined,
      sourceLineId: sourceLineId ?? undefined,
    };
    await persistManifest(manifest);
  }
  const actual = {
    kind: adjustment.kind,
    reason: adjustment.reason,
    sourceVoucherId: adjustment.sourceVoucherId ? String(adjustment.sourceVoucherId) : null,
    sourceLineId: adjustment.sourceLineId ? String(adjustment.sourceLineId) : null,
    createdBy: String(adjustment.createdBy),
    lines: adjustment.lines.map((line) => ({
      variantId: String(line.variantId),
      sku: line.skuSnapshot,
      quantity: line.quantity.toString(),
      direction: line.direction,
      physicalGoodsConfirmed: line.physicalGoodsConfirmed,
    })),
  };
  const stored = entry?.signature ?? expected;
  if (!same(actual, stored)) {
    noteSkip(manifest, `${plan.key}: adjustment fields were edited manually; they were preserved.`);
    await persistManifest(manifest);
    return null;
  }
  if (!entry) {
    manifest.entities.adjustments[plan.key] = {
      id: String(adjustment._id),
      signature: expected,
      targetStatus: plan.targetStatus,
      sourceVoucherId: sourceVoucherId ?? undefined,
      sourceLineId: sourceLineId ?? undefined,
    };
    await persistManifest(manifest);
  }
  if (adjustment.status === plan.targetStatus) return String(adjustment._id);
  if (adjustment.status !== 'DRAFT') {
    noteSkip(
      manifest,
      `${plan.key}: adjustment status ${adjustment.status} differs from plan; it was preserved.`,
    );
    await persistManifest(manifest);
    return null;
  }
  if (plan.targetStatus === 'POSTED') await postAdjustment(String(adjustment._id), admin);
  else if (plan.targetStatus === 'CANCELLED')
    await cancelAdjustment(
      String(adjustment._id),
      admin,
      `Hủy phiếu demo trước ghi sổ ${marker}`,
      adjustment.__v,
    );
  manifest.entities.adjustments[plan.key] = {
    id: String(adjustment._id),
    signature: stored,
    targetStatus: plan.targetStatus,
    sourceVoucherId: sourceVoucherId ?? undefined,
    sourceLineId: sourceLineId ?? undefined,
  };
  await persistManifest(manifest);
  return String(adjustment._id);
}

async function captureNonDemoBalances(demoVariantIds: Set<string>) {
  const all = await InventoryBalance.find().lean().exec();
  return stable(
    all
      .filter((balance) => !demoVariantIds.has(String(balance.variantId)))
      .map((balance) => ({
        id: String(balance._id),
        variantId: String(balance.variantId),
        onHand: balance.onHand,
        reserved: balance.reserved,
        openingStatus: balance.openingStatus,
        createdAt: balance.createdAt,
        updatedAt: balance.updatedAt,
      })),
  );
}

async function assertNonDemoBalancesUnchanged(before: unknown, demoVariantIds: Set<string>): Promise<void> {
  const after = await captureNonDemoBalances(demoVariantIds);
  if (!same(before, after))
    throw new Error('A balance outside the demo SKU set changed during seeding; no repair was attempted.');
}

async function validateMovementReferences(
  movements: Array<InstanceType<typeof InventoryMovement>>,
): Promise<void> {
  const receiptIds = new Set(
    movements
      .filter(
        (movement) => movement.referenceType === 'OPENING_BALANCE' || movement.referenceType === 'RECEIPT',
      )
      .map((movement) => String(movement.referenceId)),
  );
  const issueIds = new Set(
    movements
      .filter((movement) => movement.referenceType === 'ISSUE')
      .map((movement) => String(movement.referenceId)),
  );
  const adjustmentIds = new Set(
    movements
      .filter((movement) => movement.referenceType === 'ADJUSTMENT' || movement.referenceType === 'REVERSAL')
      .map((movement) => String(movement.referenceId)),
  );
  const [receipts, issues, adjustments] = await Promise.all([
    InventoryReceipt.find({ _id: { $in: [...receiptIds] } }).exec(),
    InventoryIssue.find({ _id: { $in: [...issueIds] } }).exec(),
    InventoryAdjustment.find({ _id: { $in: [...adjustmentIds] } }).exec(),
  ]);
  const receiptById = new Map(receipts.map((document) => [String(document._id), document]));
  const issueById = new Map(issues.map((document) => [String(document._id), document]));
  const adjustmentById = new Map(adjustments.map((document) => [String(document._id), document]));
  const actorIds = new Set(movements.map((movement) => String(movement.actorId)));
  const actorCount = await User.countDocuments({ _id: { $in: [...actorIds] } });
  if (actorCount !== actorIds.size) throw new Error('Inventory movement has a missing actor reference.');
  for (const movement of movements) {
    if (movement.deltaReserved !== 0n || movement.reservedAfter !== 0n)
      throw new Error(`Unexpected non-zero reserved quantity in movement ${String(movement._id)}.`);
    const voucher =
      movement.referenceType === 'OPENING_BALANCE' || movement.referenceType === 'RECEIPT'
        ? receiptById.get(String(movement.referenceId))
        : movement.referenceType === 'ISSUE'
          ? issueById.get(String(movement.referenceId))
          : adjustmentById.get(String(movement.referenceId));
    if (!voucher || voucher.status !== 'POSTED')
      throw new Error(`Movement ${String(movement._id)} is not attached to a POSTED source voucher.`);
    const line = voucher.lines.find(
      (candidate) => String(candidate._id) === String(movement.referenceLineId),
    );
    if (!line || !line.variantId.equals(movement.variantId) || line.skuSnapshot !== movement.skuSnapshot) {
      throw new Error(`Movement ${String(movement._id)} does not reconcile to its source voucher line.`);
    }
  }
}

async function verifyInventoryLedger(demoVariantIds: Set<string>) {
  const variants = await Variant.find({
    _id: { $in: [...demoVariantIds].map((id) => new Types.ObjectId(id)) },
  })
    .select('_id sku')
    .exec();
  if (variants.length !== demoVariantIds.size) throw new Error('Some demo SKU records are missing.');
  const balances = await InventoryBalance.find({
    variantId: { $in: variants.map((variant) => variant._id) },
  }).exec();
  if (balances.length !== variants.length)
    throw new Error('Not every demo SKU has exactly one inventory balance.');
  const balanceByVariant = new Map(balances.map((balance) => [String(balance.variantId), balance]));
  const movements = await InventoryMovement.find({
    variantId: { $in: variants.map((variant) => variant._id) },
  })
    .sort({ createdAt: 1, _id: 1 })
    .exec();
  await validateMovementReferences(movements);
  const movementByVariant = new Map<string, InstanceType<typeof InventoryMovement>[]>();
  for (const movement of movements)
    movementByVariant.set(String(movement.variantId), [
      ...(movementByVariant.get(String(movement.variantId)) ?? []),
      movement,
    ]);
  for (const variant of variants) {
    const balance = balanceByVariant.get(String(variant._id));
    if (!balance) throw new Error(`Missing inventory balance for ${variant.sku}.`);
    if (balance.reserved !== 0n) throw new Error(`Demo SKU ${variant.sku} has non-zero reserved inventory.`);
    const line = movementByVariant.get(String(variant._id)) ?? [];
    const totalDelta = line.reduce((sum, movement) => sum + movement.deltaOnHand, 0n);
    let running = 0n;
    for (const movement of line) {
      running += movement.deltaOnHand;
      if (running < 0n || running !== movement.onHandAfter)
        throw new Error(`Movement running balance does not reconcile for ${variant.sku}.`);
    }
    if (balance.openingStatus === 'OPENING_PENDING') {
      if (line.length !== 0 || balance.onHand !== 0n)
        throw new Error(`Pending opening SKU ${variant.sku} has an opening balance or movements.`);
    } else if (balance.openingStatus === 'OPENING_RECORDED') {
      if (!line.some((movement) => movement.kind === 'OPENING_BALANCE'))
        throw new Error(`Recorded SKU ${variant.sku} has no opening movement.`);
      if (balance.onHand !== totalDelta || balance.onHand !== running)
        throw new Error(`Balance/movement total does not reconcile for ${variant.sku}.`);
    } else throw new Error(`Unknown opening status for ${variant.sku}.`);
  }
  return { variants: variants.length, balances: balances.length, movements: movements.length, reserved: '0' };
}

async function verifyCartScenarios(manifest: Manifest) {
  const result: Array<{
    email: string;
    active: boolean;
    scenario: string;
    cartId: string;
    lines: Array<{ sku: string; quantity: string; availability: string }>;
  }> = [];
  const customerByKey = new Map(demoCustomers.map((customer) => [customer.key, customer]));
  for (const spec of demoCarts) {
    const customer = customerByKey.get(spec.customerKey)!;
    const userEntry = manifest.entities.users[spec.customerKey];
    const cartEntry = manifest.entities.carts[spec.customerKey];
    if (!userEntry || !cartEntry) {
      result.push({
        email: customer.email,
        active: customer.isActive,
        scenario: 'SKIPPED',
        cartId: '',
        lines: [],
      });
      continue;
    }
    const [dto, user] = await Promise.all([
      getCustomerCart(userEntry.id).then((result) => result.dto),
      User.findById(userEntry.id).select('isActive').exec(),
    ]);
    const lineStates = dto.items.map((line) => ({
      sku: line.sku,
      quantity: line.quantity,
      availability: line.availability.state,
    }));
    const statusSet = new Set(dto.items.map((line) => line.availability.state));
    const scenario = statusSet.has('INSUFFICIENT_STOCK')
      ? 'LOW_STOCK'
      : statusSet.has('PRODUCT_DISCONTINUED') ||
          statusSet.has('VARIANT_INACTIVE') ||
          statusSet.has('CATEGORY_UNAVAILABLE')
        ? 'CATALOG_UNAVAILABLE'
        : lineStates.length > 0 && lineStates.every((line) => line.availability === 'AVAILABLE')
          ? 'NORMAL'
          : 'REVIEW';
    result.push({
      email: customer.email,
      active: user?.isActive ?? customer.isActive,
      scenario,
      cartId: dto.cartId,
      lines: lineStates,
    });
  }
  return result;
}

async function demoOwnedCounts(manifest: Manifest): Promise<Partial<Counts>> {
  const variantIds = Object.values(manifest.entities.variants).map((entry) => entry.id);
  const voucherIds = [
    ...(manifest.entities.openingBalance ? [manifest.entities.openingBalance.id] : []),
    ...Object.values(manifest.entities.receipts).map((entry) => entry.id),
    ...Object.values(manifest.entities.issues).map((entry) => entry.id),
    ...Object.values(manifest.entities.adjustments).map((entry) => entry.id),
  ];
  const [balances, movements] = await Promise.all([
    variantIds.length
      ? InventoryBalance.countDocuments({
          variantId: { $in: variantIds.map((id) => new Types.ObjectId(id)) },
        })
      : 0,
    voucherIds.length
      ? InventoryMovement.countDocuments({
          referenceId: { $in: voucherIds.map((id) => new Types.ObjectId(id)) },
        })
      : 0,
  ]);
  return {
    users: Object.keys(manifest.entities.users).length,
    categories: Object.keys(manifest.entities.categories).length,
    products: Object.keys(manifest.entities.products).length,
    variants: Object.keys(manifest.entities.variants).length,
    inventorybalances: balances,
    inventoryreceipts:
      Object.keys(manifest.entities.receipts).length + (manifest.entities.openingBalance ? 1 : 0),
    inventoryissues: Object.keys(manifest.entities.issues).length,
    inventorymovements: movements,
    inventoryadjustments: Object.keys(manifest.entities.adjustments).length,
    carts: Object.keys(manifest.entities.carts).length,
    sessions: 0,
    orders: 0,
    payments: 0,
    refundcases: 0,
  };
}

function printCollectionReport(before: Counts, added: Partial<Counts>, after: Counts): void {
  console.log('Collection | trước | do seed | sau');
  for (const collection of businessCollections) {
    console.log(`${collection} | ${before[collection]} | ${added[collection] ?? 0} | ${after[collection]}`);
  }
}

function printCartReport(cartScenarios: Awaited<ReturnType<typeof verifyCartScenarios>>) {
  console.log('Giỏ CUSTOMER | tài khoản | trạng thái tài khoản | tình huống | SKU/trạng thái');
  for (const cart of cartScenarios) {
    console.log(
      `${cart.email} | ${cart.active ? 'active' : 'inactive'} | ${cart.scenario} | ${cart.lines.map((line) => `${line.sku}:${line.availability}`).join(', ') || 'chưa tạo'}`,
    );
  }
}

async function run(mode: 'dry-run' | 'apply'): Promise<void> {
  const illustrationCount = await verifyDemoIllustrations();
  const envFilePath = join(serverDirectory, '.env');
  const envFile = dotenv.parse(await readFile(envFilePath));
  const target = readDevTarget(envFile);
  assertLegacyUnpricedReceiptSeedAllowed(target.uri);
  await mongoose.connect(target.uri, { serverSelectionTimeoutMS: 10_000 });
  let releaseSeedLock: (() => Promise<void>) | null = null;
  let activeManifest: Manifest | null = null;
  let phase = 'preflight';
  try {
    const topology = await verifyWritablePrimary(target.database);
    const indexProblems = await verifyRequiredIndexes();
    const countsAtPreflight = await getCollectionCounts();
    const initialAdminCount = await User.countDocuments({ role: 'ADMIN' });
    const existingManifest = await readManifest();
    await ensureNoOrphanedSeedData(existingManifest);
    if (indexProblems.length) {
      throw new Error(
        `Required indexes are missing; schema changes are not permitted by this seed run: ${JSON.stringify(indexProblems)}`,
      );
    }
    if (initialAdminCount < 1)
      throw new Error('No existing ADMIN account found; the seed will not bootstrap one.');
    await assertLocalDirectoryIsIgnored();

    const localCredentialPresent = await stat(credentialsPath)
      .then(() => true)
      .catch(() => false);
    const dryRunPlan = {
      mode,
      target: {
        database: target.database,
        endpoint: `${new URL(target.uri).hostname}:${new URL(target.uri).port}`,
        replicaSet: topology.setName,
        state: topology.state,
      },
      existingCounts: countsAtPreflight,
      existingAdmins: initialAdminCount,
      existingDemoMarkers: await findSeedMarkers(),
      existingManifest: Boolean(existingManifest),
      localCredentialFilePresent: localCredentialPresent,
      requiredIndexes: 'all present; no index/schema change required',
      proposed: {
        customers: demoCustomers.length,
        staff: demoStaff.length,
        categories: demoCategories.length,
        products: demoProducts.length,
        variants: demoProducts.length * 2,
        localDemoIllustrations: illustrationCount,
        openingBalanceVoucher: 1,
        openingRecordedSkus: expectedOpeningLines().length,
        openingPendingSkus: demoProducts.length * 2 - expectedOpeningLines().length,
        ordinaryReceipts: demoReceipts.length,
        issues: demoIssues.length,
        adjustmentsAndReversals: 5,
        customerCarts: demoCarts.length,
        guestCarts: 0,
        ordersPaymentsRefunds: 0,
      },
      backup:
        mode === 'dry-run'
          ? 'required before --apply; not created by dry-run'
          : 'created and hash-verified before first database mutation',
      localCredentialsPath: credentialsPath,
      manifestPath,
    };
    if (mode === 'dry-run') {
      console.log(JSON.stringify(dryRunPlan, null, 2));
      return;
    }

    releaseSeedLock = await createDemoSeedLock();
    phase = 'consistent-backup';
    const backupPath = await createVerifiedBackup();
    await verifyWritablePrimary(target.database);
    await ensureNoOrphanedSeedData(await readManifest());
    const countsBeforeSeed = await getCollectionCounts();
    const adminBeforeSeed = await User.countDocuments({ role: 'ADMIN' });
    let manifest = await readManifest();
    if (!manifest) manifest = newManifest(countsBeforeSeed, backupPath);
    else manifest.backupPath = backupPath;
    activeManifest = manifest;
    await persistManifest(manifest);
    const credentials = await readCredentials(manifest, true);
    const demoVariantIdsBefore = new Set(Object.values(manifest.entities.variants).map((entry) => entry.id));
    const nonDemoBalancesBefore = await captureNonDemoBalances(demoVariantIdsBefore);

    phase = 'readiness-checks';
    const authReady = await initializeAuthIndexes();
    const catalogReady = await initializeCatalogReadiness();
    const inventoryReady = await initializeInventoryReadinessForDemoSeed();
    const cartReady = await initializeCartReadiness();
    if (
      !authReady ||
      !catalogReady.indexesReady ||
      !catalogReady.transactionsSupported ||
      !inventoryReady.indexesReady ||
      !inventoryReady.transactionsSupported ||
      !cartReady.indexesReady ||
      !cartReady.transactionsSupported
    ) {
      throw new Error('A feature readiness check is unavailable; database records have not been seeded.');
    }
    // This seed-only readiness path validates current indexes/topology but intentionally
    // does not backfill balances for any pre-existing non-demo variant.
    await setPhase(manifest, 'accounts');
    const userIds = new Map<string, string>();
    for (const customer of demoCustomers) {
      const id = await ensureUser(customer, 'CUSTOMER', credentials, manifest);
      if (id) userIds.set(customer.key, id);
    }
    for (const staff of demoStaff) {
      const id = await ensureUser(staff, 'STAFF', credentials, manifest);
      if (id) userIds.set(staff.key, id);
    }
    const adminUser = await User.findOne({ role: 'ADMIN', isActive: true }).select('_id role').exec();
    if (!adminUser)
      throw new Error('The pre-existing ADMIN is no longer active; no other ADMIN will be created.');
    const adminActor = { id: adminUser._id, role: 'ADMIN' as const };
    const staffActorUser = userIds.get('staff-01');
    if (!staffActorUser) throw new Error('Active demo STAFF staff-01 is unavailable for voucher operations.');
    const staffActorUserDoc = await User.findById(staffActorUser).select('role isActive').exec();
    if (!staffActorUserDoc || !staffActorUserDoc.isActive || staffActorUserDoc.role !== 'STAFF') {
      throw new Error('Demo STAFF actor is no longer active; voucher operations were stopped.');
    }
    const staffActor = { id: staffActorUserDoc._id, role: 'STAFF' as const };

    phase = 'catalog';
    await setPhase(manifest, phase);
    const categoryIds = new Map<string, string>();
    for (const category of demoCategories) await ensureCategory(category, categoryIds, manifest);
    const productIds = new Map<string, string>();
    const variantIdsBySku = new Map<string, string>();
    for (const product of demoProducts) {
      const productId = await ensureProduct(product, categoryIds, manifest);
      if (productId) productIds.set(product.key, productId);
      for (const variantIndex of [1, 2] as const) {
        const variantId = await ensureVariant(product, variantIndex, productId, manifest);
        if (variantId) variantIdsBySku.set(variantSku(product, variantIndex), variantId);
      }
    }
    const catalogComplete =
      categoryIds.size === demoCategories.length &&
      productIds.size === demoProducts.length &&
      variantIdsBySku.size === demoProducts.length * 2;
    if (!catalogComplete) {
      noteSkip(
        manifest,
        'One or more catalog records were manually changed/colliding; inventory and cart phases were not run to protect their SKU relations.',
      );
      await persistManifest(manifest);
    } else {
      phase = 'opening-balance';
      await setPhase(manifest, phase);
      const openingVoucherId = await ensureOpeningBalance(manifest, adminActor);
      if (!openingVoucherId)
        throw new Error('Opening voucher was skipped; inventory receipts/issues/carts were not seeded.');

      phase = 'receipts';
      await setPhase(manifest, phase);
      for (const receipt of demoReceipts) await ensureReceipt(receipt, staffActor, manifest);

      phase = 'customer-carts';
      await setPhase(manifest, phase);
      for (const customer of demoCustomers) {
        const userId = userIds.get(customer.key);
        if (!userId) {
          noteSkip(
            manifest,
            `${customer.key}: no safe demo account was available; its cart was not created.`,
          );
          await persistManifest(manifest);
          continue;
        }
        await ensureCustomerCart(customer, userId, manifest);
      }

      phase = 'issues';
      await setPhase(manifest, phase);
      const warningCartsReady = ['customer-03', 'customer-04', 'customer-05'].every(
        (key) => manifest.entities.carts[key]?.seeded === true,
      );
      for (const issue of demoIssues) {
        if (
          issue.key === 'issue-01-stock-warning' &&
          !warningCartsReady &&
          !manifest.entities.issues[issue.key]
        ) {
          noteSkip(
            manifest,
            `${issue.key}: the three valid-before-issue carts are incomplete; issue was not posted so no false stock warning was introduced.`,
          );
          await persistManifest(manifest);
          continue;
        }
        await ensureIssue(issue, staffActor, manifest);
      }

      phase = 'catalog-unavailable-states';
      await setPhase(manifest, phase);
      if (manifest.entities.carts['customer-06']?.seeded && manifest.entities.carts['customer-07']?.seeded) {
        await finalizeCatalogStatuses(manifest);
      } else {
        noteSkip(
          manifest,
          'Unavailable-catalog cart scenarios were incomplete; SKU/product status was left active.',
        );
        await persistManifest(manifest);
      }

      phase = 'adjustments';
      await setPhase(manifest, phase);
      const adjustmentPlan: AdjustmentPlan[] = [
        {
          key: 'adjustment-01-count-increase',
          kind: 'COUNT_ADJUSTMENT',
          targetStatus: 'POSTED',
          sku: 'DEMO26-NT-013-V1',
          quantity: '2',
          direction: 'INCREASE',
          reason: `Kiểm kê phát hiện thừa hàng ${demoBundleKey}`,
        },
        {
          key: 'adjustment-02-count-decrease',
          kind: 'COUNT_ADJUSTMENT',
          targetStatus: 'POSTED',
          sku: 'DEMO26-NT-016-V1',
          quantity: '1',
          direction: 'DECREASE',
          reason: `Kiểm kê điều chỉnh số lượng ${demoBundleKey}`,
        },
        {
          key: 'adjustment-03-draft',
          kind: 'COUNT_ADJUSTMENT',
          targetStatus: 'DRAFT',
          sku: 'DEMO26-NT-015-V2',
          quantity: '1',
          direction: 'INCREASE',
          reason: `Phiếu kiểm kê nháp ${demoBundleKey}`,
        },
        {
          key: 'adjustment-04-cancelled',
          kind: 'COUNT_ADJUSTMENT',
          targetStatus: 'CANCELLED',
          sku: 'DEMO26-NT-018-V1',
          quantity: '1',
          direction: 'DECREASE',
          reason: `Phiếu kiểm kê hủy ${demoBundleKey}`,
        },
      ];
      const firstAdjustmentId = await ensureAdjustment(adjustmentPlan[0]!, adminActor, manifest);
      for (const plan of adjustmentPlan.slice(1)) await ensureAdjustment(plan, adminActor, manifest);
      if (firstAdjustmentId) {
        const source = await InventoryAdjustment.findById(firstAdjustmentId).exec();
        if (source?.status === 'POSTED' && source.lines.length === 1) {
          const line = source.lines[0]!;
          const reversal: AdjustmentPlan = {
            key: 'adjustment-05-reversal',
            kind: 'REVERSAL',
            targetStatus: 'POSTED',
            sku: line.skuSnapshot,
            quantity: line.quantity.toString(),
            direction: line.direction === 'INCREASE' ? 'DECREASE' : 'INCREASE',
            reason: `Đảo điều chỉnh kiểm kê demo ${demoBundleKey}`,
          };
          await ensureAdjustment(reversal, adminActor, manifest, {
            voucherId: String(source._id),
            lineId: String(line._id),
          });
        } else
          noteSkip(
            manifest,
            'adjustment-05-reversal: source adjustment was not POSTED; reversal was not created.',
          );
      }
    }

    phase = 'verification';
    await setPhase(manifest, phase);
    const demoVariantIds = new Set(Object.values(manifest.entities.variants).map((entry) => entry.id));
    let ledger: { variants: number; balances: number; movements: number; reserved: string } | null = null;
    if (demoVariantIds.size) ledger = await verifyInventoryLedger(demoVariantIds);
    await assertNonDemoBalancesUnchanged(nonDemoBalancesBefore, demoVariantIds);
    const adminAfter = await User.countDocuments({ role: 'ADMIN' });
    if (adminAfter !== adminBeforeSeed)
      throw new Error('ADMIN count changed during demo seeding; no ADMIN was created by this script.');
    const afterCounts = await getCollectionCounts();
    const ownedCounts = await demoOwnedCounts(manifest);
    const carts = await verifyCartScenarios(manifest);
    manifest.progress = 'complete';
    manifest.lastFailure = undefined;
    await persistManifest(manifest);

    console.log(
      `Verified MongoDB rs0 PRIMARY target: ${target.database}; existing ADMIN count preserved (${adminAfter}).`,
    );
    console.log(`Verified backup: ${manifest.backupPath}`);
    printCollectionReport(manifest.baselineCounts, ownedCounts, afterCounts);
    if (ledger)
      console.log(
        `Inventory reconciliation: ${ledger.variants} demo SKUs, ${ledger.balances} balances, ${ledger.movements} generated movement records; reserved=${ledger.reserved}.`,
      );
    printCartReport(carts);
    console.log(`Demo login details (passwords are not printed): ${credentialsPath}`);
    console.log(`Resume manifest: ${manifestPath}`);
    if (manifest.skipped.length) {
      console.log('Các đối tượng được giữ nguyên/bỏ qua:');
      for (const skipped of manifest.skipped) console.log(`- ${skipped}`);
    }
    console.log(
      'No orders/payments/refunds or guest carts were created. Existing API/Vite listeners were not stopped.',
    );
  } catch (error) {
    if (activeManifest) {
      activeManifest.progress = phase;
      activeManifest.lastFailure = safeError(error);
      await persistManifest(activeManifest).catch(() => undefined);
    }
    throw error;
  } finally {
    if (releaseSeedLock) await releaseSeedLock().catch(() => undefined);
    await mongoose.disconnect();
  }
}

const selectedMode = requireSingleMode(process.argv.slice(2));
run(selectedMode).catch((error) => {
  console.error(
    `Demo seed stopped during the current phase. No rollback/drop/reset was attempted. Details: ${safeError(error)}`,
  );
  console.error(
    `If apply began, inspect ${manifestPath} and rerun the dry-run/apply commands to resume; do not clear the manifest or seed markers.`,
  );
  process.exitCode = 1;
});
