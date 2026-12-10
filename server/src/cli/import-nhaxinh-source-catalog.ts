import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import Variant from '../models/Variant.js';
import { listAdminProducts, listPublicProducts } from '../catalog/catalog-service.js';

type SourceItem = {
  category: string;
  slug: string;
  name: string;
  sourceCode: string;
  priceVnd: string;
  facts: string[];
  images: string[];
};

type SourceManifest = {
  source: string;
  checkedAt: string;
  imageRights: string;
  items: SourceItem[];
};

dotenv.config();

const manifestPath = resolve(process.cwd(), '../docs/catalog-refresh-2026-11/products.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as SourceManifest;
const allowedCategories = new Set(['Sofa', 'Armchair', 'Bàn ăn', 'Ghế ăn', 'Giường', 'Tủ tivi', 'Bàn nước']);

function fail(message: string): never {
  throw new Error(message);
}

function productCodeFor(item: SourceItem): string {
  const sourceDigits = item.sourceCode.replace(/\D/g, '');
  if (!sourceDigits) fail(`Source code is not usable for ${item.slug}.`);
  return `NX-${sourceDigits}`;
}

function skuFor(item: SourceItem): string {
  return `${productCodeFor(item)}-01`;
}

function descriptionFor(item: SourceItem): string {
  const facts = item.facts.join('; ').replace(/[.;\s]+$/, '');
  return `Theo thông tin đã đối chiếu, ${item.name} có các đặc điểm: ${facts}. Mức giá tham khảo được lưu trong biến thể nội bộ. Sản phẩm hiện chưa được mở bán: danh mục và biến thể đang tắt; ảnh chưa được gắn do chưa xác minh quyền sử dụng.`;
}

if (process.env.NODE_ENV !== 'development') fail('Import is limited to NODE_ENV=development.');
if (manifest.source !== 'https://nhaxinh.com' || manifest.items.length !== 30)
  fail('Unexpected source manifest or product count.');
if (manifest.imageRights !== 'UNVERIFIED_NOT_IMPORTED') fail('Image-rights guard mismatch.');

const codes = new Set<string>();
const slugs = new Set<string>();
for (const item of manifest.items) {
  if (!allowedCategories.has(item.category)) fail(`Unapproved category: ${item.category}`);
  if (!/^https:\/\/nhaxinh\.com\/san-pham\/[a-z0-9-]+\/$/.test(`${manifest.source}/san-pham/${item.slug}/`)) {
    fail(`Invalid source slug: ${item.slug}`);
  }
  if (!item.name.trim() || !/^\d+$/.test(item.priceVnd) || BigInt(item.priceVnd) <= 0n)
    fail(`Missing verified name/price: ${item.slug}`);
  if (
    !item.facts.length ||
    !item.images.length ||
    item.images.some((url) => !url.startsWith('https://nhaxinh.com/wp-content/uploads/'))
  ) {
    fail(`Incomplete source facts/image references: ${item.slug}`);
  }
  const code = productCodeFor(item);
  if (codes.has(code) || slugs.has(item.slug)) fail(`Duplicate product identity: ${item.slug}`);
  codes.add(code);
  slugs.add(item.slug);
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
) {
  fail('Refusing import: expected MongoDB loopback rs0 furniture_dev.');
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
try {
  const db = mongoose.connection.db;
  if (!db) fail('MongoDB connection is unavailable.');
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName || hello.setName !== 'rs0' || !hello.isWritablePrimary)
    fail('Expected writable rs0 primary.');

  const [existingProducts, existingCategories, existingVariants, inventoryCount] = await Promise.all([
    Product.find().select('productCode slug').lean().exec(),
    Category.find().select('name isActive').lean().exec(),
    Variant.find().select('sku productId').lean().exec(),
    db.collection('inventorybalances').countDocuments(),
  ]);
  const allowedProductCodes = new Set(manifest.items.map(productCodeFor));
  const allowedSlugs = new Set(manifest.items.map((item) => item.slug));
  const allowedSkus = new Set(manifest.items.map(skuFor));
  const categoryNames = new Set(manifest.items.map((item) => item.category));
  if (
    existingProducts.some(
      (product) => !allowedProductCodes.has(product.productCode) || !allowedSlugs.has(product.slug),
    )
  ) {
    fail('Unexpected existing product found; refusing to modify unrelated catalog data.');
  }
  if (existingVariants.some((variant) => !allowedSkus.has(variant.sku))) {
    fail('Unexpected existing variant found; refusing to modify unrelated catalog data.');
  }
  if (existingCategories.some((category) => !categoryNames.has(category.name))) {
    fail('Unexpected existing category found; refusing to modify unrelated catalog data.');
  }
  if (inventoryCount !== 0) fail('Inventory collection is not empty; refusing catalog import.');
  if (existingProducts.length !== existingVariants.length)
    fail('Partial prior import detected; refusing automatic repair.');

  const categoryIds = new Map<string, Types.ObjectId>();
  const result = {
    productsInserted: 0,
    productsAlreadyImported: 0,
    variantsInserted: 0,
    categoriesInserted: 0,
  };

  await mongoose.connection.transaction(async (session) => {
    for (const name of categoryNames) {
      let category = await Category.findOne({ name, parentId: null }).session(session).exec();
      if (!category) {
        [category] = await Category.create(
          [
            {
              name,
              parentId: null,
              isActive: false,
              childCount: 0,
              directProductCount: 0,
            },
          ],
          { session },
        );
        result.categoriesInserted += 1;
      }
      if (category.isActive)
        fail(`Category ${name} is active; refusing to alter its storefront eligibility.`);
      categoryIds.set(name, category._id);
    }

    for (const item of manifest.items) {
      const productCode = productCodeFor(item);
      const sku = skuFor(item);
      const categoryId = categoryIds.get(item.category);
      if (!categoryId) fail(`Category was not initialized: ${item.category}`);

      let product = await Product.findOne({ productCode }).session(session).exec();
      if (product) {
        if (product.slug !== item.slug || !product.categoryId.equals(categoryId)) {
          fail(`Product identity mismatch for ${productCode}; refusing update.`);
        }
        result.productsAlreadyImported += 1;
      } else {
        [product] = await Product.create(
          [
            {
              productCode,
              slug: item.slug,
              categoryId,
              name: item.name,
              description: descriptionFor(item),
              images: [],
              businessStatus: 'ACTIVE',
            },
          ],
          { session },
        );
        await Category.updateOne({ _id: categoryId }, { $inc: { directProductCount: 1 } }, { session });
        result.productsInserted += 1;
      }

      const existingVariant = await Variant.findOne({ sku }).session(session).exec();
      if (existingVariant) {
        if (!existingVariant.productId.equals(product._id)) fail(`SKU ${sku} belongs to another product.`);
      } else {
        await Variant.create(
          [
            {
              productId: product._id,
              sku,
              attributes: {},
              priceVnd: BigInt(item.priceVnd),
              isActive: false,
              shippingGroupId: null,
            },
          ],
          { session },
        );
        result.variantsInserted += 1;
      }
    }
  });

  const [productsAfter, variantsAfter, inventoryAfter, categoriesAfter] = await Promise.all([
    Product.countDocuments(),
    Variant.countDocuments(),
    db.collection('inventorybalances').countDocuments(),
    Category.countDocuments(),
  ]);
  if (productsAfter !== 30 || variantsAfter !== 30 || inventoryAfter !== 0 || categoriesAfter !== 7) {
    fail(
      `Post-import invariant failed: products=${productsAfter}, variants=${variantsAfter}, inventory=${inventoryAfter}, categories=${categoriesAfter}.`,
    );
  }
  const [adminCatalog, publicCatalog, publicCategories] = await Promise.all([
    listAdminProducts({ page: '1', limit: '50' }),
    listPublicProducts({ page: '1', sort: 'name', direction: 'asc' }),
    Category.find({ isActive: true }).countDocuments().exec(),
  ]);
  if (adminCatalog.totalItems !== 30 || adminCatalog.items.length !== 30)
    fail('Admin catalog read did not return all 30 products.');
  if (publicCatalog.totalItems !== 0 || publicCatalog.items.length !== 0 || publicCategories !== 0) {
    fail('A product or category is unexpectedly exposed on the public storefront.');
  }
  if (
    adminCatalog.items.some(
      (item) => item.images.length !== 0 || item.variants.length !== 1 || item.variants[0]?.isActive,
    )
  ) {
    fail('Draft product guard failed: images or active variants were found.');
  }
  console.log(
    JSON.stringify({
      target: 'furniture_dev / loopback rs0 development',
      ...result,
      productsAfter,
      variantsAfter,
      inventoryAfter,
      categoriesAfter,
      adminCatalogVisible: adminCatalog.totalItems,
      publicCatalogVisible: publicCatalog.totalItems,
      activePublicCategories: publicCategories,
    }),
  );
} finally {
  await mongoose.disconnect();
}
