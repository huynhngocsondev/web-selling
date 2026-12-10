import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { createCategory } from '../../src/catalog/catalog-service.js';
import Category from '../../src/models/Category.js';
import Product from '../../src/models/Product.js';
import CatalogIdentifierSequence from '../../src/models/CatalogIdentifierSequence.js';
import ProductImageAsset from '../../src/models/ProductImageAsset.js';
import { cleanupExpiredProductImages } from '../../src/catalog/product-image-service.js';
import {
  catalogApiRequest,
  catalogImageUploadRequest,
  createCatalogUser,
  loginCatalogUser,
  startCatalogApiTest,
  stopCatalogApiTest,
  type CatalogTestSession,
} from '../helpers/catalog-api.js';

let imageDirectory = '';
let imageAdminSession: CatalogTestSession;
let imageStaffSession: CatalogTestSession;
let imageCustomerSession: CatalogTestSession;
test.before(async () => {
  imageDirectory = await mkdtemp(join(tmpdir(), 'webselling-catalog-images-'));
  process.env.PRODUCT_IMAGE_UPLOAD_DIR = imageDirectory;
  await startCatalogApiTest();
  const [admin, staff, customer] = await Promise.all([
    createCatalogUser('ADMIN', 'catalog-image-admin@example.test'),
    createCatalogUser('STAFF', 'catalog-image-staff@example.test'),
    createCatalogUser('CUSTOMER', 'catalog-image-customer@example.test'),
  ]);
  [imageAdminSession, imageStaffSession, imageCustomerSession] = await Promise.all([
    loginCatalogUser(admin.email),
    loginCatalogUser(staff.email),
    loginCatalogUser(customer.email),
  ]);
});
test.after(async () => {
  await stopCatalogApiTest();
  if (imageDirectory) await rm(imageDirectory, { recursive: true, force: true });
  delete process.env.PRODUCT_IMAGE_UPLOAD_DIR;
});

test('Admin product creation allocates unique immutable codes and suffixes slugs across concurrent and archived records', async () => {
  const suffix = Date.now().toString(36);
  const root = await createCategory({ name: `Identity root ${suffix}` });
  const leaf = await createCategory({ name: `Identity leaf ${suffix}`, parentId: root.id });
  const payload = {
    name: `Tủ gỗ Đà Lạt ${suffix}`,
    productCode: 'CLIENT-PRODUCT-CODE-MUST-BE-IGNORED',
    slug: `Tủ--gỗ Đà Lạt ${suffix}`,
    categoryId: leaf.id,
    images: [],
  };
  const [firstResponse, secondResponse] = await Promise.all([
    catalogApiRequest('/api/admin/catalog/products', 'POST', payload, imageAdminSession),
    catalogApiRequest('/api/admin/catalog/products', 'POST', payload, imageAdminSession),
  ]);
  assert.equal(firstResponse.status, 201, await firstResponse.clone().text());
  assert.equal(secondResponse.status, 201, await secondResponse.clone().text());
  const first = (
    (await firstResponse.json()) as { product: { id: string; productCode: string; slug: string } }
  ).product;
  const second = (
    (await secondResponse.json()) as { product: { id: string; productCode: string; slug: string } }
  ).product;
  assert.match(first.productCode, /^SP\d{6,}$/);
  assert.match(second.productCode, /^SP\d{6,}$/);
  assert.notEqual(first.productCode, payload.productCode);
  assert.notEqual(second.productCode, payload.productCode);
  assert.notEqual(first.productCode, second.productCode);
  assert.deepEqual(
    new Set([first.slug, second.slug]),
    new Set([`tu-go-da-lat-${suffix}`, `tu-go-da-lat-${suffix}-2`]),
  );

  const rename = await catalogApiRequest(
    `/api/admin/catalog/products/${first.id}`,
    'PATCH',
    { name: `Tủ Đà Lạt renamed ${suffix}` },
    imageAdminSession,
  );
  assert.equal(rename.status, 200, await rename.clone().text());
  const renamed = ((await rename.json()) as { product: { productCode: string; slug: string } }).product;
  assert.equal(renamed.productCode, first.productCode);
  assert.equal(renamed.slug, first.slug);

  const codeChange = await catalogApiRequest(
    `/api/admin/catalog/products/${first.id}`,
    'PATCH',
    { productCode: 'SP999999' },
    imageAdminSession,
  );
  assert.equal(codeChange.status, 400);
  assert.equal((await Product.findById(first.id).lean())?.productCode, first.productCode);

  const archive = await catalogApiRequest(
    `/api/admin/catalog/products/${first.id}/archive`,
    'POST',
    {},
    imageAdminSession,
  );
  assert.equal(archive.status, 200);
  await CatalogIdentifierSequence.updateOne(
    { _id: 'catalog-product-code' },
    { $set: { value: Number(first.productCode.slice(2)) - 1 } },
  );
  const afterArchive = await catalogApiRequest(
    '/api/admin/catalog/products',
    'POST',
    { ...payload, productCode: first.productCode },
    imageAdminSession,
  );
  assert.equal(afterArchive.status, 201, await afterArchive.clone().text());
  const afterArchiveProduct = (
    (await afterArchive.json()) as { product: { productCode: string; slug: string } }
  ).product;
  assert.notEqual(afterArchiveProduct.productCode, first.productCode);
  assert.equal(afterArchiveProduct.slug, `tu-go-da-lat-${suffix}-3`);
});

