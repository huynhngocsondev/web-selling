import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { createCategory } from '../../src/catalog/catalog-service.js';
import ProductImageAsset from '../../src/models/ProductImageAsset.js';
import { cleanupExpiredProductImages } from '../../src/catalog/product-image-service.js';
import { catalogApiRequest, catalogImageUploadRequest, createCatalogUser, loginCatalogUser, startCatalogApiTest, stopCatalogApiTest, type CatalogTestSession } from '../helpers/catalog-api.js';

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

test('ADMIN manages catalog products while CUSTOMER and STAFF writes are rejected', async () => {
  const category = await createCategory({ name: 'Tủ' });
  const admin = await createCatalogUser('ADMIN', 'catalog-admin@example.test');
  const staff = await createCatalogUser('STAFF', 'catalog-staff@example.test');
  const customer = await createCatalogUser('CUSTOMER', 'catalog-customer@example.test');
  const adminSession = await loginCatalogUser(admin.email);
  const staffSession = await loginCatalogUser(staff.email);
  const customerSession = await loginCatalogUser(customer.email);
  const input = {
    name: 'Tủ gỗ sồi', productCode: 'CAB-OAK-01', slug: 'tu-go-soi', categoryId: category.id,
    description: 'Mô tả tủ', images: [{ url: 'https://assets.example/cabinet.webp', altText: 'Tủ gỗ sồi màu sáng' }],
  };

  assert.equal((await catalogApiRequest('/api/admin/catalog/products', 'POST', input)).status, 401);
  for (const session of [staffSession, customerSession]) {
    assert.equal((await catalogApiRequest('/api/admin/catalog/products', 'POST', input, session)).status, 403);
    assert.equal((await catalogApiRequest('/api/admin/catalog/categories', 'GET', undefined, session)).status, 403);
  }
  assert.equal((await catalogApiRequest('/api/admin/catalog/products', 'POST', input, { ...adminSession, csrfToken: 'wrong-token' })).status, 403);

  const createdResponse = await catalogApiRequest('/api/admin/catalog/products', 'POST', input, adminSession);
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json() as { product: { id: string; categoryId: string; productCode: string; slug: string } };
  assert.equal(created.product.categoryId, category.id);
  assert.equal(created.product.productCode, input.productCode);
  const categoriesWithProduct = await catalogApiRequest('/api/admin/catalog/categories', 'GET', undefined, adminSession);
  const categoriesWithProductBody = await categoriesWithProduct.json() as { categories: Array<{ id: string; canReceiveChild: boolean }> };
  assert.equal(categoriesWithProductBody.categories.find((item) => item.id === category.id)?.canReceiveChild, false);

  const duplicateCode = await catalogApiRequest('/api/admin/catalog/products', 'POST', {
    ...input, name: 'Tủ khác', slug: 'tu-khac',
  }, adminSession);
  assert.equal(duplicateCode.status, 409);
  const duplicateSlug = await catalogApiRequest('/api/admin/catalog/products', 'POST', {
    ...input, name: 'Tủ khác', productCode: 'CAB-OAK-02',
  }, adminSession);
  assert.equal(duplicateSlug.status, 409);

  const updatedResponse = await catalogApiRequest(`/api/admin/catalog/products/${created.product.id}`, 'PATCH', {
    businessStatus: 'DISCONTINUED', description: 'Đã cập nhật mô tả',
  }, adminSession);
  assert.equal(updatedResponse.status, 200);
  const updateBody = await updatedResponse.json() as { product: { businessStatus: string; description: string } };
  assert.equal(updateBody.product.businessStatus, 'DISCONTINUED');
  assert.equal(updateBody.product.description, 'Đã cập nhật mô tả');

  const targetCategory = await createCategory({ name: 'Tủ chuyển đến' });
  const moved = await catalogApiRequest(`/api/admin/catalog/products/${created.product.id}`, 'PATCH', { categoryId: targetCategory.id }, adminSession);
  assert.equal(moved.status, 200);
  const categoriesAfterMove = await catalogApiRequest('/api/admin/catalog/categories', 'GET', undefined, adminSession);
  const categoriesAfterMoveBody = await categoriesAfterMove.json() as { categories: Array<{ id: string; canReceiveChild: boolean }> };
  assert.equal(categoriesAfterMoveBody.categories.find((item) => item.id === category.id)?.canReceiveChild, true);

  const adminList = await catalogApiRequest('/api/admin/catalog/products?businessStatus=DISCONTINUED', 'GET', undefined, adminSession);
  assert.equal(adminList.status, 200);
  const listBody = await adminList.json() as { items: Array<{ id: string }> };
  assert.equal(listBody.items.length, 1);
  assert.equal(listBody.items[0]?.id, created.product.id);
  const limitedList = await catalogApiRequest('/api/admin/catalog/products?limit=10', 'GET', undefined, adminSession);
  assert.equal(limitedList.status, 200);
  assert.equal(((await limitedList.json()) as { pageSize: number }).pageSize, 10);
  assert.equal((await catalogApiRequest('/api/admin/catalog/products?limit=999', 'GET', undefined, adminSession)).status, 400);

  const accentlessSearch = await catalogApiRequest('/api/admin/catalog/products?q=tu+go+soi&page=999', 'GET', undefined, adminSession);
  assert.equal(accentlessSearch.status, 200);
  const searchedBody = await accentlessSearch.json() as { items: Array<{ id: string }>; page: number; totalItems: number };
  assert.equal(searchedBody.totalItems, 1);
  assert.equal(searchedBody.page, 1);
  assert.equal(searchedBody.items[0]?.id, created.product.id);

  const publicList = await catalogApiRequest('/api/catalog/products');
  const publicBody = await publicList.json() as { items: Array<{ id: string }> };
  assert.equal(publicBody.items.some((item) => item.id === created.product.id), false);
});

