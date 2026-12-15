import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import ProductImageAsset from '../models/ProductImageAsset.js';
import Variant from '../models/Variant.js';
import InventoryBalance from '../models/InventoryBalance.js';
import { descriptionImageUrls, parseProductDescription } from '../catalog/product-description.js';
import { buildLocalVariantPlan, optionLabel } from './local-variant-plan.js';
import { buildLocalStockPlan } from './local-stock-plan.js';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
dotenv.config({ path: join(repo, 'server', '.env') });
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
  target.password
) {
  throw new Error('Only local furniture_dev may be verified.');
}
const old = JSON.parse(await readFile(join(repo, 'docs/catalog-refresh-2026-11/products.json'), 'utf8')) as {
  items: Array<{ slug: string; name: string; sourceCode: string; images: string[] }>;
};
const reviewed = JSON.parse(
  await readFile(join(repo, 'docs/catalog-refresh-2026-12/approved-products.json'), 'utf8'),
) as {
  items: Array<{
    slug: string;
    name: string;
    sourceCode: string;
    category: string;
    imageUrl: string;
  }>;
};
async function main() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== 'furniture_dev') throw new Error('Unexpected database.');
  const [
    products,
    categories,
    assets,
    users,
    variants,
    balances,
    orders,
    payments,
    reviews,
    movements,
    receipts,
  ] = await Promise.all([
    Product.find().lean().exec(),
    Category.find().select('+directProductCount').lean().exec(),
    ProductImageAsset.find().select('_id storageState').lean().exec(),
    db.collection('users').find({}).sort({ _id: 1 }).toArray(),
    Variant.find().lean().exec(),
    InventoryBalance.find().lean().exec(),
    db.collection('orders').countDocuments(),
    db.collection('payments').countDocuments(),
    db.collection('productreviews').countDocuments(),
    db.collection('inventorymovements').countDocuments(),
    db.collection('inventoryreceipts').countDocuments(),
  ]);
  const userHash = createHash('sha256');
  for (const user of users) userHash.update(mongoose.mongo.BSON.serialize(user));
  const digest = userHash.digest('hex');
  if (
    products.length !== 100 ||
    categories.length !== 67 ||
    assets.length !== 127 ||
    assets.some((asset) => asset.storageState !== 'ATTACHED') ||
    users.length !== 8 ||
    digest !== 'fed19fd158a45bd5b503bbc5f41f559697c4e9fb0de6f01ccac8e35c9bf0980d' ||
    ![0, 234].includes(variants.length) ||
    balances.length !== variants.length ||
    orders ||
    payments ||
    reviews ||
    !((movements === 0 && receipts === 0) || (movements === 234 && receipts === 1))
  )
    throw new Error('Wrong totals or User hash; investigate before further writes.');
  const productBySlug = new Map(products.map((product) => [product.slug, product]));
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const categoryById = new Map(categories.map((category) => [String(category._id), category]));
  const assetIds = new Set(assets.map((asset) => String(asset._id)));
  const usedImageIds = new Set<string>();
  const categoryCounts = new Map<string, number>();
  for (const product of products) {
    if (!product.descriptionContent || product.description.length < 500 || !product.images.length) {
      throw new Error(`Missing public content or gallery for ${product.slug}.`);
    }
    const categoryId = String(product.categoryId);
    if (!categoryById.has(categoryId)) throw new Error(`Missing category for ${product.slug}.`);
    categoryCounts.set(categoryId, (categoryCounts.get(categoryId) ?? 0) + 1);
    const description = parseProductDescription(product.descriptionContent);
    if (!description || descriptionImageUrls(description).length !== 1) {
      throw new Error(`Missing structured description image for ${product.slug}.`);
    }
    for (const image of product.images) {
      const id = image.url.split('/').at(-1)!;
      if (!assetIds.has(id) || usedImageIds.has(id)) {
        throw new Error(`Unattached or shared image in gallery for ${product.slug}.`);
      }
      usedImageIds.add(id);
    }
    if (!product.images.some((image) => descriptionImageUrls(description).includes(image.url))) {
      throw new Error(`Description image not in gallery for ${product.slug}.`);
    }
  }
  for (const category of categories) {
    if (category.directProductCount !== (categoryCounts.get(String(category._id)) ?? 0)) {
      throw new Error(`Category count mismatch for ${category.name}.`);
    }
  }
  // Catalog removals intentionally retain binary assets; these two were attached in the first batch
  // but their Fern/blue gallery entries were removed after visual review.
  const retainedRemovedAssets = ['6b1c0d8440e5143a37e33ba5', '6b1c0d8440e5143a37e33ba7'];
  const unused = [...assetIds].filter((id) => !usedImageIds.has(id)).sort();
  if (JSON.stringify(unused) !== JSON.stringify(retainedRemovedAssets)) {
    throw new Error(`Unexpected unreferenced image assets: ${JSON.stringify(unused)}.`);
  }
  for (const item of old.items) {
    const product = productBySlug.get(item.slug);
    if (
      !product ||
      product.name !== item.name ||
      product.productCode !== `NX-${item.sourceCode.replace(/\D/g, '')}`
    ) {
      throw new Error(`Old product changed: ${item.slug}.`);
    }
  }
  for (const item of reviewed.items) {
    const product = productBySlug.get(item.slug);
    if (!product) throw new Error(`Reviewed product missing: ${item.slug}.`);
    const matches = {
      name: product.name === item.name,
      code: product.productCode === `NX-${item.sourceCode.replace(/\D/g, '')}`,
      category: categoryById.get(String(product.categoryId))?.name === item.category,
      image: product.images.length === 1,
      specifications: product.specifications.length > 0,
      description: product.description.length >= 650,
    };
    if (Object.values(matches).some((value) => !value)) {
      throw new Error(`Reviewed product mismatch: ${item.slug} (${JSON.stringify(matches)}).`);
    }
  }
  if (variants.length) {
    const plan = buildLocalVariantPlan(
      products.map((product) => ({
        id: String(product._id),
        code: product.productCode,
        slug: product.slug,
        category: categoryById.get(String(product.categoryId))?.name ?? '',
      })),
    );
    const planned = new Map(plan.map((item) => [item.sku, item]));
    const balanceByVariant = new Map(balances.map((balance) => [String(balance.variantId), balance]));
    const stockPlan = receipts
      ? buildLocalStockPlan(
          variants.map((variant) => ({
            id: String(variant._id),
            productId: String(variant.productId),
            productCode: productById.get(String(variant.productId))?.productCode ?? '',
            sku: variant.sku,
          })),
        )
      : [];
    const stockById = new Map(stockPlan.map((line) => [line.variantId, line.quantity]));
    if (new Set(variants.map((variant) => variant.sku)).size !== 234) throw new Error('Duplicate SKU.');
    for (const variant of variants) {
      const expected = planned.get(variant.sku);
      const balance = balanceByVariant.get(String(variant._id));
      if (!expected || !balance) throw new Error(`Missing planned variant/balance: ${variant.sku}.`);
      const checks = {
        product: String(variant.productId) === expected.productId,
        option: variant.attributes.option === expected.option,
        label: variant.attributeLabels.option === (receipts ? 'Phối màu' : optionLabel),
        onlyOption: Object.keys(variant.attributes).length === 1,
        onlyLabel: Object.keys(variant.attributeLabels).length === 1,
        price: variant.priceVnd.toString() === expected.priceVnd,
        active: variant.isActive && !variant.isArchived,
        noImage: !variant.image,
        openingState: balance.openingStatus === (receipts ? 'OPENING_RECORDED' : 'OPENING_PENDING'),
        stock:
          balance.onHand.toString() === String(stockById.get(String(variant._id)) ?? 0) &&
          balance.reserved.toString() === '0',
      };
      if (Object.values(checks).some((value) => !value)) {
        throw new Error(`Unexpected variant or balance: ${variant.sku} ${JSON.stringify(checks)}.`);
      }
    }
  }
  console.log(
    JSON.stringify({
      verified: true,
      products: products.length,
      oldProducts: old.items.length,
      reviewedProducts: reviewed.items.length,
      withSpecs: products.filter((product) => product.specifications.length).length,
      categories: categories.length,
      attachedAssets: assets.length,
      uniqueGalleryImages: usedImageIds.size,
      retainedRemovedAssets: unused.length,
      usersUnchanged: true,
      variants: variants.length,
      balances: balances.length,
      stockUnits: balances.reduce((sum, balance) => sum + Number(balance.onHand), 0),
      orders,
      payments,
      reviews,
      movements,
      receipts,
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