test('Admin category picker searches full parent paths before paging and excludes unavailable categories', async () => {
  const suffix = Date.now().toString(36);
  const root = await createCategory({ name: `Picker phòng khách ${suffix}` });
  const leaves = await Promise.all(
    Array.from({ length: 12 }, (_, index) =>
      createCategory({ name: `Sofa mẫu ${String(index + 1).padStart(2, '0')} ${suffix}`, parentId: root.id }),
    ),
  );

  const firstPage = await catalogApiRequest(
    `/api/admin/catalog/categories/selectable?q=${encodeURIComponent(root.name)}&page=1&limit=10`,
    'GET',
    undefined,
    imageAdminSession,
  );
  assert.equal(firstPage.status, 200, await firstPage.clone().text());
  const firstBody = (await firstPage.json()) as {
    items: Array<{ id: string; path: string }>;
    page: number;
    totalItems: number;
    totalPages: number;
  };
  assert.equal(firstBody.totalItems, 12);
  assert.equal(firstBody.totalPages, 2);
  assert.equal(firstBody.page, 1);
  assert.equal(firstBody.items.length, 10);
  assert.ok(firstBody.items.every((item) => item.path.startsWith(`${root.name} / `)));
  const secondPage = await catalogApiRequest(
    `/api/admin/catalog/categories/selectable?q=${encodeURIComponent(root.name)}&page=2&limit=10`,
    'GET',
    undefined,
    imageAdminSession,
  );
  const secondBody = (await secondPage.json()) as {
    items: Array<{ id: string }>;
    page: number;
    totalItems: number;
  };
  assert.equal(secondPage.status, 200);
  assert.equal(secondBody.page, 2);
  assert.equal(secondBody.totalItems, 12);
  assert.equal(secondBody.items.length, 2);

  const lastLeaf = leaves[11]!;
  const fullSearch = await catalogApiRequest(
    `/api/admin/catalog/categories/selectable?q=${encodeURIComponent(lastLeaf.name)}&page=1&limit=10`,
    'GET',
    undefined,
    imageAdminSession,
  );
  assert.equal(fullSearch.status, 200);
  const fullSearchBody = (await fullSearch.json()) as {
    items: Array<{ id: string; name: string; path: string }>;
    totalItems: number;
  };
  assert.equal(fullSearchBody.totalItems, 1);
  assert.equal(fullSearchBody.items[0]?.id, lastLeaf.id);
  assert.equal(fullSearchBody.items[0]?.path, `${root.name} / ${lastLeaf.name}`);

  const rootOnly = await createCategory({ name: `Picker root-only ${suffix}` });
  const rootOnlyQuery = await catalogApiRequest(
    `/api/admin/catalog/categories/selectable?q=${encodeURIComponent(rootOnly.name)}`,
    'GET',
    undefined,
    imageAdminSession,
  );
  assert.equal(((await rootOnlyQuery.json()) as { totalItems: number }).totalItems, 0);

  const hiddenRoot = await createCategory({ name: `Picker hidden root ${suffix}` });
  const hiddenLeaf = await createCategory({ name: `Picker hidden leaf ${suffix}`, parentId: hiddenRoot.id });
  await Category.updateOne({ _id: hiddenRoot.id }, { $set: { isActive: false } });
  const hiddenSearch = await catalogApiRequest(
    `/api/admin/catalog/categories/selectable?q=${encodeURIComponent(hiddenLeaf.name)}`,
    'GET',
    undefined,
    imageAdminSession,
  );
  assert.equal(((await hiddenSearch.json()) as { totalItems: number }).totalItems, 0);
  const staffResult = await catalogApiRequest(
    '/api/admin/catalog/categories/selectable',
    'GET',
    undefined,
    imageStaffSession,
  );
  assert.equal(staffResult.status, 403);

  const archivedRoot = await createCategory({ name: `Picker archived root ${suffix}` });
  const archivedLeaf = await createCategory({
    name: `Picker archived leaf ${suffix}`,
    parentId: archivedRoot.id,
  });
  const archivedBranch = await catalogApiRequest(
    `/api/admin/catalog/categories/${archivedRoot.id}/archive`,
    'POST',
    {},
    imageAdminSession,
  );
  assert.equal(archivedBranch.status, 200);
  const archivedSearch = await catalogApiRequest(
    `/api/admin/catalog/categories/selectable?q=${encodeURIComponent(archivedLeaf.name)}`,
    'GET',
    undefined,
    imageAdminSession,
  );
  assert.equal(((await archivedSearch.json()) as { totalItems: number }).totalItems, 0);
});

