import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';

const exec = promisify(execFile);

test('migration previews, preserves Admin samples, replays, and rolls back only matching products', async () => {
  const database = `webselling_color_migration_${randomBytes(6).toString('hex')}_test`;
  const conn = new mongoose.mongo.MongoClient('mongodb://127.0.0.1:27017/?replicaSet=rs0');
  const db = conn.db(database);
  const directory = await mkdtemp(join(tmpdir(), 'catalog-color-migration-'));
  try {
    await conn.connect();
    const [a, b, c, v1, v2, v3, v4] = Array.from({ length: 7 }, () => new Types.ObjectId());
    const products = db.collection('products');
    await products.insertMany([
      { _id: a, name: 'Fixture A', lifecycleVersion: 1, price: 100, images: [] },
      { _id: b, name: 'Fixture B', lifecycleVersion: 2, colorSamples: [] },
      { _id: c, name: 'Fixture C', colorSamples: [{ value: 'Kem', hex: '#D4BEEE' }] },
    ]);
    await db.collection('variants').insertMany([
      { _id: v1, productId: a, sku: 'A1', attributes: { color: 'Kem', size: '1' }, priceVnd: 100 },
      {
        _id: v2,
        productId: a,
        sku: 'A2',
        attributes: { color: 'Kem', size: '2' },
        priceVnd: 200,
        isArchived: true,
      },
      { _id: v3, productId: b, sku: 'B1', attributes: { color: 'Kem' } },
      { _id: v4, productId: c, sku: 'C1', attributes: { color: 'Kem' } },
    ]);
    await db.collection('carts').insertOne({ items: [{ variantId: v1, quantity: 1 }] });
    await db.collection('orders').insertOne({ items: [{ variantId: v2, sku: 'A2' }] });
    await db.collection('inventorybalances').insertOne({ variantId: v3, onHand: 3 });
    const snapshot = () =>
      Promise.all(
        ['variants', 'carts', 'orders', 'inventorybalances'].map((name) =>
          db.collection(name).find().toArray(),
        ),
      );
    const references = await snapshot();
    const before = await products.find().toArray();
    const proposals = join(directory, 'proposals.json');
    await writeFile(
      proposals,
      JSON.stringify([
        { productId: String(a), value: 'Kem', hex: '#cba987', evidence: 'Fixture A sample' },
        { productId: String(b), value: 'Kem', hex: '#982134', evidence: 'Fixture B sample' },
        { productId: String(c), value: 'Kem', hex: '#123456', evidence: 'Must not replace Admin sample' },
      ]),
    );
    const report = join(directory, 'report.json');
    const command = async (mode: string, path: string, argument: string) =>
      JSON.parse(
        (
          await exec(process.execPath, [
            '--import',
            'tsx',
            'src/cli/migrate-catalog-color-samples.ts',
            mode,
            database,
            path,
            argument,
          ])
        ).stdout,
      );
    const dry = await command('dry-run', report, proposals);
    assert.equal(dry.proposalsToAdd, 2);
    assert.equal(dry.configuredPairs, 1);
    assert.equal(dry.skus, 4);
    assert.deepEqual(await products.find().toArray(), before);
    await assert.rejects(command('apply', report, 'wrong-hash'), /SHA-256/);
    await products.updateOne({ _id: b }, { $inc: { lifecycleVersion: 1 } });
    await assert.rejects(command('apply', report, dry.sha256), /Product thay đổi/);
    assert.equal(
      (await products.findOne({ _id: a }))?.colorSamples,
      undefined,
      'batch rolls back a preceding write',
    );
    await products.updateOne({ _id: b }, { $set: { lifecycleVersion: 2 } });
    assert.equal((await command('apply', report, dry.sha256)).changedProducts, 2);
    assert.equal(await readFile(`${report}.backup`, 'utf8'), await readFile(report, 'utf8'));
    assert.deepEqual((await products.findOne({ _id: a }))?.colorSamples, [{ value: 'Kem', hex: '#CBA987' }]);
    assert.deepEqual((await products.findOne({ _id: b }))?.colorSamples, [{ value: 'Kem', hex: '#982134' }]);
    assert.deepEqual((await products.findOne({ _id: c }))?.colorSamples, [{ value: 'Kem', hex: '#D4BEEE' }]);
    assert.equal((await command('apply', report, dry.sha256)).changedProducts, 0);
    await products.updateOne({ _id: b }, { $inc: { lifecycleVersion: 1 } });
    await assert.rejects(command('rollback', `${report}.backup`, dry.sha256), /Product thay đổi/);
    assert.deepEqual((await products.findOne({ _id: a }))?.colorSamples, [{ value: 'Kem', hex: '#CBA987' }]);
    await products.updateOne({ _id: b }, { $set: { lifecycleVersion: 2 } });
    assert.equal((await command('rollback', `${report}.backup`, dry.sha256)).changedProducts, 2);
    assert.equal((await command('rollback', `${report}.backup`, dry.sha256)).changedProducts, 0);
    assert.deepEqual(await products.find().toArray(), before);
    assert.deepEqual(await snapshot(), references);
  } finally {
    await db.dropDatabase();
    await conn.close();
    await rm(directory, { recursive: true, force: true });
  }
});