test('product images upload securely, become public when attached, and reject unsafe or orphan deletes', async () => {
  const png = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#8a7354' } }).png().toBuffer();
  assert.equal((await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png')).status, 401);
  assert.equal((await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageStaffSession)).status, 403);
  assert.equal((await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageCustomerSession)).status, 403);
  assert.equal((await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageAdminSession, false)).status, 403);

  const invalid = await catalogImageUploadRequest('/api/admin/catalog/images', Buffer.from('not an image'), 'image/png', imageAdminSession);
  assert.equal(invalid.status, 400);
  assert.equal((await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/jpeg', imageAdminSession)).status, 400);
  const oversized = await catalogImageUploadRequest('/api/admin/catalog/images', new Uint8Array(5 * 1024 * 1024 + 1), 'image/png', imageAdminSession);
  assert.equal(oversized.status, 413);

  const uploaded = await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageAdminSession);
  assert.equal(uploaded.status, 201, await uploaded.clone().text());
  const image = await uploaded.json() as { url: string; contentType: string; sizeBytes: number };
  assert.match(image.url, /^\/api\/catalog\/images\/[a-f\d]{24}$/);
  assert.equal(image.contentType, 'image/png');
  assert.ok(image.sizeBytes > 0);

  assert.equal((await catalogApiRequest(image.url)).status, 404);

  const category = await createCategory({ name: 'Sofa ảnh' });
  const product = await catalogApiRequest('/api/admin/catalog/products', 'POST', {
    name: 'Sofa ảnh mẫu', productCode: 'SOFA-IMAGE-01', slug: 'sofa-anh-mau', categoryId: category.id,
    images: [{ url: image.url, altText: 'Sofa màu nâu' }],
  }, imageAdminSession);
  assert.equal(product.status, 201, await product.clone().text());
  const productBody = await product.json() as { product: { id: string } };
  const publicImage = await catalogApiRequest(image.url);
  assert.equal(publicImage.status, 200);
  assert.equal(publicImage.headers.get('content-type'), 'image/png');
  assert.equal(publicImage.headers.get('x-content-type-options'), 'nosniff');
  assert.match(publicImage.headers.get('cache-control') ?? '', /immutable/);
  assert.equal((await sharp(Buffer.from(await publicImage.arrayBuffer())).metadata()).format, 'png');
  const removedReference = await catalogApiRequest(`/api/admin/catalog/products/${productBody.product.id}`, 'PATCH', { images: [] }, imageAdminSession);
  assert.equal(removedReference.status, 200);
  assert.equal((await catalogApiRequest(image.url)).status, 200);
  assert.equal((await catalogApiRequest(`/api/admin/catalog/images/${image.url.split('/').pop()}`, 'DELETE')).status, 401);
  const deleteAttached = await catalogApiRequest(`/api/admin/catalog/images/${image.url.split('/').pop()}`, 'DELETE', undefined, imageAdminSession);
  assert.equal(deleteAttached.status, 400);

  const orphan = await catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageAdminSession);
  assert.equal(orphan.status, 201);
  const orphanImage = await orphan.json() as { url: string };
  const orphanId = orphanImage.url.split('/').pop();
  assert.equal((await catalogApiRequest(`/api/admin/catalog/images/${orphanId}`, 'DELETE', undefined, imageAdminSession)).status, 204);
  assert.equal((await catalogApiRequest(orphanImage.url)).status, 404);
});

test('expired unattached product images are cleaned while attached images are preserved', async () => {
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#8a7354' } }).png().toBuffer();
  const [unattached, attached] = await Promise.all([
    catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageAdminSession),
    catalogImageUploadRequest('/api/admin/catalog/images', png, 'image/png', imageAdminSession),
  ]);
  assert.equal(unattached.status, 201);
  assert.equal(attached.status, 201);
  const unattachedImage = await unattached.json() as { url: string };
  const attachedImage = await attached.json() as { url: string };
  const category = await createCategory({ name: 'Sofa ảnh hết hạn' });
  const product = await catalogApiRequest('/api/admin/catalog/products', 'POST', {
    name: 'Sofa ảnh giữ lại', productCode: 'SOFA-IMAGE-02', slug: 'sofa-anh-giu-lai', categoryId: category.id,
    images: [{ url: attachedImage.url, altText: 'Sofa đã gắn' }],
  }, imageAdminSession);
  assert.equal(product.status, 201);

  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  const unattachedId = unattachedImage.url.split('/').pop();
  const attachedId = attachedImage.url.split('/').pop();
  const [orphanAsset, attachedAsset] = await Promise.all([
    ProductImageAsset.findById(unattachedId).lean(),
    ProductImageAsset.findById(attachedId).lean(),
  ]);
  assert.ok(orphanAsset && attachedAsset);
  await ProductImageAsset.collection.updateMany({ _id: { $in: [orphanAsset._id, attachedAsset._id] } }, { $set: { createdAt: old } });
  await Promise.all([
    utimes(join(imageDirectory, orphanAsset.storageKey), old, old),
    utimes(join(imageDirectory, attachedAsset.storageKey), old, old),
  ]);
  await cleanupExpiredProductImages();

  assert.equal(await ProductImageAsset.exists({ _id: orphanAsset._id }), null);
  assert.equal((await ProductImageAsset.findById(attachedAsset._id).lean())?.storageState, 'ATTACHED');
  await assert.rejects(stat(join(imageDirectory, orphanAsset.storageKey)));
  assert.ok(await stat(join(imageDirectory, attachedAsset.storageKey)));
  assert.equal((await catalogApiRequest(unattachedImage.url)).status, 404);
  assert.equal((await catalogApiRequest(attachedImage.url)).status, 200);
});
