import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import sharp from 'sharp';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import { buildLocalCatalogContent } from './local-catalog-content.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Usage: --dry-run (default) | --apply');
}
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Development loopback required.');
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
) {
  throw new Error('Only unauthenticated local rs0/furniture_dev may be used.');
}

type Candidate = {
  slug: string;
  name: string;
  category: string;
  sourceCode: string;
  sourceUrl: string;
  images: string[];
  specifications: Array<{ label: string; value: string }>;
  care: string;
  sourceDescriptionExcerpt: string;
};
type Approved = Omit<Candidate, 'images' | 'sourceDescriptionExcerpt'> & {
  imageUrl: string;
  imageReviewed: true;
  editorialNote: string;
  categoryReason?: string;
};
const approvedFile = join(repo, 'docs', 'catalog-refresh-2026-12', 'approved-products.json');
const approvedBytes = await readFile(approvedFile).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') {
    throw new Error('Reviewed manifest is missing; source candidates are never imported directly.');
  }
  throw error;
});
const approvedHash = createHash('sha256').update(approvedBytes).digest('hex');
const approved = JSON.parse(approvedBytes.toString('utf8')) as {
  source: string;
  scope: string;
  reviewedAt: string;
  items: Approved[];
};
const candidates = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-12', 'source-candidates.json'), 'utf8'),
) as { items: Candidate[] };
const reviewedSpecs = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-12', 'reviewed-specifications.json'), 'utf8'),
) as { bySlug: Record<string, Array<{ label: string; value: string }>> };
const old = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-11', 'products.json'), 'utf8'),
) as {
  items: Array<{ slug: string; sourceCode: string; images: string[] }>;
};
const taxonomy = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-11', 'category-taxonomy.json'), 'utf8'),
) as { categories: Array<{ name: string; children: string[] }> };
const allowedCategories = new Set(taxonomy.categories.flatMap((category) => category.children));
const candidateBySlug = new Map(candidates.items.map((item) => [item.slug, item]));
const slugs = new Set(old.items.map((item) => item.slug));
const codes = new Set(old.items.map((item) => item.sourceCode));
const images = new Set(old.items.flatMap((item) => item.images));
if (
  approved.source !== 'https://nhaxinh.com' ||
  approved.scope !== 'LOCAL_FURNITURE_DEV_ONLY' ||
  !Number.isFinite(Date.parse(approved.reviewedAt)) ||
  approved.items.length !== 70 ||
  candidates.items.length < 70
) {
  throw new Error('Missing or incomplete reviewed 70-product manifest.');
}
for (const item of approved.items) {
  const candidate = candidateBySlug.get(item.slug);
  if (
    !candidate ||
    !allowedCategories.has(item.category) ||
    (item.category !== candidate.category && !item.categoryReason?.trim()) ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug) ||
    !/^3\*\d+$/.test(item.sourceCode) ||
    !item.name.trim() ||
    !item.imageReviewed ||
    !item.editorialNote?.trim() ||
    item.editorialNote.length > 650 ||
    item.sourceUrl !== `https://nhaxinh.com/san-pham/${item.slug}/` ||
    !candidate.images.includes(item.imageUrl) ||
    !/^https:\/\/nhaxinh\.com\/wp-content\/uploads\/.+\.(?:webp|jpe?g|png)$/i.test(item.imageUrl) ||
    slugs.has(item.slug) ||
    codes.has(item.sourceCode) ||
    images.has(item.imageUrl)
  ) {
    throw new Error(`Unreviewed, duplicate or invalid product: ${item.slug}`);
  }
  for (const key of ['name', 'sourceCode', 'sourceUrl', 'care'] as const) {
    if (item[key] !== candidate[key]) throw new Error(`Candidate changed for ${item.slug}: ${key}`);
  }
  const expectedSpecs = [...candidate.specifications, ...(reviewedSpecs.bySlug[item.slug] ?? [])];
  if (
    expectedSpecs.length < 1 ||
    expectedSpecs.length > 20 ||
    expectedSpecs.some(
      ({ label, value }) => !label.trim() || !value.trim() || label.length > 120 || value.length > 120,
    ) ||
    new Set(expectedSpecs.map(({ label }) => label.toLocaleLowerCase('vi'))).size !== expectedSpecs.length ||
    JSON.stringify(item.specifications) !== JSON.stringify(expectedSpecs)
  ) {
    throw new Error(`Unreviewed or invalid product facts for ${item.slug}.`);
  }
  buildLocalCatalogContent(
    {
      name: item.name,
      category: item.category,
      sourceCode: item.sourceCode,
      specifications: item.specifications,
      care: item.care,
      editorialNote: item.editorialNote,
    },
    {
      url: '/api/catalog/images/000000000000000000000000',
      altText: `${item.name} — ảnh mẫu từ Nhà Xinh`,
    },
  );
  slugs.add(item.slug);
  codes.add(item.sourceCode);
  images.add(item.imageUrl);
}
if (apply && process.env.APPLY_LOCAL_CATALOG_REVIEWED !== 'YES') {
  throw new Error('Set APPLY_LOCAL_CATALOG_REVIEWED=YES to apply.');
}
if (apply && process.env.LOCAL_CATALOG_APPROVED_SHA256 !== approvedHash) {
  throw new Error('Approved manifest SHA-256 mismatch.');
}

