import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import { buildLocalCatalogContent } from './local-catalog-content.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Usage: --dry-run (default) | --apply');
}
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Requires development MONGODB_URI.');
const target = new URL(uri);
if (
  target.protocol !== 'mongodb:' ||
  !['localhost', '127.0.0.1'].includes(target.hostname) ||
  target.port !== '27017' ||
  target.pathname !== '/furniture_dev' ||
  target.searchParams.get('replicaSet') !== 'rs0' ||
  target.username ||
  target.password
)
  throw new Error('Only loopback rs0/furniture_dev is allowed.');
if (apply && process.env.APPLY_LOCAL_CATALOG_ENRICH !== 'YES')
  throw new Error('Explicit apply confirmation required.');

type Source = {
  items: Array<{
    slug: string;
    name: string;
    sourceCode: string;
    category: string;
    facts: string[];
    images: string[];
  }>;
};
const source = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-11', 'products.json'), 'utf8'),
) as Source;
const taxonomy = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-11', 'category-taxonomy.json'), 'utf8'),
) as {
  currentProductAssignment: Record<
    string,
    { child?: string; defaultChild?: string; overrides?: Record<string, string> }
  >;
};
if (source.items.length !== 30) throw new Error('Expected exactly the approved 30 source products.');
function categoryName(item: Source['items'][number]) {
  const rule = taxonomy.currentProductAssignment[item.category];
  const child = rule?.overrides?.[item.slug] ?? rule?.child ?? rule?.defaultChild;
  if (!child) throw new Error(`Unknown category for ${item.slug}.`);
  return child;
}
async function requireBackup() {
  const file = process.env.LOCAL_CATALOG_BACKUP_FILE;
  const expected = process.env.LOCAL_CATALOG_BACKUP_SHA256;
  if (!file || !expected || !/^[0-9a-f]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('A verified backup outside Git is required.');
  }
  const canonical = await realpath(file);
  const backupRoot = await realpath(join(process.env.LOCALAPPDATA, 'Webselling', 'Backups'));
  if (
    !canonical.toLowerCase().startsWith(`${backupRoot.toLowerCase()}${sep}`) ||
    !basename(canonical).endsWith('.archive.gz') ||
    (await stat(canonical)).size < 1024
  )
    throw new Error('Invalid backup archive.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(canonical)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw new Error('Backup checksum changed.');
}
function userHash(users: Array<Record<string, unknown>>) {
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
  const usersBefore = await db.collection('users').find({}).sort({ _id: 1 }).toArray();
  const usersDigest = userHash(usersBefore);
  if (usersBefore.length !== 8) throw new Error('Unexpected User count.');
  const [products, categories, assets, variantCount, orderCount, reviewCount] = await Promise.all([
    Product.find().lean().exec(),
    Category.find().lean().exec(),
    ProductImageAsset.find().select('_id storageState').lean().exec(),
    db.collection('variants').countDocuments(),
    db.collection('orders').countDocuments(),
    db.collection('productreviews').countDocuments(),
  ]);
  if (
    products.length !== 30 ||
    categories.length !== 67 ||
    assets.length !== 57 ||
    variantCount ||
    orderCount ||
    reviewCount
  )
    throw new Error('Unexpected catalog/transaction state: aborting.');
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  const byCategory = new Map(categories.map((category) => [String(category._id), category.name]));
  const assetIds = new Set(
    assets.filter((asset) => asset.storageState === 'ATTACHED').map((asset) => String(asset._id)),
  );
  const changes: Array<{
    id: mongoose.Types.ObjectId;
    slug: string;
    next: ReturnType<typeof buildLocalCatalogContent>;
  }> = [];
  for (const item of source.items) {
    const product = bySlug.get(item.slug);
    if (
      !product ||
      product.productCode !== `NX-${item.sourceCode.replace(/\D/g, '')}` ||
      product.name !== item.name ||
      byCategory.get(String(product.categoryId)) !== categoryName(item) ||
      product.images.length !== item.images.length ||
      product.images.some((image) => !assetIds.has(image.url.split('/').at(-1)!))
    ) {
      throw new Error(`Product identity/images changed: ${item.slug}.`);
    }
    const image = product.images.at(-1)!;
    const next = buildLocalCatalogContent(
      { name: item.name, category: categoryName(item), sourceCode: item.sourceCode, facts: item.facts },
      { url: image.url, altText: image.altText },
    );
    const already =
      JSON.stringify(product.descriptionContent) === JSON.stringify(next.descriptionContent) &&
      JSON.stringify(product.specifications) === JSON.stringify(next.specifications) &&
      product.shortDescription === next.shortDescription;
    if (already) continue;
    if (
      product.shortDescription !== item.facts.join('; ').slice(0, 500) ||
      product.specifications.length ||
      product.descriptionContent?.content?.[0]?.type !== 'heading' ||
      product.descriptionContent?.content?.[1]?.content?.[0]?.text?.includes(
        'Thông tin dưới đây được đối chiếu từ danh mục nguồn',
      ) !== true
    )
      throw new Error(`Existing product was edited; refuse overwrite: ${item.slug}.`);
    changes.push({ id: product._id, slug: item.slug, next });
  }
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      target: 'furniture_dev',
      total: 30,
      toEnrich: changes.length,
      alreadyEnriched: 30 - changes.length,
      withVerifiedSpecs: changes.filter(({ next }) => next.specifications.length > 0).length,
    }),
  );
  if (!apply || !changes.length) return;
  await requireBackup();
  await mongoose.connection.transaction(async (session) => {
    for (const { id, slug, next } of changes) {
      const current = bySlug.get(slug)!;
      const result = await Product.updateOne(
        { _id: id, updatedAt: current.updatedAt, shortDescription: current.shortDescription },
        { $set: next },
        { session, runValidators: true },
      );
      if (result.modifiedCount !== 1) throw new Error(`Concurrent product edit: ${slug}.`);
    }
  });
  const after = await Product.find().select('slug specifications descriptionContent').lean().exec();
  const usersAfter = await db.collection('users').find({}).sort({ _id: 1 }).toArray();
  if (
    after.length !== 30 ||
    after.some((product) => !product.descriptionContent || !product.specifications) ||
    userHash(usersAfter) !== usersDigest
  )
    throw new Error('Post-commit verification failed; investigate before retry.');
  console.log(
    JSON.stringify({
      complete: true,
      enriched: changes.length,
      products: after.length,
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
