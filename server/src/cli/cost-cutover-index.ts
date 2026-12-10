import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EJSON } from 'bson';
import mongoose from 'mongoose';
import { canonicalIndexSpec, costIndexPlan, type CostIndexSpec } from '../inventory/cost-index-plan.js';
import {
  backupDirectoryForNow,
  indexManifestDirectory,
  resolveCostIndexTarget,
} from './cost-index-target.js';

const MANIFEST_VERSION = 1;
type MongoDatabase = NonNullable<typeof mongoose.connection.db>;
type StoredIndex = {
  name?: string;
  key?: Record<string, 1 | -1>;
  unique?: boolean;
  sparse?: boolean;
  partialFilterExpression?: unknown;
};

interface BackupManifest {
  schemaVersion: number;
  purpose: string;
  target: string;
  capturedAt: string;
  backupDir: string;
  collections: string[];
  indexCounts: Record<string, number>;
  documentCounts: Record<string, number>;
  checksumSha256: string;
}

interface ApplyManifest extends BackupManifest {
  createdIndexes: Array<{ collection: string; name: string }>;
  appliedAt: string;
}

function checkTargetConnection(target: { databaseName: string }): void {
  assert.equal(mongoose.connection.name, target.databaseName);
  assert.ok(mongoose.connection.db, 'MongoDB connection is unavailable.');
}

async function assertPrimaryRs0(db: MongoDatabase): Promise<void> {
  const hello = await db.admin().command({ hello: 1 });
  assert.equal(hello?.setName, 'rs0');
  assert.equal(hello?.isWritablePrimary ?? hello?.ismaster, true);
}

function findStoredIndex(indexes: StoredIndex[], spec: CostIndexSpec): StoredIndex | undefined {
  return indexes.find((index) => index.name === spec.name);
}

function compareExisting(
  spec: CostIndexSpec,
  stored: StoredIndex | undefined,
): 'MISSING' | 'MATCH' | 'CONFLICT' {
  if (!stored) return 'MISSING';
  const expected = canonicalIndexSpec(spec);
  const actual = canonicalIndexSpec({
    key: stored.key ?? {},
    options: {
      unique: stored.unique,
      sparse: stored.sparse,
      partialFilterExpression: stored.partialFilterExpression,
    },
  });
  return expected === actual ? 'MATCH' : 'CONFLICT';
}

async function readIndexes(db: MongoDatabase, collection: string): Promise<StoredIndex[]> {
  try {
    return (await db.collection(collection).indexes()) as unknown as StoredIndex[];
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      (('code' in error && error.code === 26) ||
        ('codeName' in error && error.codeName === 'NamespaceNotFound'))
    ) {
      return [];
    }
    throw error;
  }
}

async function writeJson(path: string, value: unknown, flag: 'wx' | 'w' = 'wx'): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { flag });
}

