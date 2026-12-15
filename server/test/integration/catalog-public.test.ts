import assert from 'node:assert/strict';
import test from 'node:test';
import Category from '../../src/models/Category.js';
import Product from '../../src/models/Product.js';
import sharp from 'sharp';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import Variant from '../../src/models/Variant.js';
import {
  createCategory,
  createProduct,
  createVariant,
  getPublicProduct,
  listPublicProducts,
  listAdminProducts,
} from '../../src/catalog/catalog-service.js';
import { uploadProductImage } from '../../src/catalog/product-image-service.js';
import { catalogApiRequest, startCatalogApiTest, stopCatalogApiTest } from '../helpers/catalog-api.js';

test.before(startCatalogApiTest);
test.after(stopCatalogApiTest);

test('public catalog visibility is independent from stock and reports status without exposing quantities', async () => {
  const root = await createCategory({ name: 'Sofa' });
  const leaf = await createCategory({ name: 'Sofa vải', parentId: root.id });
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  const image = await uploadProductImage(png, 'image/png');
  const active = await createProduct({
    name: 'Sofa Milano',
    productCode: 'SOF-MIL',
    slug: 'sofa-milano',
    categoryId: leaf.id,
    description: 'Sofa kiểm thử',
    images: [{ url: image.url, altText: 'Sofa vải xám' }],
  });
  await createVariant(active.id, {
    sku: 'SOF-MIL-ACTIVE',
    attributes: { material: 'Vải' },
    priceVnd: '8000000',
  });
  await createVariant(active.id, {
    sku: 'SOF-MIL-INACTIVE',
    attributes: { material: 'Da' },
    priceVnd: '7000000',
    isActive: false,
  });
  const activeVariant = await Variant.findOne({ sku: 'SOF-MIL-ACTIVE' }).lean().exec();
  assert.ok(activeVariant);
  await InventoryBalance.updateOne(
    { variantId: activeVariant._id },
    { $set: { openingStatus: 'OPENING_RECORDED', onHand: 0n, reserved: 0n } },
  ).exec();
  const discontinued = await createProduct({
    name: 'Sofa cũ',
    productCode: 'SOF-OLD',
    slug: 'sofa-cu',
    categoryId: leaf.id,
    businessStatus: 'DISCONTINUED',
  });
  await createVariant(discontinued.id, { sku: 'SOF-OLD-01', priceVnd: '0' });

  for (let index = 1; index <= 12; index += 1) {
    await createProduct({
      name: `Ghế thử ${index}`,
      productCode: `TEST-${index}`,
      slug: `ghe-thu-${index}`,
      categoryId: leaf.id,
    });
  }

  const adminFirst = await listAdminProducts({ limit: '10' });
  const adminSecond = await listAdminProducts({ limit: '10', page: '2' });
  assert.equal(adminFirst.items.length, 10);
  assert.equal(adminFirst.pageSize, 10);
  assert.equal(adminSecond.items.length, 4);
  assert.equal(adminSecond.totalItems, 14);
  assert.deepEqual(
    adminFirst.items.map((product) => product.name),
    Array.from({ length: 10 }, (_, index) => `Ghế thử ${12 - index}`),
  );
  assert.deepEqual(
    adminSecond.items.map((product) => product.name),
    ['Ghế thử 2', 'Ghế thử 1', 'Sofa cũ', 'Sofa Milano'],
  );
  assert.deepEqual(
    (await listAdminProducts({ q: 'Ghế thử', limit: '10' })).items.map((product) => product.name),
    Array.from({ length: 10 }, (_, index) => `Ghế thử ${12 - index}`),
  );
  await Product.updateOne({ _id: adminSecond.items.at(-1)?.id }, { $set: { name: 'Sofa Milano sửa' } });
  assert.equal((await listAdminProducts({ limit: '10' })).items[0]?.name, 'Ghế thử 12');
  assert.equal((await listAdminProducts({})).pageSize, 12);
  await assert.rejects(() => listAdminProducts({ limit: '999' }));

  const categoryResponse = await catalogApiRequest('/api/catalog/categories');
  assert.equal(categoryResponse.status, 200);
  const categoryBody = (await categoryResponse.json()) as {
    categories: Array<{ id: string; children: Array<{ id: string }> }>;
  };
  assert.equal(categoryBody.categories[0]?.id, root.id);
  assert.equal(categoryBody.categories[0]?.children[0]?.id, leaf.id);

  const byParent = await catalogApiRequest(
    `/api/catalog/products?categoryId=${root.id}&sort=price&direction=asc`,
  );
  assert.equal(byParent.status, 200);
  const firstPage = (await byParent.json()) as {
    items: Array<Record<string, unknown>>;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  assert.equal(firstPage.pageSize, 12);
  assert.equal(firstPage.totalItems, 13);
  assert.equal(firstPage.totalPages, 2);
  const productFrom = firstPage.items.find((item) => item.slug === 'sofa-milano');
  assert.equal(productFrom?.startingPriceVnd, '8000000');
  assert.equal(productFrom?.hasPriceRange, false);
  assert.equal(productFrom?.availability, 'OUT_OF_STOCK');
  assert.equal('variants' in (productFrom ?? {}), false);
  assert.equal(JSON.stringify(firstPage).match(/onHand|reserved|stockQuantity|inventoryBalance/gi), null);

  const secondPage = await catalogApiRequest(`/api/catalog/products?categoryId=${leaf.id}&page=2`);
  const secondPageBody = (await secondPage.json()) as { items: unknown[] };
  assert.equal(secondPageBody.items.length, 1);

  const bySku = await catalogApiRequest('/api/catalog/products?q=SOF-MIL-INACTIVE');
  const bySkuBody = (await bySku.json()) as { items: Array<{ slug: string }> };
  assert.ok(bySkuBody.items.some((item) => item.slug === active.slug));

  for (const query of ['status=DISCONTINUED', 'businessStatus=DISCONTINUED', 'variantActive=false']) {
    const forbiddenStatus = await catalogApiRequest(`/api/catalog/products?${query}`);
    assert.equal(forbiddenStatus.status, 400);
  }

  const directDiscontinued = await catalogApiRequest(`/api/catalog/products/${discontinued.slug}`);
  assert.equal(directDiscontinued.status, 200);
  const directBody = (await directDiscontinued.json()) as {
    product: {
      businessStatus: string;
      availability: string;
      variants: Array<{ isActive: boolean; availability?: string }>;
    };
  };
  assert.equal(directBody.product.businessStatus, 'DISCONTINUED');
  assert.equal(directBody.product.availability, 'STOCK_NOT_CONFIRMED');

  const activeDetail = await catalogApiRequest(`/api/catalog/products/${active.slug}`);
  const activeDetailBody = (await activeDetail.json()) as {
    product: { availability: string; variants: Array<{ sku: string; availability?: string }> };
  };
  assert.equal(activeDetailBody.product.availability, 'OUT_OF_STOCK');
  assert.equal(
    activeDetailBody.product.variants.find((variant) => variant.sku === 'SOF-MIL-ACTIVE')?.availability,
    'OUT_OF_STOCK',
  );
  assert.equal(
    activeDetailBody.product.variants.find((variant) => variant.sku === 'SOF-MIL-INACTIVE')?.availability,
    undefined,
  );
  assert.equal(
    JSON.stringify(activeDetailBody).match(/onHand|reserved|stockQuantity|inventoryBalance/gi),
    null,
  );

  await Category.updateOne({ _id: root.id }, { $set: { isActive: false } });
  const hiddenCategories = await catalogApiRequest('/api/catalog/categories');
  assert.equal(((await hiddenCategories.json()) as { categories: unknown[] }).categories.length, 0);
  assert.equal((await catalogApiRequest(`/api/catalog/products/${active.slug}`)).status, 404);
  assert.equal((await catalogApiRequest(`/api/catalog/products/${discontinued.slug}`)).status, 404);
  const storedChild = await Category.findById(leaf.id);
  const storedProduct = await Product.findById(active.id);
  assert.equal(storedChild?.isActive, true);
  assert.equal(storedProduct?.businessStatus, 'ACTIVE');

  await Category.updateOne({ _id: root.id }, { $set: { isActive: true } });
  const visibleAgain = await catalogApiRequest(`/api/catalog/products/${active.slug}`);
  assert.equal(visibleAgain.status, 200);
  const rawChild = await getPublicProduct(active.slug).catch((error: unknown) => error);
  assert.equal((rawChild as { product?: { businessStatus?: string } }).product?.businessStatus, 'ACTIVE');

  const emptySearch = await listPublicProducts({ q: 'no-match-catalog-query' });
  assert.equal(emptySearch.totalItems, 0);
});
