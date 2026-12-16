import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, join, basename, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import sharp from 'sharp';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import { parseProductDescription, descriptionPlainText } from '../catalog/product-description.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });

type SourceItem = {
  category: string;
  slug: string;
  name: string;
  sourceCode: string;
  facts: string[];
  images: string[];
};
type Taxonomy = {
  categories: Array<{ name: string; children: string[] }>;
  currentProductAssignment: Record<
    string,
    { child?: string; defaultChild?: string; overrides?: Record<string, string> }
  >;
};
const source = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-11', 'products.json'), 'utf8'),
) as { source: string; items: SourceItem[] };
const taxonomy = JSON.parse(
  await readFile(join(repo, 'docs', 'catalog-refresh-2026-11', 'category-taxonomy.json'), 'utf8'),
) as Taxonomy;
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Usage: --dry-run (default) | --apply');
}
if (process.env.NODE_ENV !== 'development' || source.source !== 'https://nhaxinh.com') {
  throw new Error('Only the approved local source/development is supported.');
}
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('Missing MONGODB_URI.');
const parsedUri = new URL(uri);
if (
  parsedUri.protocol !== 'mongodb:' ||
  !['127.0.0.1', 'localhost'].includes(parsedUri.hostname) ||
  parsedUri.port !== '27017' ||
  parsedUri.pathname !== '/furniture_dev' ||
  parsedUri.searchParams.get('replicaSet') !== 'rs0' ||
  parsedUri.username ||
  parsedUri.password ||
  parsedUri.searchParams.has('authSource')
) {
  throw new Error('Only unauthenticated loopback rs0/furniture_dev is allowed.');
}
if (apply && process.env.APPLY_LOCAL_CATALOG_FIRST_BATCH !== 'YES') {
  throw new Error('Set APPLY_LOCAL_CATALOG_FIRST_BATCH=YES before applying.');
}

function targetChild(item: SourceItem): string {
  const rule = taxonomy.currentProductAssignment[item.category];
  const child = rule?.overrides?.[item.slug] ?? rule?.child ?? rule?.defaultChild;
  if (!child) throw new Error(`Missing category mapping for ${item.slug}.`);
  return child;
}

const inline = (text: string) => [{ type: 'text' as const, text }];
function description(item: SourceItem, imageUrl: string) {
  const document = parseProductDescription({
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: inline(item.name) },
      {
        type: 'paragraph',
        content: inline(
          `${item.name} thuộc nhóm ${item.category}. Thông tin dưới đây được đối chiếu từ danh mục nguồn; hình ảnh là ảnh tham khảo của đúng mẫu trong danh mục này.`,
        ),
      },
      { type: 'heading', attrs: { level: 3 }, content: inline('Đặc điểm sản phẩm') },
      {
        type: 'bulletList',
        content: item.facts.map((fact) => ({
          type: 'listItem',
          content: [{ type: 'paragraph', content: inline(fact) }],
        })),
      },
      { type: 'image', attrs: { src: imageUrl, alt: `${item.name} — ảnh tham khảo từ Nhà Xinh` } },
      {
        type: 'paragraph',
        content: inline(
          'Ảnh và thông tin mô tả mang tính tham khảo theo nguồn đã lưu; giá bán, tồn kho và các điều kiện mua hàng chưa được thiết lập.',
        ),
      },
    ],
  });
  if (!document) throw new Error(`Description missing: ${item.slug}.`);
  return document;
}

const slugs = new Set<string>();
const codes = new Set<string>();
const imageUrls = new Set<string>();
if (source.items.length !== 30 || taxonomy.categories.length !== 11) {
  throw new Error('Approved 30-item source or 11-root taxonomy changed.');
}
for (const item of source.items) {
  const code = `NX-${item.sourceCode.replace(/\D/g, '')}`;
  if (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug) ||
    !item.name.trim() ||
    !item.facts.length ||
    !item.images.length ||
    item.images.length > 2 ||
    slugs.has(item.slug) ||
    codes.has(code) ||
    !taxonomy.categories.some((root) => root.children.includes(targetChild(item)))
  )
    throw new Error(`Invalid product identity/category: ${item.slug}.`);
  slugs.add(item.slug);
  codes.add(code);
  for (const url of item.images) {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'nhaxinh.com' ||
      !parsed.pathname.startsWith('/wp-content/uploads/') ||
      imageUrls.has(url)
    )
      throw new Error(`Invalid or duplicate source image: ${url}.`);
    imageUrls.add(url);
  }
}
if (
  imageUrls.size !== 57 ||
  taxonomy.categories.reduce((sum, root) => sum + root.children.length, 0) !== 56
) {
  throw new Error('Approved image or child-category count changed.');
}