async function createBackup(db: MongoDatabase, target: string): Promise<BackupManifest> {
  const directory = resolve(`${backupDirectoryForNow()}-${process.pid}`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const collections = [...new Set(costIndexPlan().map((spec) => spec.collection))].sort();
  const indexSnapshot: Record<string, StoredIndex[]> = {};
  const documentSnapshot: Record<string, unknown[]> = {};
  const indexCounts: Record<string, number> = {};
  const documentCounts: Record<string, number> = {};
  for (const collection of collections) {
    indexSnapshot[collection] = await readIndexes(db, collection);
    documentSnapshot[collection] = await db.collection(collection).find({}).toArray();
    indexCounts[collection] = indexSnapshot[collection].length;
    documentCounts[collection] = documentSnapshot[collection].length;
  }
  const indexesContent = `${JSON.stringify(indexSnapshot, null, 2)}\n`;
  const documentsContent = `${EJSON.stringify(documentSnapshot, { relaxed: false }, 2)}\n`;
  const checksum = createHash('sha256').update(indexesContent).update(documentsContent).digest('hex');
  await writeFile(resolve(directory, 'indexes-before.json'), indexesContent, { flag: 'wx' });
  await writeFile(resolve(directory, 'collections-before.ejson'), documentsContent, { flag: 'wx' });
  await writeFile(
    resolve(directory, 'checksums.sha256'),
    `${checksum}  indexes-before.json+collections-before.ejson\n`,
    { flag: 'wx' },
  );
  const manifest: BackupManifest = {
    schemaVersion: MANIFEST_VERSION,
    purpose: 'Feature 012 COD index cutover backup (no document mutation)',
    target,
    capturedAt: new Date().toISOString(),
    backupDir: directory,
    collections,
    indexCounts,
    documentCounts,
    checksumSha256: checksum,
  };
  await writeJson(resolve(directory, 'backup-manifest.json'), manifest);
  return manifest;
}

async function verifyBackup(backup: BackupManifest): Promise<void> {
  assert.equal(backup.schemaVersion, MANIFEST_VERSION);
  const indexesContent = await readFile(resolve(backup.backupDir, 'indexes-before.json'), 'utf8');
  const documentsContent = await readFile(resolve(backup.backupDir, 'collections-before.ejson'), 'utf8');
  const checksum = createHash('sha256').update(indexesContent).update(documentsContent).digest('hex');
  assert.equal(checksum, backup.checksumSha256, 'Backup checksum mismatch.');
  const indexes = JSON.parse(indexesContent) as Record<string, StoredIndex[]>;
  const documents = EJSON.parse(documentsContent) as Record<string, unknown[]>;
  for (const collection of backup.collections) {
    assert.equal(
      indexes[collection]?.length,
      backup.indexCounts[collection],
      `Backup index count mismatch: ${collection}`,
    );
    assert.equal(
      documents[collection]?.length,
      backup.documentCounts[collection],
      `Backup document count mismatch: ${collection}`,
    );
  }
}

async function main(): Promise<void> {
  const target = resolveCostIndexTarget({
    uri: process.env.COST_CUTOVER_MONGODB_URI,
    nodeEnv: process.env.NODE_ENV,
    args: process.argv.slice(2),
    applyFlag: process.env.COST_CUTOVER_APPLY,
    rollbackFlag: process.env.COST_CUTOVER_ROLLBACK,
  });
  if (target.mode === 'DISABLED') {
    console.log(
      JSON.stringify({
        mode: 'DISABLED',
        message: 'Explicit COST_CUTOVER_APPLY=YES or COST_CUTOVER_ROLLBACK=YES is required.',
      }),
    );
    return;
  }
  await mongoose.connect(target.uri, { autoIndex: false, autoCreate: false });
  try {
    const db = mongoose.connection.db;
    assert.ok(db);
    checkTargetConnection(target);
    await assertPrimaryRs0(db);
    const plan = costIndexPlan();

    if (target.mode === 'DRY_RUN') {
      const state = await Promise.all(
        plan.map(async (spec) => ({
          collection: spec.collection,
          name: spec.name,
          state: compareExisting(spec, findStoredIndex(await readIndexes(db, spec.collection), spec)),
        })),
      );
      console.log(
        JSON.stringify(
          {
            mode: 'DRY_RUN',
            database: target.databaseName,
            missing: state.filter((item) => item.state === 'MISSING'),
            conflicts: state.filter((item) => item.state === 'CONFLICT'),
            presentCount: state.filter((item) => item.state === 'MATCH').length,
            backupWillBeCreatedBeforeApply: true,
          },
          null,
          2,
        ),
      );
      return;
    }

    if (target.mode === 'APPLY') {
      const backup = await createBackup(db, target.databaseName);
      await verifyBackup(backup);
      const created: Array<{ collection: string; name: string }> = [];
      try {
        for (const spec of plan) {
          const existing = findStoredIndex(await readIndexes(db, spec.collection), spec);
          const state = compareExisting(spec, existing);
          if (state === 'CONFLICT')
            throw new Error(`Existing index ${spec.collection}.${spec.name} differs from the model.`);
          if (state === 'MISSING') {
            await db.collection(spec.collection).createIndex(spec.key, spec.options);
            created.push({ collection: spec.collection, name: spec.name });
          }
        }
        for (const spec of plan) {
          const state = compareExisting(spec, findStoredIndex(await readIndexes(db, spec.collection), spec));
          assert.equal(state, 'MATCH', `Readback failed for ${spec.collection}.${spec.name}: ${state}`);
        }
      } catch (error) {
        for (const item of [...created].reverse()) {
          try {
            await db.collection(item.collection).dropIndex(item.name);
          } catch {
            /* best effort only */
          }
        }
        throw error;
      }
      const manifest: ApplyManifest = {
        ...backup,
        createdIndexes: created,
        appliedAt: new Date().toISOString(),
      };
      await writeJson(resolve(backup.backupDir, 'apply-manifest.json'), manifest);
      console.log(
        JSON.stringify(
          {
            mode: 'APPLY',
            database: target.databaseName,
            createdIndexes: created,
            backupDir: backup.backupDir,
            manifestPath: resolve(backup.backupDir, 'apply-manifest.json'),
          },
          null,
          2,
        ),
      );
      return;
    }

    const manifestPath = target.manifestPath!;
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as ApplyManifest;
    assert.equal(manifest.schemaVersion, MANIFEST_VERSION);
    assert.equal(manifest.target, target.databaseName);
    assert.ok(Array.isArray(manifest.createdIndexes));
    await verifyBackup(manifest);
    const indexSnapshotBefore = JSON.parse(
      await readFile(resolve(manifest.backupDir, 'indexes-before.json'), 'utf8'),
    ) as Record<string, StoredIndex[]>;
    const dropped: Array<{ collection: string; name: string }> = [];
    for (const item of [...manifest.createdIndexes].reverse()) {
      const existing = (await readIndexes(db, item.collection)).find((index) => index.name === item.name);
      if (!existing) continue;
      const expected = costIndexPlan().find(
        (spec) => spec.collection === item.collection && spec.name === item.name,
      );
      if (!expected || compareExisting(expected, existing) !== 'MATCH') {
        throw new Error(`Refusing to drop changed index ${item.collection}.${item.name}; inspect manually.`);
      }
      await db.collection(item.collection).dropIndex(item.name);
      dropped.push(item);
    }
    for (const [collection, indexes] of Object.entries(indexSnapshotBefore)) {
      const current = await readIndexes(db, collection);
      for (const index of indexes) {
        if (!index.name) continue;
        assert.ok(
          current.some((item) => item.name === index.name),
          `Pre-existing index missing after rollback: ${collection}.${index.name}`,
        );
      }
    }
    for (const item of manifest.createdIndexes) {
      assert.ok(
        !(await readIndexes(db, item.collection)).some((index) => index.name === item.name),
        `Rollback readback failed: ${item.collection}.${item.name}`,
      );
    }
    await writeJson(
      resolve(indexManifestDirectory(manifestPath), 'rollback-receipt.json'),
      {
        rolledBackAt: new Date().toISOString(),
        database: target.databaseName,
        dropped,
        manifestPath,
        backupDir: manifest.backupDir,
      },
      'w',
    );
    console.log(
      JSON.stringify({ mode: 'ROLLBACK', database: target.databaseName, dropped, manifestPath }, null, 2),
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Index cutover failed.');
    process.exitCode = 1;
  });
}
