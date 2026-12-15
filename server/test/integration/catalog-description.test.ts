import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { createCategory } from '../../src/catalog/catalog-service.js';
import {
  cleanupExpiredProductImages,
  discardUnattachedProductImage,
} from '../../src/catalog/product-image-service.js';
import Product from '../../src/models/Product.js';
import ProductImageAsset from '../../src/models/ProductImageAsset.js';
import {
  catalogApiRequest,
  catalogImageUploadRequest,
  createCatalogUser,
  loginCatalogUser,
  startCatalogApiTest,
  stopCatalogApiTest,
} from '../helpers/catalog-api.js';

before(startCatalogApiTest);
after(stopCatalogApiTest);

test('ADMIN inserts a MongoDB image between description paragraphs; public detail reads it safely', async () => {
  const root = await createCategory({ name: 'TEST_ONLY root description' });
  const leaf = await createCategory({ name: 'TEST_ONLY leaf description', parentId: root.id });
  const adminEmail = 'description-admin@test.invalid';
  const staffEmail = 'description-staff@test.invalid';
  await createCatalogUser('ADMIN', adminEmail);
  await createCatalogUser('STAFF', staffEmail);
  const admin = await loginCatalogUser(adminEmail);
  const staff = await loginCatalogUser(staffEmail);
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ffffff' } })
    .png()
    .toBuffer();
  assert.equal(
    (await catalogImageUploadRequest('/api/admin/catalog/images', image, 'image/png')).status,
    401,
  );
  assert.equal(
    (await catalogImageUploadRequest('/api/admin/catalog/images', image, 'image/png', staff)).status,
    403,
  );
  const upload = await catalogImageUploadRequest('/api/admin/catalog/images', image, 'image/png', admin);
  assert.equal(upload.status, 201);
  const { url } = (await upload.json()) as { url: string };
  assert.equal((await catalogApiRequest(url)).status, 404, 'unattached image must not be public');
  const descriptionContent = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Trước ảnh' }] },
      { type: 'image', attrs: { src: url, alt: 'Cận cảnh ghế' } },
      { type: 'paragraph', content: [{ type: 'text', text: 'Sau ảnh', marks: [{ type: 'bold' }] }] },
    ],
  };
  const payload = {
    name: 'TEST_ONLY Mô tả ảnh',
    categoryId: leaf.id,
    descriptionContent,
    specifications: [{ label: 'Chiều cao', value: 'TEST_ONLY' }],
  };
  assert.equal((await catalogApiRequest('/api/admin/catalog/products', 'POST', payload, staff)).status, 403);
  const created = await catalogApiRequest('/api/admin/catalog/products', 'POST', payload, admin);
  assert.equal(created.status, 201);
  const { product } = (await created.json()) as {
    product: { id: string; slug: string; description: string };
  };
  assert.equal(product.description, 'Trước ảnh\nSau ảnh');
  assert.equal(
    (await ProductImageAsset.findById(url.split('/').pop()).lean().exec())?.storageState,
    'ATTACHED',
  );
  assert.equal((await catalogApiRequest(url)).status, 200);
  const publicDetail = await catalogApiRequest(`/api/catalog/products/${product.slug}`);
  assert.equal(publicDetail.status, 200);
  const detail = (await publicDetail.json()) as {
    product: { descriptionContent: unknown; specifications: unknown };
  };
  assert.deepEqual(detail.product.descriptionContent, descriptionContent);
  assert.deepEqual(detail.product.specifications, payload.specifications);

  const missingImage = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}`,
    'PATCH',
    {
      descriptionContent: {
        type: 'doc',
        content: [
          { type: 'image', attrs: { src: '/api/catalog/images/aaaaaaaaaaaaaaaaaaaaaaaa', alt: 'X' } },
        ],
      },
    },
    admin,
  );
  assert.equal(missingImage.status, 400);
  assert.deepEqual(
    (await Product.findById(product.id).lean().exec())?.descriptionContent,
    descriptionContent,
  );

  // An inconsistent READY state must not permit deletion of an image still referenced in the description.
  const imageId = url.split('/').pop()!;
  await ProductImageAsset.updateOne({ _id: imageId }, { $set: { storageState: 'READY' } }).exec();
  await assert.rejects(discardUnattachedProductImage(imageId));
  assert.equal((await ProductImageAsset.findById(imageId).lean().exec())?.storageState, 'ATTACHED');
  await ProductImageAsset.updateOne({ _id: imageId }, { $set: { storageState: 'READY' } }).exec();
  await cleanupExpiredProductImages(new Date(Date.now() + 25 * 60 * 60 * 1000));
  assert.equal((await ProductImageAsset.findById(imageId).lean().exec())?.storageState, 'ATTACHED');
  assert.equal((await catalogApiRequest(url)).status, 200);

  const rejected = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}`,
    'PATCH',
    {
      descriptionContent: {
        type: 'doc',
        content: [{ type: 'image', attrs: { src: 'https://evil.invalid/x', alt: 'X' } }],
      },
    },
    admin,
  );
  assert.equal(rejected.status, 400);
  assert.equal((await Product.findById(product.id).lean().exec())?.description, product.description);

  const legacy = await catalogApiRequest(
    `/api/admin/catalog/products/${product.id}`,
    'PATCH',
    {
      description: 'Văn bản cũ vẫn đọc được',
    },
    admin,
  );
  assert.equal(legacy.status, 200);
  const afterLegacy = await catalogApiRequest(`/api/catalog/products/${product.slug}`);
  const legacyDetail = (await afterLegacy.json()) as {
    product: { description: string; descriptionContent: null };
  };
  assert.equal(legacyDetail.product.description, 'Văn bản cũ vẫn đọc được');
  assert.equal(legacyDetail.product.descriptionContent, null);
});