async function backupIsVerified(): Promise<void> {
  const backup = process.env.LOCAL_CATALOG_BACKUP_FILE;
  const expected = process.env.LOCAL_CATALOG_BACKUP_SHA256;
  if (!backup || !expected || !/^[a-f0-9]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('A verified backup path and SHA-256 are required.');
  }
  const canonical = await realpath(backup);
  const root = await realpath(join(process.env.LOCALAPPDATA, 'Webselling', 'Backups'));
  if (
    !canonical.toLowerCase().startsWith(`${root.toLowerCase()}${sep}`) ||
    !basename(canonical).endsWith('.archive.gz') ||
    (await stat(canonical)).size === 0
  )
    throw new Error('Backup must be a nonempty archive outside Git.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(canonical)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw new Error('Backup hash mismatch.');
}

async function loadImage(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
    throw new Error(`Source image unavailable (${response.status}): ${url}`);
  }
  const size = Number(response.headers.get('content-length') ?? 0);
  if (size > 5 * 1024 * 1024) throw new Error(`Image exceeds 5 MiB: ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error(`Invalid image size: ${url}`);
  // Normalize permitted JPEG/PNG/WebP sources to WebP, keeping the result below 5 MiB.
  const image = sharp(bytes, { failOn: 'error', limitInputPixels: 40_000_000 });
  const info = await image.metadata();
  if (!['webp', 'jpeg', 'png'].includes(info.format ?? '') || (info.pages ?? 1) !== 1) {
    throw new Error(`Unsupported source image: ${url}`);
  }
  const normalized = await image.rotate().webp().toBuffer();
  if (normalized.length > 5 * 1024 * 1024) throw new Error(`Normalized image too large: ${url}`);
  return normalized;
}

async function main(): Promise<void> {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5_000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Unexpected database.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) throw new Error('Writable rs0 primary required.');
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const counts = await Promise.all(
    collections.map(async ({ name }) => ({ name, count: await db.collection(name).countDocuments({}) })),
  );
  const carts = await db
    .collection('carts')
    .find({}, { projection: { items: 1 } })
    .toArray();
  if (
    counts.find((row) => row.name === 'users')?.count !== 8 ||
    counts.some((row) => !['users', 'sessions', 'carts'].includes(row.name) && row.count) ||
    carts.some((cart) => !Array.isArray(cart.items) || cart.items.length !== 0)
  ) {
    throw new Error(`Expected exactly 8 users and empty business collections: ${JSON.stringify(counts)}`);
  }
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      target: 'loopback furniture_dev',
      users: 8,
      roots: 11,
      children: 56,
      products: 30,
      imageAssets: imageUrls.size,
      variants: 0,
      orders: 0,
    }),
  );
  if (!apply) return;
  await backupIsVerified();

  // Download and validate everything before the transaction. No network I/O occurs in it.
  const photos = new Map<string, Buffer>();
  const urls = [...imageUrls];
  for (let index = 0; index < urls.length; index += 4) {
    const batch = urls.slice(index, index + 4);
    const loaded = await Promise.all(batch.map(loadImage));
    batch.forEach((url, offset) => photos.set(url, loaded[offset]!));
  }
  await mongoose.connection.transaction(async (session) => {
    // Refuse a concurrent import rather than overwriting any current catalog.
    if (
      (await Category.exists({}).session(session)) ||
      (await Product.exists({}).session(session)) ||
      (await ProductImageAsset.exists({}).session(session))
    )
      throw new Error('Concurrent or partial catalog import; no data overwritten.');
    const childIds = new Map<string, Types.ObjectId>();
    for (const root of taxonomy.categories) {
      const rootId = new Types.ObjectId();
      await Category.create(
        [
          {
            _id: rootId,
            name: root.name,
            parentId: null,
            isActive: true,
            childCount: root.children.length,
          },
        ],
        { session },
      );
      for (const child of root.children) {
        if (childIds.has(child)) throw new Error(`Ambiguous child category: ${child}`);
        const childId = new Types.ObjectId();
        childIds.set(child, childId);
        await Category.create([{ _id: childId, name: child, parentId: rootId, isActive: true }], { session });
      }
    }
    const assetUrls = new Map<string, string>();
    for (const [url, bytes] of photos) {
      const asset = new ProductImageAsset({
        storageKey: randomBytes(32).toString('hex'),
        imageBytes: bytes,
        contentType: 'image/webp',
        sizeBytes: bytes.length,
        storageState: 'ATTACHED',
      });
      await asset.save({ session });
      assetUrls.set(url, `/api/catalog/images/${asset.id}`);
    }
    for (const item of source.items) {
      const categoryId = childIds.get(targetChild(item));
      const firstImage = assetUrls.get(item.images[0]!);
      if (!categoryId || !firstImage) throw new Error(`Missing category or image: ${item.slug}`);
      const content = description(item, firstImage);
      await Product.create(
        [
          {
            productCode: `NX-${item.sourceCode.replace(/\D/g, '')}`,
            slug: item.slug,
            categoryId,
            name: item.name,
            shortDescription: item.facts.join('; ').slice(0, 500),
            description: descriptionPlainText(content),
            descriptionContent: content,
            images: item.images.map((url, index) => ({
              url: assetUrls.get(url),
              altText: `${item.name} — ảnh ${index + 1}, nguồn Nhà Xinh`,
            })),
            highlights: item.facts.slice(0, 6).filter((fact) => fact.length <= 160),
            specifications: [],
            businessStatus: 'ACTIVE',
          },
        ],
        { session },
      );
      await Category.updateOne({ _id: categoryId }, { $inc: { directProductCount: 1 } }, { session });
    }
  });
  const [categories, products, assets, variants] = await Promise.all([
    Category.countDocuments(),
    Product.find().select('descriptionContent images').lean().exec(),
    ProductImageAsset.countDocuments({ storageState: 'ATTACHED' }),
    db.collection('variants').countDocuments({}),
  ]);
  if (
    categories !== 67 ||
    products.length !== 30 ||
    assets !== 57 ||
    variants !== 0 ||
    products.some((product) => !product.images.length || !product.descriptionContent)
  )
    throw new Error('Import committed but readback failed; investigate before retry.');
  console.log(
    JSON.stringify({
      complete: true,
      categories,
      products: products.length,
      attachedImages: assets,
      variants,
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
