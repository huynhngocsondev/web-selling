// Remove two first-batch gallery entries whose subjects do not match the product.
// The binary assets are retained, per the catalog's existing remove-image policy.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Product from '../models/Product.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import { descriptionImageUrls, parseProductDescription } from '../catalog/product-description.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Local development only.');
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
)
  throw new Error('Only local rs0/furniture_dev allowed.');
const corrections = [
  {
    slug: 'sofa-loveseats-vintage-mansion',
    reason: 'Second source image is named Sofa Loveseat Fern, a different model.',
  },
  {
    slug: 'sofa-penny-3-cho-vai-mb2032-21',
    reason: 'Second image is a blue sofa, not the listed light-grey fabric.',
  },
];
const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((arg) => !['--apply', '--dry-run'].includes(arg))) {
  throw new Error('Usage: --dry-run | --apply');
}

async function verifiedBackup() {
  const file = process.env.LOCAL_CATALOG_BACKUP_FILE;
  const expected = process.env.LOCAL_CATALOG_BACKUP_SHA256;
  if (!file || !expected || !/^[a-f0-9]{64}$/.test(expected) || !process.env.LOCALAPPDATA) {
    throw new Error('Fresh verified backup required.');
  }
  const canonical = await realpath(file);
  const folder = await realpath(join(process.env.LOCALAPPDATA, 'Webselling', 'Backups'));
  if (
    !canonical.toLowerCase().startsWith(`${folder.toLowerCase()}${sep}`) ||
    !basename(canonical).endsWith('.archive.gz') ||
    (await stat(canonical)).size < 1024
  )
    throw new Error('Backup must be outside Git.');
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(canonical)) hash.update(bytes);
  if (hash.digest('hex') !== expected) throw new Error('Backup checksum mismatch.');
}

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Wrong database.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) throw new Error('Wrong replica set.');
  if ((await Product.countDocuments()) !== 100 || (await ProductImageAsset.countDocuments()) !== 127) {
    throw new Error('Catalog import is not fully committed; do not correct yet.');
  }
  const checked: Array<{
    slug: string;
    remove: string;
    keep: string;
    keepAlt: string;
    updatedAt: Date;
    content: NonNullable<ReturnType<typeof parseProductDescription>>;
    reason: string;
  }> = [];
  for (const { slug, reason } of corrections) {
    const product = await Product.findOne({ slug }).lean().exec();
    if (!product || product.images.length !== 2 || !product.descriptionContent) {
      throw new Error(`Unexpected gallery for ${slug}.`);
    }
    const parsed = parseProductDescription(product.descriptionContent);
    const descriptionUrls = descriptionImageUrls(parsed);
    if (descriptionUrls.length !== 1 || descriptionUrls[0] !== product.images[1]!.url || !parsed) {
      throw new Error(`Unexpected image in description for ${slug}.`);
    }
    const content = {
      ...parsed,
      content: parsed.content.map((node) =>
        node.type === 'image'
          ? { ...node, attrs: { src: product.images[0]!.url, alt: product.images[0]!.altText } }
          : node,
      ),
    };
    checked.push({
      slug,
      remove: product.images[1]!.url,
      keep: product.images[0]!.url,
      keepAlt: product.images[0]!.altText,
      updatedAt: product.updatedAt,
      content,
      reason,
    });
  }
  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      checked: checked.map(({ slug, remove, keep, reason }) => ({ slug, remove, keep, reason })),
    }),
  );
  if (!apply) return;
  if (process.env.APPLY_LOCAL_CATALOG_GALLERY_CORRECTION !== 'YES') {
    throw new Error('Set APPLY_LOCAL_CATALOG_GALLERY_CORRECTION=YES.');
  }
  await verifiedBackup();
  await mongoose.connection.transaction(async (session) => {
    for (const { slug, remove, keep, keepAlt, updatedAt, content } of checked) {
      const result = await Product.updateOne(
        { slug, updatedAt, 'images.0.url': keep, 'images.1.url': remove, images: { $size: 2 } },
        { $set: { images: [{ url: keep, altText: keepAlt }], descriptionContent: content } },
        { session },
      );
      if (result.modifiedCount !== 1) throw new Error(`Concurrent gallery change: ${slug}`);
    }
  });
  for (const { slug, remove, keep } of checked) {
    const product = await Product.findOne({ slug }).lean().exec();
    if (
      !product ||
      product.images.length !== 1 ||
      product.images.some((image) => image.url === remove) ||
      descriptionImageUrls(parseProductDescription(product.descriptionContent))[0] !== keep
    ) {
      throw new Error(`Correction readback failed: ${slug}`);
    }
  }
  console.log(
    JSON.stringify({ corrected: checked.map(({ slug, remove }) => ({ slug, removedFromGallery: remove })) }),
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