async function verifiedBackup() {
  const file = process.env.LOCAL_CATALOG_BACKUP_FILE;
  const expected = process.env.LOCAL_CATALOG_BACKUP_SHA256;
  if (!file || !expected || !/^[a-f0-9]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('Verified backup archive required.');
  }
  const canonical = await realpath(file);
  const folder = await realpath(join(process.env.LOCALAPPDATA, 'Webselling', 'Backups'));
  if (
    !canonical.toLowerCase().startsWith(`${folder.toLowerCase()}${sep}`) ||
    !basename(canonical).endsWith('.archive.gz') ||
    (await stat(canonical)).size < 1024
  ) {
    throw new Error('Backup outside Git is required.');
  }
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(canonical)) hash.update(bytes);
  if (hash.digest('hex') !== expected) throw new Error('Backup checksum mismatch.');
}

let lastImage = 0;
async function readImage(url: string) {
  const wait = 10_000 - (Date.now() - lastImage);
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  lastImage = Date.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
    throw new Error(`Source image unavailable: ${url}`);
  }
  if (Number(response.headers.get('content-length') ?? 0) > 5 * 1024 * 1024) {
    throw new Error(`Source image too large: ${url}`);
  }
  const raw = Buffer.from(await response.arrayBuffer());
  if (!raw.length || raw.length > 5 * 1024 * 1024) throw new Error(`Invalid source image: ${url}`);
  const image = sharp(raw, { failOn: 'error', limitInputPixels: 40_000_000 });
  const metadata = await image.metadata();
  if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? '') || (metadata.pages ?? 1) !== 1) {
    throw new Error(`Invalid source image format: ${url}`);
  }
  const binary = await image.rotate().webp().toBuffer();
  if (binary.length > 5 * 1024 * 1024) throw new Error(`Normalized image too large: ${url}`);
  return binary;
}
function userDigest(users: Array<Record<string, unknown>>) {
  const hash = createHash('sha256');
  for (const user of users) hash.update(mongoose.mongo.BSON.serialize(user));
  return hash.digest('hex');
}

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Unexpected target database.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) throw new Error('Writable local rs0 required.');
  const users = await db.collection('users').find({}).sort({ _id: 1 }).toArray();
  const before = userDigest(users);
  const [existing, categories, assets, variants, orders, reviews] = await Promise.all([
    Product.find().lean().exec(),
    Category.find().lean().exec(),
    ProductImageAsset.find().select('_id storageState').lean().exec(),
    db.collection('variants').countDocuments(),
    db.collection('orders').countDocuments(),
    db.collection('productreviews').countDocuments(),
  ]);
  if (
    users.length !== 8 ||
    categories.length !== 67 ||
    assets.length !== 57 ||
    assets.some((asset) => asset.storageState !== 'ATTACHED') ||
    variants ||
    orders ||
    reviews ||
    existing.length !== 30 ||
    existing.some((product) => !old.items.some((item) => item.slug === product.slug))
  ) {
    throw new Error('Local database differs from the documented first batch; abort.');
  }
  const categoryIds = new Map(categories.map((category) => [category.name, category._id]));
  for (const item of approved.items) {
    if (!categoryIds.has(item.category)) throw new Error(`Missing category: ${item.category}`);
  }
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      target: 'furniture_dev',
      existing: existing.length,
      reviewed: approved.items.length,
      expectedProducts: 100,
      approvedHash,
    }),
  );
  if (!apply) return;
  await verifiedBackup();

  // Keep all network I/O outside the transaction. A blocked or invalid image writes nothing.
  const binaries = new Map<string, Buffer>();
  for (const item of approved.items) {
    binaries.set(item.slug, await readImage(item.imageUrl));
    console.log(JSON.stringify({ imageReady: binaries.size, total: approved.items.length }));
  }
  await mongoose.connection.transaction(async (session) => {
    if ((await Product.countDocuments({}).session(session)) !== 30) {
      throw new Error('Concurrent catalog mutation; abort.');
    }
    for (const item of approved.items) {
      const binary = binaries.get(item.slug)!;
      const asset = new ProductImageAsset({
        storageKey: randomBytes(32).toString('hex'),
        imageBytes: binary,
        contentType: 'image/webp',
        sizeBytes: binary.length,
        storageState: 'ATTACHED',
      });
      await asset.save({ session });
      const image = { url: `/api/catalog/images/${asset.id}`, altText: `${item.name} — ảnh mẫu từ Nhà Xinh` };
      const content = buildLocalCatalogContent(
        {
          name: item.name,
          category: item.category,
          sourceCode: item.sourceCode,
          specifications: item.specifications,
          care: item.care,
          editorialNote: item.editorialNote,
        },
        image,
      );
      await Product.create(
        [
          {
            _id: new Types.ObjectId(),
            slug: item.slug,
            productCode: `NX-${item.sourceCode.replace(/\D/g, '')}`,
            categoryId: categoryIds.get(item.category),
            name: item.name,
            ...content,
            images: [image],
            businessStatus: 'ACTIVE',
          },
        ],
        { session },
      );
      await Category.updateOne(
        { _id: categoryIds.get(item.category) },
        { $inc: { directProductCount: 1 } },
        { session },
      );
    }
  });
  const [total, totalAssets, usersAfter] = await Promise.all([
    Product.countDocuments(),
    ProductImageAsset.countDocuments(),
    db.collection('users').find({}).sort({ _id: 1 }).toArray(),
  ]);
  if (total !== 100 || totalAssets !== 127 || userDigest(usersAfter) !== before) {
    throw new Error('Post-commit readback failed; investigate before retrying.');
  }
  console.log(JSON.stringify({ complete: true, products: total, assets: totalAssets, usersPreserved: true }));
}
main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
