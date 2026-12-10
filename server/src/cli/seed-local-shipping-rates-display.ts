import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { EJSON } from 'bson';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import Order from '../models/Order.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { assertOrderTransactionReady, initializeOrderReadiness } from '../orders/readiness.js';
import { DECISION_19_PROVINCE_CATALOGUE } from '../shipping/locality-import.js';
import { planLocalDemoRates } from '../shipping/local-demo-rate-plan.js';
import { initializeShippingReadiness } from '../shipping/readiness.js';
import { advanceShippingConfigFence } from '../shipping/shipping-fence.js';

type Manifest = {
  schemaVersion: 1;
  target: string;
  catalogVersionId: string;
  backupDir: string;
  startedAt: string;
  completedAt?: string;
};

dotenv.config();
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Only --dry-run (default) and --apply are supported.');
}
if (apply && process.env.APPLY_LOCAL_SHIPPING_RATE_DATA !== 'YES') {
  throw new Error('Set APPLY_LOCAL_SHIPPING_RATE_DATA=YES to confirm local demo rate writes.');
}
if (process.env.NODE_ENV !== 'development') throw new Error('Local rates require NODE_ENV=development.');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is required.');
const parsed = new URL(uri);
if (
  parsed.protocol !== 'mongodb:' ||
  !['127.0.0.1', 'localhost'].includes(parsed.hostname) ||
  parsed.port !== '27017' ||
  parsed.pathname !== '/furniture_dev' ||
  parsed.searchParams.get('replicaSet') !== 'rs0'
) {
  throw new Error('Refusing to configure rates outside local furniture_dev on rs0.');
}

const target = 'furniture_dev / loopback:27017 / rs0 / development';
const root = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Webselling');
const manifestPath = join(root, 'LocalShippingRateDisplay', 'manifest.json');
const expectedSha256 = 'e3f35e068dfe69b22ea0b305c2c665a23a7a32cce35f7c9b478fd838b013d1a9';

