import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Variant from '../models/Variant.js';

type SourceItem = {
  category: string;
  slug: string;
  name: string;
  sourceCode: string;
  images: string[];
};

type SourceManifest = {
  source: string;
  items: SourceItem[];
};

dotenv.config();

function fail(message: string): never {
  throw new Error(message);
}

const manifestPath = resolve(process.cwd(), '../docs/catalog-refresh-2026-11/products.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as SourceManifest;
if (process.env.NODE_ENV !== 'development') fail('Storefront activation is limited to NODE_ENV=development.');
if (manifest.source !== 'https://nhaxinh.com' || manifest.items.length !== 30)
  fail('Unexpected source manifest or product count.');

const categoryNames = new Set(manifest.items.map((item) => item.category));
const slugs = new Set(manifest.items.map((item) => item.slug));
if (categoryNames.size !== 7 || slugs.size !== 30)
  fail('Source manifest contains unexpected duplicate catalog identity.');
for (const item of manifest.items) {
  if (!item.images.length || item.images.length > 2) fail(`Invalid source image count for ${item.slug}.`);
  if (new Set(item.images).size !== item.images.length) fail(`Duplicate image URL for ${item.slug}.`);
  if (
    item.images.some((url) => {
      try {
        const parsed = new URL(url);
        return (
          parsed.protocol !== 'https:' ||
          parsed.hostname !== 'nhaxinh.com' ||
          !parsed.pathname.startsWith('/wp-content/uploads/')
        );
      } catch {
        return true;
      }
    })
  )
    fail(`Refusing non-Nha Xinh or invalid image reference for ${item.slug}.`);
}

const uri = process.env.MONGODB_URI;
if (!uri) fail('MONGODB_URI is required.');
const parsedUri = new URL(uri);
const dbName = decodeURIComponent(parsedUri.pathname.slice(1).split('/')[0] ?? '');
if (
  parsedUri.hostname !== '127.0.0.1' ||
  parsedUri.port !== '27017' ||
  parsedUri.searchParams.get('replicaSet') !== 'rs0' ||
  dbName !== 'furniture_dev'
)
  fail('Refusing activation: expected MongoDB loopback rs0 furniture_dev.');

await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
try {
  const db = mongoose.connection.db;
  if (!db) fail('MongoDB connection is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || !hello.isWritablePrimary) fail('Expected writable rs0 primary.');

  const [products, categories, variants, inventoryCount, orderCount] = await Promise.all([
    Product.find().select('slug productCode name businessStatus categoryId images').lean().exec(),
    Category.find().select('name parentId isActive').lean().exec(),
    Variant.find().select('sku productId isActive').lean().exec(),
    db.collection('inventorybalances').find().toArray(),
    db.collection('orders').countDocuments(),
  ]);
  if (products.length !== 30 || categories.length !== 7 || variants.length !== 30) {
    fail(
      `Unexpected current catalog size: products=${products.length}, categories=${categories.length}, variants=${variants.length}.`,
    );
  }
  const inventory = inventoryCount;
  if (orderCount !== 0) fail(`Refusing activation: expected no orders; found ${orderCount}.`);
  if (products.some((product) => !slugs.has(product.slug) || product.businessStatus !== 'ACTIVE')) {
    fail('Unexpected product or non-active business state found; refusing to modify.');
  }
  if (categories.some((category) => !categoryNames.has(category.name)))
    fail('Unexpected category found; refusing to modify.');
  if (categories.some((category) => category.parentId))
    fail('Unexpected nested category found; refusing to modify.');
  if (variants.length !== products.length) fail('Expected exactly one imported variant per source product.');

  const itemBySlug = new Map(manifest.items.map((item) => [item.slug, item]));
  const productBySlug = new Map(products.map((product) => [product.slug, product]));
  if ([...productBySlug.keys()].some((slug) => !itemBySlug.has(slug)))
    fail('Database contains an unexpected product.');
  const categoryByName = new Map(categories.map((category) => [category.name, category]));
  const variantByProduct = new Map(variants.map((variant) => [String(variant.productId), variant]));
  if (
    products.some((product) => {
      const item = itemBySlug.get(product.slug);
      const expectedProductCode = `NX-${item?.sourceCode.replace(/\D/g, '')}`;
      const variant = variantByProduct.get(String(product._id));
      return (
        !item ||
        product.productCode !== expectedProductCode ||
        !variant ||
        variant.sku !== `${expectedProductCode}-01` ||
        !categoryByName.has(item.category)
      );
    })
  )
    fail('Imported product/SKU/category identity does not match the source manifest.');
  const expectedVariantIds = new Set(variants.map((variant) => String(variant._id)));
  if (
    inventory.length !== variants.length ||
    inventory.some(
      (balance) =>
        !expectedVariantIds.has(String(balance.variantId)) ||
        balance.openingStatus !== 'OPENING_PENDING' ||
        String(balance.onHand) !== '0' ||
        String(balance.reserved) !== '0',
    ) ||
    new Set(inventory.map((balance) => String(balance.variantId))).size !== variants.length
  )
    fail('Refusing activation: stock must be unrecorded (one zero OPENING_PENDING balance per SKU).');

  const alreadyActive =
    categories.every((category) => category.isActive) &&
    variants.every((variant) => variant.isActive) &&
    products.every((product) => {
      const item = itemBySlug.get(product.slug)!;
      return (
        product.images.length === item.images.length &&
        item.images.every((url, index) => product.images[index]?.url === url)
      );
    });
  if (alreadyActive) {
    console.log(
      JSON.stringify({
        target: 'furniture_dev / loopback rs0 development',
        status: 'already-active',
        products: 30,
      }),
    );
  } else {
    if (categories.some((category) => category.isActive) || variants.some((variant) => variant.isActive)) {
      fail('Partial prior activation detected; refusing automatic repair.');
    }
    if (products.some((product) => product.images.length > 0)) {
      fail('Partial image attachment detected; refusing to overwrite product images.');
    }

    await mongoose.connection.transaction(async (session) => {
      for (const category of categories) {
        const doc = await Category.findOne({ name: category.name, parentId: null }).session(session).exec();
        if (!doc) fail(`Missing category ${category.name}.`);
        doc.isActive = true;
        await doc.save({ session });
      }
      for (const product of products) {
        const item = itemBySlug.get(product.slug);
        if (!item) fail(`Missing source entry for ${product.slug}.`);
        const doc = await Product.findById(product._id).session(session).exec();
        if (!doc || !doc.categoryId.equals(product.categoryId))
          fail(`Product identity changed for ${product.slug}.`);
        doc.set(
          'images',
          item.images.map((url, index) => ({
            url,
            altText: `${item.name} — ảnh ${index + 1}, nguồn Nhà Xinh`,
          })),
        );
        await doc.save({ session });
        const variant = variantByProduct.get(String(product._id));
        if (!variant) fail(`Missing variant for ${product.slug}.`);
        const variantDoc = await Variant.findById(variant._id).session(session).exec();
        if (!variantDoc || !variantDoc.productId.equals(product._id))
          fail(`Variant ownership changed for ${product.slug}.`);
        variantDoc.isActive = true;
        await variantDoc.save({ session });
      }
    });
    console.log(
      JSON.stringify({
        target: 'furniture_dev / loopback rs0 development',
        status: 'activated',
        products: 30,
        categories: categoryByName.size,
        variants: variants.length,
        imagesAttached: manifest.items.reduce((sum, item) => sum + item.images.length, 0),
        productsWithOneImage: manifest.items
          .filter((item) => item.images.length === 1)
          .map((item) => item.slug),
        imagesExternal: true,
        inventoryChanged: 0,
        openingPendingBalances: inventory.length,
      }),
    );
  }
} finally {
  await mongoose.disconnect();
}
