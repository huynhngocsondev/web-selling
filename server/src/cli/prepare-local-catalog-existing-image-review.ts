// Read-only local review: compare every photo already attached to the 30 first-batch products.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import sharp from 'sharp';
import Product from '../models/Product.js';
import ProductImageAsset from '../models/ProductImageAsset.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });
const uri = process.env.MONGODB_URI;
if (!uri || process.env.NODE_ENV !== 'development') throw new Error('Development local DB only.');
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
  throw new Error('Only loopback furniture_dev is allowed.');
const folder = join(repo, 'docs/catalog-refresh-2026-12');
const thumbs = join(folder, 'old-review-thumbnails');
const rows = JSON.parse(await readFile(join(repo, 'docs/catalog-refresh-2026-11/products.json'), 'utf8')) as {
  items: Array<{ slug: string; name: string; images: string[] }>;
};
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  );

async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  await mkdir(thumbs, { recursive: true });
  const figures: string[] = [];
  for (const source of rows.items) {
    const product = await Product.findOne({ slug: source.slug }).lean().exec();
    if (!product || product.images.length !== source.images.length) {
      throw new Error(`First batch changed: ${source.slug}`);
    }
    const images: string[] = [];
    for (const [index, image] of product.images.entries()) {
      const assetId = image.url.split('/').at(-1);
      const asset = await ProductImageAsset.findById(assetId).select('+imageBytes').lean().exec();
      if (!asset?.imageBytes || asset.storageState !== 'ATTACHED') {
        throw new Error(`Detached image: ${source.slug}/${index}`);
      }
      const name = `${source.slug}-${index + 1}.webp`;
      await writeFile(
        join(thumbs, name),
        await sharp(asset.imageBytes.value()).resize(320, 260, { fit: 'contain' }).webp().toBuffer(),
      );
      images.push(`<div><img src="old-review-thumbnails/${escape(name)}" alt="Ảnh ${index + 1} của ${escape(source.name)}">
        <small>${escape(source.images[index]!.split('/').at(-1)!)}</small></div>`);
    }
    figures.push(`<figure><figcaption><strong>${escape(source.name)}</strong> · ${escape(source.slug)}</figcaption>
      <div class="photos">${images.join('')}</div></figure>`);
  }
  const html = `<!doctype html><html lang="vi"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rà ảnh catalog 30 mẫu cũ</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px;background:#eff2eb;color:#193029}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(480px,1fr));gap:16px}
figure{margin:0;background:white;border:1px solid #b5c8b9;border-radius:8px;overflow:hidden}
figcaption{padding:8px 12px;font-weight:600}.photos{display:flex}.photos>div{min-width:0;flex:1}
img{width:100%;height:230px;object-fit:contain}small{display:block;padding:8px;overflow-wrap:anywhere}
</style><h1>Rà ảnh đã nhập — 30 mẫu/57 asset</h1>
<p>Chỉ đọc ảnh binary MongoDB local; so ảnh phụ với ảnh chính và tên mẫu. Không sửa gallery/asset.</p>
<main>${figures.join('')}</main></html>`;
  await writeFile(join(folder, 'old-review.html'), html);
  console.log(JSON.stringify({ complete: true, products: rows.items.length, assets: 57 }));
}
main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