test('Admin product create/update rechecks archived or no-longer-leaf categories without partial writes', async () => {
  const suffix = Date.now().toString(36);
  const archivedRoot = await createCategory({ name: `Stale archived root ${suffix}` });
  const archivedLeaf = await createCategory({
    name: `Stale archived leaf ${suffix}`,
    parentId: archivedRoot.id,
  });
  assert.equal(
    (
      await catalogApiRequest(
        `/api/admin/catalog/categories/${archivedRoot.id}/archive`,
        'POST',
        {},
        imageAdminSession,
      )
    ).status,
    200,
  );
  const archivedCreate = await catalogApiRequest(
    '/api/admin/catalog/products',
    'POST',
    {
      name: `Stale create ${suffix}`,
      slug: `stale-create-${suffix}`,
      categoryId: archivedLeaf.id,
    },
    imageAdminSession,
  );
  assert.equal(archivedCreate.status, 409);
  assert.equal(await Product.exists({ slug: `stale-create-${suffix}` }), null);

  const root = await createCategory({ name: `Stale child root ${suffix}` });
  const selectedLeaf = await createCategory({ name: `Stale selected leaf ${suffix}`, parentId: root.id });
  const legacyProduct = await Product.create({
    name: `Legacy root product ${suffix}`,
    productCode: `LEGACY-${suffix}`,
    slug: `legacy-root-${suffix}`,
    categoryId: selectedLeaf.id,
    businessStatus: 'DISCONTINUED',
    images: [],
  });
  const newlyAddedChild = new Category({
    name: `Stale nested child ${suffix}`,
    parentId: selectedLeaf.id,
    isActive: true,
  });
  await newlyAddedChild.save();
  await Category.updateOne({ _id: selectedLeaf.id }, { $set: { childCount: 1 } });

  const staleUpdate = await catalogApiRequest(
    `/api/admin/catalog/products/${legacyProduct.id}`,
    'PATCH',
    {
      name: `Legacy root product renamed ${suffix}`,
      categoryId: selectedLeaf.id,
    },
    imageAdminSession,
  );
  assert.equal(staleUpdate.status, 409);
  const unchangedProduct = await Product.findById(legacyProduct.id).lean();
  assert.equal(unchangedProduct?.name, `Legacy root product ${suffix}`);
  assert.equal(String(unchangedProduct?.categoryId), selectedLeaf.id);
});