async function readManifest(): Promise<Manifest | null> {
  try {
    return JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
}

async function backup() {
  const dir = join(
    root,
    'Backups',
    `furniture_dev-local-shipping-rates-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  );
  await mkdir(dir, { recursive: true });
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is unavailable.');
  const collections = Object.fromEntries(
    await Promise.all(
      [
        'localitycatalogversions',
        'administrativelocalities',
        'shippingrates',
        'shippingconfigfences',
        'orders',
      ].map(async (name) => [name, await db.collection(name).find({}).toArray()]),
    ),
  );
  const contents = EJSON.stringify(
    { target, capturedAt: new Date().toISOString(), collections },
    { relaxed: false },
    2,
  );
  const sha256 = createHash('sha256').update(contents).digest('hex');
  await writeFile(join(dir, 'before.ejson'), contents, { flag: 'wx' });
  await writeFile(join(dir, 'before.sha256'), `${sha256}  before.ejson\n`, { flag: 'wx' });
  return { dir, sha256 };
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 8_000 });
try {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true)
    throw new Error('Expected writable rs0 primary.');
  const [orderReady, shippingReady] = await Promise.all([
    initializeOrderReadiness(),
    initializeShippingReadiness(),
  ]);
  assertOrderTransactionReady(orderReady);
  if (!shippingReady.indexesReady || !shippingReady.localityCatalogAvailable)
    throw new Error('Current locality catalogue or shipping indexes unavailable.');

  const [catalog, versions, localities, rates, orders, admins, groups, variants] = await Promise.all([
    LocalityCatalogVersion.findOne({ status: 'CURRENT' }).lean().exec(),
    LocalityCatalogVersion.countDocuments().exec(),
    AdministrativeLocality.find().sort({ sourceLocalityCode: 1 }).lean().exec(),
    ShippingRate.find().lean().exec(),
    Order.countDocuments().exec(),
    User.find({ role: 'ADMIN', isActive: true }).select('_id').lean().exec(),
    ShippingGroup.find().lean().exec(),
    Variant.find().select('shippingGroupId').lean().exec(),
  ]);
  if (
    !catalog ||
    versions !== 1 ||
    catalog.sourceVersion !== DECISION_19_PROVINCE_CATALOGUE.sourceVersion ||
    catalog.sourceDocumentId !== DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId ||
    catalog.sourceUrl !== DECISION_19_PROVINCE_CATALOGUE.sourceUrl ||
    catalog.checksumSha256 !== expectedSha256 ||
    localities.some((locality) => String(locality.catalogVersionId) !== String(catalog._id)) ||
    orders !== 0 ||
    admins.length !== 1 ||
    groups.length !== 3 ||
    groups.some((group) => group.demoOnly !== true || group.isActive !== true) ||
    variants.length !== 70 ||
    variants.some((variant) => !variant.shippingGroupId)
  ) {
    throw new Error('The reviewed local catalogue/shipping/order baseline changed; refusing rates.');
  }
  const plan = planLocalDemoRates(localities);
  const localityIds = new Map(localities.map((locality) => [locality.sourceLocalityCode, locality._id]));
  const byId = new Map(rates.map((rate) => [String(rate.localityId), rate]));
  const alreadyApplied =
    rates.length === 34 &&
    plan.every((item) => {
      const rate = byId.get(String(localityIds.get(item.sourceLocalityCode)));
      return rate?.demoOnly === true && rate.isServed === true && BigInt(rate.baseFeeVnd) === item.baseFeeVnd;
    });
  const manifest = await readManifest();
  if (
    manifest &&
    (manifest.schemaVersion !== 1 ||
      manifest.target !== target ||
      manifest.catalogVersionId !== String(catalog._id))
  ) {
    throw new Error('Local rate manifest belongs to a different target/catalogue.');
  }
  if (manifest && !manifest.completedAt) {
    throw new Error('Incomplete rate manifest exists. Inspect DB and backup; no automatic replay.');
  }
  if (alreadyApplied && manifest?.completedAt) {
    console.log(
      JSON.stringify({
        target,
        status: 'already-applied',
        rates: rates.length,
        backupDir: manifest.backupDir,
      }),
    );
  } else {
    if (rates.length !== 0 || manifest)
      throw new Error('Existing rates or completed manifest disagree with baseline; refusing changes.');
    const summary = {
      target,
      mode: apply ? 'apply' : 'dry-run',
      source: catalog.sourceVersion,
      count: plan.length,
      demoOnly: true,
      served: true,
      feeTiers: { '10000': 2, '20000': 4, '30000': 28 },
      plan: plan.map((item) => ({
        code: item.sourceLocalityCode,
        name: item.name,
        baseFeeVnd: String(item.baseFeeVnd),
      })),
      ordersChanged: 0,
      groupsChanged: 0,
      variantsChanged: 0,
    };
    console.log(JSON.stringify(summary, null, 2));
    if (!apply) {
      console.log('Dry run only. No database writes performed.');
    } else {
      const saved = await backup();
      await mkdir(join(root, 'LocalShippingRateDisplay'), { recursive: true });
      const record: Manifest = {
        schemaVersion: 1,
        target,
        catalogVersionId: String(catalog._id),
        backupDir: saved.dir,
        startedAt: new Date().toISOString(),
      };
      await writeFile(manifestPath, JSON.stringify(record, null, 2), { flag: 'wx' });
      console.log(JSON.stringify({ backupDir: saved.dir, sha256: saved.sha256 }));
      const actorId = admins[0]!._id;
      await mongoose.connection.transaction(async (session) => {
        if (
          !(await User.exists({ _id: actorId, role: 'ADMIN', isActive: true }).session(session).exec()) ||
          !(await LocalityCatalogVersion.exists({
            _id: catalog._id,
            status: 'CURRENT',
            checksumSha256: expectedSha256,
          })
            .session(session)
            .exec()) ||
          (await ShippingRate.countDocuments().session(session).exec()) !== 0 ||
          (await Order.countDocuments().session(session).exec()) !== 0
        ) {
          throw new Error('Local shipping rate baseline changed during transaction.');
        }
        await ShippingRate.create(
          plan.map((item) => ({
            localityId: new Types.ObjectId(localityIds.get(item.sourceLocalityCode)),
            baseFeeVnd: item.baseFeeVnd,
            isServed: true,
            demoOnly: true,
            revision: 0,
            createdBy: actorId,
            updatedBy: actorId,
          })),
          { session, ordered: true },
        );
        for (const item of plan) {
          await advanceShippingConfigFence(
            `locality-rate:${localityIds.get(item.sourceLocalityCode)}`,
            session,
          );
        }
      });
      const created = await ShippingRate.find().lean().exec();
      if (
        created.length !== 34 ||
        plan.some((item) => {
          const rate = created.find(
            (row) => String(row.localityId) === String(localityIds.get(item.sourceLocalityCode)),
          );
          return (
            !rate ||
            rate.demoOnly !== true ||
            rate.isServed !== true ||
            BigInt(rate.baseFeeVnd) !== item.baseFeeVnd
          );
        })
      )
        throw new Error('Post-write verification failed; inspect DB and manifest before retry.');
      record.completedAt = new Date().toISOString();
      await writeFile(manifestPath, JSON.stringify(record, null, 2));
      console.log(
        JSON.stringify({ target, status: 'applied', ratesCreated: 34, backupDir: saved.dir, manifestPath }),
      );
    }
  }
} finally {
  await mongoose.disconnect();
}