test('ADMIN manages catalog products while CUSTOMER and STAFF writes are rejected', async () => {
  const categoryRoot = await createCategory({ name: 'Tủ' });
  const category = await createCategory({ name: 'Tủ gỗ sồi', parentId: categoryRoot.id });
  const admin = await createCatalogUser('ADMIN', 'catalog-admin@example.test');
  const staff = await createCatalogUser('STAFF', 'catalog-staff@example.test');
  const customer = await createCatalogUser('CUSTOMER', 'catalog-customer@example.test');
  const adminSession = await loginCatalogUser(admin.email);
  const staffSession = await loginCatalogUser(staff.email);
  const customerSession = await loginCatalogUser(customer.email);
  const input = {
    name: 'Tủ gỗ sồi',
    productCode: 'CLIENT-CODE-IGNORED',
    slug: 'tu-go-soi',
    categoryId: category.id,
    description: 'Mô tả tủ',
    images: [{ url: 'https://assets.example/cabinet.webp', altText: 'Tủ gỗ sồi màu sáng' }],
  };

  assert.equal((await catalogApiRequest('/api/admin/catalog/products', 'POST', input)).status, 401);
  for (const session of [staffSession, customerSession]) {
    assert.equal(
      (await catalogApiRequest('/api/admin/catalog/products', 'POST', input, session)).status,
      403,
    );
    assert.equal(
      (await catalogApiRequest('/api/admin/catalog/categories', 'GET', undefined, session)).status,
      403,
    );
  }
  assert.equal(
    (
      await catalogApiRequest('/api/admin/catalog/products', 'POST', input, {
        ...adminSession,
        csrfToken: 'wrong-token',
      })
    ).status,
    403,
  );
  assert.equal(
    (await catalogApiRequest('/api/admin/catalog/products', 'POST', input, adminSession)).status,
    400,
    'new external image references are rejected',
  );
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  const uploaded = await catalogImageUploadRequest(
    '/api/admin/catalog/images',
    png,
    'image/png',
    adminSession,
  );
  assert.equal(uploaded.status, 201);
  input.images[0]!.url = ((await uploaded.json()) as { url: string }).url;

  const createdResponse = await catalogApiRequest('/api/admin/catalog/products', 'POST', input, adminSession);
  assert.equal(createdResponse.status, 201);
  const created = (await createdResponse.json()) as {
    product: { id: string; categoryId: string; productCode: string; slug: string };
  };
  assert.equal(created.product.categoryId, category.id);
  assert.match(created.product.productCode, /^SP\d{6,}$/);
  assert.notEqual(created.product.productCode, input.productCode);
  const categoriesWithProduct = await catalogApiRequest(
    '/api/admin/catalog/categories',
    'GET',
    undefined,
    adminSession,
  );
  const categoriesWithProductBody = (await categoriesWithProduct.json()) as {
    categories: Array<{ id: string; children: Array<{ id: string; canReceiveChild: boolean }> }>;
  };
  assert.equal(
    categoriesWithProductBody.categories
      .find((item) => item.id === categoryRoot.id)
      ?.children.find((child) => child.id === category.id)?.canReceiveChild,
    false,
  );

  const duplicateSlug = await catalogApiRequest(
    '/api/admin/catalog/products',
    'POST',
    {
      ...input,
      name: 'Tủ khác',
      productCode: 'CLIENT-SECOND-CODE',
    },
    adminSession,
  );
  assert.equal(duplicateSlug.status, 201, await duplicateSlug.clone().text());
  const duplicateSlugBody = (await duplicateSlug.json()) as {
    product: { productCode: string; slug: string };
  };
  assert.match(duplicateSlugBody.product.productCode, /^SP\d{6,}$/);
  assert.notEqual(duplicateSlugBody.product.productCode, created.product.productCode);
  assert.equal(duplicateSlugBody.product.slug, 'tu-go-soi-2');

  const updatedResponse = await catalogApiRequest(
    `/api/admin/catalog/products/${created.product.id}`,
    'PATCH',
    {
      businessStatus: 'DISCONTINUED',
      description: 'Đã cập nhật mô tả',
    },
    adminSession,
  );
  assert.equal(updatedResponse.status, 200);
  const updateBody = (await updatedResponse.json()) as {
    product: { businessStatus: string; description: string };
  };
  assert.equal(updateBody.product.businessStatus, 'DISCONTINUED');
  assert.equal(updateBody.product.description, 'Đã cập nhật mô tả');

  const rename = await catalogApiRequest(
    `/api/admin/catalog/products/${created.product.id}`,
    'PATCH',
    { name: 'Tủ gỗ sồi mới' },
    adminSession,
  );
  assert.equal(rename.status, 200);
  const renameBody = (await rename.json()) as { product: { productCode: string; slug: string } };
  assert.equal(renameBody.product.productCode, created.product.productCode);
  assert.equal(renameBody.product.slug, 'tu-go-soi');
  const codeChange = await catalogApiRequest(
    `/api/admin/catalog/products/${created.product.id}`,
    'PATCH',
    { productCode: 'SP999999' },
    adminSession,
  );
  assert.equal(codeChange.status, 400);

  const targetRoot = await createCategory({ name: 'Tủ đích' });
  const targetCategory = await createCategory({ name: 'Tủ chuyển đến', parentId: targetRoot.id });
  const moved = await catalogApiRequest(
    `/api/admin/catalog/products/${created.product.id}`,
    'PATCH',
    { categoryId: targetCategory.id },
    adminSession,
  );
  assert.equal(moved.status, 200);
  const categoriesAfterMove = await catalogApiRequest(
    '/api/admin/catalog/categories',
    'GET',
    undefined,
    adminSession,
  );
  const categoriesAfterMoveBody = (await categoriesAfterMove.json()) as {
    categories: Array<{ id: string; canReceiveChild: boolean }>;
  };
  assert.equal(
    categoriesAfterMoveBody.categories.find((item) => item.id === categoryRoot.id)?.canReceiveChild,
    true,
  );

  const adminList = await catalogApiRequest(
    '/api/admin/catalog/products?businessStatus=DISCONTINUED',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(adminList.status, 200);
  const listBody = (await adminList.json()) as { items: Array<{ id: string }> };
  assert.ok(listBody.items.some((item) => item.id === created.product.id));
  const limitedList = await catalogApiRequest(
    '/api/admin/catalog/products?limit=10',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(limitedList.status, 200);
  assert.equal(((await limitedList.json()) as { pageSize: number }).pageSize, 10);
  assert.equal(
    (await catalogApiRequest('/api/admin/catalog/products?limit=999', 'GET', undefined, adminSession)).status,
    400,
  );

  const accentlessSearch = await catalogApiRequest(
    '/api/admin/catalog/products?q=tu+go+soi+moi&page=999',
    'GET',
    undefined,
    adminSession,
  );
  assert.equal(accentlessSearch.status, 200);
  const searchedBody = (await accentlessSearch.json()) as {
    items: Array<{ id: string }>;
    page: number;
    totalItems: number;
  };
  assert.equal(searchedBody.totalItems, 1);
  assert.equal(searchedBody.page, 1);
  assert.equal(searchedBody.items[0]?.id, created.product.id);

  const publicList = await catalogApiRequest('/api/catalog/products');
  const publicBody = (await publicList.json()) as { items: Array<{ id: string }> };
  assert.equal(
    publicBody.items.some((item) => item.id === created.product.id),
    false,
  );
});

test('product images upload securely, become public when attached, and reject unsafe or orphan deletes', async () => {
  const png = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#8a7354' } })
    .png()
    .toBuffer();
  assert.equal((await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png')).status, 401);
  assert.equal(
    (await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageStaffSession))
      .status,
    403,
  );
  assert.equal(
    (await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageCustomerSession))
      .status,
    403,
  );
  assert.equal(
    (await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageAdminSession, false))
      .status,
    403,
  );

  const invalid = await catalogImageUploadRequest(
    '/api/admin/catalog/images',
    Buffer.from('not an image'),
    'image/png',
    imageAdminSession,
  );
  assert.equal(invalid.status, 400);
  assert.equal(
    (await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/jpeg', imageAdminSession))
      .status,
    400,
  );
  const oversized = await catalogImageUploadRequest(
    '/api/admin/catalog/images',
    new Uint8Array(5 * 1024 * 1024 + 1),
    'image/png',
    imageAdminSession,
  );
  assert.equal(oversized.status, 413);

  const uploaded = await catalogImageUploadRequest(
    '/api/admin/catalog/images',
    png,
    'image/png',
    imageAdminSession,
  );
  assert.equal(uploaded.status, 201, await uploaded.clone().text());
  const image = (await uploaded.json()) as { url: string; contentType: string; sizeBytes: number };
  assert.match(image.url, /^\/api\/catalog\/images\/[a-f\d]{24}$/);
  assert.equal(image.contentType, 'image/png');
  assert.ok(image.sizeBytes > 0);

  assert.equal((await catalogApiRequest(image.url)).status, 404);

  const categoryRoot = await createCategory({ name: 'Sofa ảnh' });
  const category = await createCategory({ name: 'Sofa ảnh mẫu', parentId: categoryRoot.id });
  const product = await catalogApiRequest(
    '/api/admin/catalog/products',
    'POST',
    {
      name: 'Sofa ảnh mẫu',
      productCode: 'SOFA-IMAGE-01',
      slug: 'sofa-anh-mau',
      categoryId: category.id,
      images: [{ url: image.url, altText: 'Sofa màu nâu' }],
    },
    imageAdminSession,
  );
  assert.equal(product.status, 201, await product.clone().text());
  const productBody = (await product.json()) as { product: { id: string } };
  const variantWithImage = await catalogApiRequest(
    `/api/admin/catalog/products/${productBody.product.id}/variants`,
    'POST',
    {
      priceVnd: '100',
      attributeRows: [{ key: 'color', label: 'Màu sắc', value: 'Nâu' }],
      image: { url: image.url, altText: 'Ghế màu nâu' },
    },
    imageAdminSession,
  );
  assert.equal(variantWithImage.status, 201, await variantWithImage.clone().text());
  const variantBody = (await variantWithImage.json()) as {
    variant: { id: string; image: { url: string; altText: string } };
  };
  assert.deepEqual(variantBody.variant.image, { url: image.url, altText: 'Ghế màu nâu' });
  const publicDetail = await catalogApiRequest('/api/catalog/products/sofa-anh-mau');
  const publicDetailBody = (await publicDetail.json()) as {
    product: { variants: Array<{ id: string; image: { url: string; altText: string } | null }> };
  };
  assert.equal(publicDetail.status, 200);
  assert.equal(
    publicDetailBody.product.variants.find((variant) => variant.id === variantBody.variant.id)?.image?.url,
    image.url,
  );
  const publicImage = await catalogApiRequest(image.url);
  assert.equal(publicImage.status, 200);
  assert.equal(publicImage.headers.get('content-type'), 'image/png');
  assert.equal(publicImage.headers.get('x-content-type-options'), 'nosniff');
  assert.match(publicImage.headers.get('cache-control') ?? '', /immutable/);
  assert.equal((await sharp(Buffer.from(await publicImage.arrayBuffer())).metadata()).format, 'png');
  const removedReference = await catalogApiRequest(
    `/api/admin/catalog/products/${productBody.product.id}`,
    'PATCH',
    { images: [] },
    imageAdminSession,
  );
  assert.equal(removedReference.status, 200);
  assert.equal((await catalogApiRequest(image.url)).status, 200);
  assert.equal(
    (await catalogApiRequest(`/api/admin/catalog/images/${image.url.split('/').pop()}`, 'DELETE')).status,
    401,
  );
  const deleteAttached = await catalogApiRequest(
    `/api/admin/catalog/images/${image.url.split('/').pop()}`,
    'DELETE',
    undefined,
    imageAdminSession,
  );
  assert.equal(deleteAttached.status, 400);
  const clearVariantImage = await catalogApiRequest(
    `/api/admin/catalog/variants/${variantBody.variant.id}`,
    'PATCH',
    { image: null },
    imageAdminSession,
  );
  assert.equal(clearVariantImage.status, 200);
  assert.equal(((await clearVariantImage.json()) as { variant: { image: unknown } }).variant.image, null);

  const orphan = await catalogImageUploadRequest(
    '/api/admin/catalog/images',
    png,
    'image/png',
    imageAdminSession,
  );
  assert.equal(orphan.status, 201);
  const orphanImage = (await orphan.json()) as { url: string };
  const orphanId = orphanImage.url.split('/').pop();
  assert.equal(
    (await catalogApiRequest(`/api/admin/catalog/images/${orphanId}`, 'DELETE', undefined, imageAdminSession))
      .status,
    204,
  );
  assert.equal((await catalogApiRequest(orphanImage.url)).status, 404);
});

test('expired unattached product images are cleaned while attached images are preserved', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#8a7354' } })
    .png()
    .toBuffer();
  const [unattached, attached] = await Promise.all([
    catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageAdminSession),
    catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageAdminSession),
  ]);
  assert.equal(unattached.status, 201);
  assert.equal(attached.status, 201);
  const unattachedImage = (await unattached.json()) as { url: string };
  const attachedImage = (await attached.json()) as { url: string };
  const categoryRoot = await createCategory({ name: 'Sofa ảnh hết hạn' });
  const category = await createCategory({ name: 'Sofa ảnh hết hạn leaf', parentId: categoryRoot.id });
  const product = await catalogApiRequest(
    '/api/admin/catalog/products',
    'POST',
    {
      name: 'Sofa ảnh giữ lại',
      productCode: 'SOFA-IMAGE-02',
      slug: 'sofa-anh-giu-lai',
      categoryId: category.id,
      images: [{ url: attachedImage.url, altText: 'Sofa đã gắn' }],
    },
    imageAdminSession,
  );
  assert.equal(product.status, 201);

  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  const unattachedId = unattachedImage.url.split('/').pop();
  const attachedId = attachedImage.url.split('/').pop();
  const [orphanAsset, attachedAsset] = await Promise.all([
    ProductImageAsset.findById(unattachedId).lean(),
    ProductImageAsset.findById(attachedId).lean(),
  ]);
  assert.ok(orphanAsset && attachedAsset);
  await ProductImageAsset.collection.updateMany(
    { _id: { $in: [orphanAsset._id, attachedAsset._id] } },
    { $set: { createdAt: old } },
  );
  assert.equal(
    await ProductImageAsset.countDocuments({
      _id: { $in: [orphanAsset._id, attachedAsset._id] },
      imageBytes: { $type: 'binData' },
    }),
    2,
  );
  await cleanupExpiredProductImages();

  assert.equal(await ProductImageAsset.exists({ _id: orphanAsset._id }), null);
  assert.equal((await ProductImageAsset.findById(attachedAsset._id).lean())?.storageState, 'ATTACHED');
  await assert.rejects(stat(join(imageDirectory, orphanAsset.storageKey)));
  await assert.rejects(stat(join(imageDirectory, attachedAsset.storageKey)));
  assert.equal((await catalogApiRequest(unattachedImage.url)).status, 404);
  assert.equal((await catalogApiRequest(attachedImage.url)).status, 200);
});
