import assert from 'node:assert/strict';
import test from 'node:test';
import { createCategory, createProduct } from '../../src/catalog/catalog-service.js';
import CatalogIdentifierSequence from '../../src/models/CatalogIdentifierSequence.js';
import Variant from '../../src/models/Variant.js';
import { catalogApiRequest, createCatalogUser, loginCatalogUser, startCatalogApiTest, stopCatalogApiTest } from '../helpers/catalog-api.js';

test.before(startCatalogApiTest);
test.after(stopCatalogApiTest);

test('variant API auto-assigns immutable SKU codes, supports optional labeled attributes and prevents duplicate bundles', async () => {
  const category = await createCategory({ name: 'Bàn ăn' });
  const product = await createProduct({
    name: 'Bàn ăn gỗ', productCode: 'DINING-TABLE', slug: 'ban-an-go', categoryId: category.id,
  });
  const admin = await createCatalogUser('ADMIN', 'catalog-variant-admin@example.test');
  const staff = await createCatalogUser('STAFF', 'catalog-variant-staff@example.test');
  const adminSession = await loginCatalogUser(admin.email);
  const staffSession = await loginCatalogUser(staff.email);

  const denied = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', { priceVnd: '0' }, staffSession);
  assert.equal(denied.status, 403);

  const zeroPrice = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    sku: 'CLIENT-SKU-IGNORED', attributeRows: [{ key: 'material', label: 'Chất liệu', value: 'Gỗ sồi' }], priceVnd: '0',
  }, adminSession);
  assert.equal(zeroPrice.status, 201, await zeroPrice.clone().text());
  const zeroBody = await zeroPrice.json() as { variant: { id: string; sku: string; priceVnd: string; attributes: Record<string, string>; attributeLabels: Record<string, string> } };
  assert.equal(zeroBody.variant.sku, 'DINING-TABLE-V001');
  assert.notEqual(zeroBody.variant.sku, 'CLIENT-SKU-IGNORED');
  assert.equal(zeroBody.variant.priceVnd, '0');
  assert.deepEqual(zeroBody.variant.attributes, { material: 'Gỗ sồi' });
  assert.deepEqual(zeroBody.variant.attributeLabels, { material: 'Chất liệu' });

  const negativePrice = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', { priceVnd: '-1' }, adminSession);
  assert.equal(negativePrice.status, 400);
  const missingValue = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    priceVnd: '1', attributeRows: [{ label: 'Màu sắc', value: '' }],
  }, adminSession);
  assert.equal(missingValue.status, 400);
  const missingName = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    priceVnd: '1', attributeRows: [{ label: '', value: 'Đỏ' }],
  }, adminSession);
  assert.equal(missingName.status, 400);
  const repeatedName = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    priceVnd: '1', attributeRows: [{ label: 'Màu sắc', value: 'Đỏ' }, { label: 'Mau sac', value: 'Xanh' }],
  }, adminSession);
  assert.equal(repeatedName.status, 400);

  const defaultSkuRace = await Promise.all([
    catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', { priceVnd: '8500000' }, adminSession),
    catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', { priceVnd: '8500000' }, adminSession),
  ]);
  assert.deepEqual(defaultSkuRace.map((response) => response.status).sort(), [201, 409]);
  const defaultSkuResponse = defaultSkuRace.find((response) => response.status === 201)!;
  const defaultSku = (await defaultSkuResponse.json() as { variant: { id: string; sku: string; attributes: Record<string, string> } }).variant;
  assert.deepEqual(defaultSku.attributes, {});
  assert.notEqual(defaultSku.sku, zeroBody.variant.sku);
  const repeatedDefault = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', { priceVnd: '10' }, adminSession);
  assert.equal(repeatedDefault.status, 409);
  assert.equal((await repeatedDefault.json() as { error: { code: string } }).error.code, 'VARIANT_ATTRIBUTES_DUPLICATE');

  const updated = await catalogApiRequest(`/api/admin/catalog/variants/${zeroBody.variant.id}`, 'PATCH', {
    attributeRows: [
      { key: 'material', label: 'Chất liệu', value: 'Gỗ sồi' },
      { key: 'color', label: 'Màu sắc', value: 'Tự nhiên' },
    ], priceVnd: '9200000', isActive: false,
  }, adminSession);
  assert.equal(updated.status, 200, await updated.clone().text());
  const updatedBody = await updated.json() as { variant: { sku: string; attributes: Record<string, string>; attributeLabels: Record<string, string> } };
  assert.equal(updatedBody.variant.sku, zeroBody.variant.sku);
  assert.deepEqual(updatedBody.variant.attributes, { material: 'Gỗ sồi', color: 'Tự nhiên' });
  assert.deepEqual(updatedBody.variant.attributeLabels, { material: 'Chất liệu', color: 'Màu sắc' });
  const skuChange = await catalogApiRequest(`/api/admin/catalog/variants/${zeroBody.variant.id}`, 'PATCH', { sku: 'CHANGE-THIS-SKU' }, adminSession);
  assert.equal(skuChange.status, 400);
  assert.equal((await Variant.findById(zeroBody.variant.id).lean())?.sku, zeroBody.variant.sku);

  const secondProduct = await createProduct({
    name: 'Bàn phụ', productCode: 'SIDE-TABLE', slug: 'ban-phu', categoryId: category.id,
  });
  const secondProductDefault = await catalogApiRequest(`/api/admin/catalog/products/${secondProduct.id}/variants`, 'POST', { priceVnd: '100000' }, adminSession);
  assert.equal(secondProductDefault.status, 201, await secondProductDefault.clone().text());
  const secondDefaultBody = await secondProductDefault.json() as { variant: { sku: string; attributes: Record<string, string> } };
  assert.notEqual(secondDefaultBody.variant.sku, defaultSku.sku);
  assert.deepEqual(secondDefaultBody.variant.attributes, {});

  const archived = await catalogApiRequest(`/api/admin/catalog/variants/${zeroBody.variant.id}/archive`, 'POST', {}, adminSession);
  assert.equal(archived.status, 200);
  await CatalogIdentifierSequence.updateOne({ _id: `variant:${product.id}` }, { $set: { value: 0 } });
  const afterArchive = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    priceVnd: '100', attributeRows: [{ key: 'color', label: 'Màu sắc', value: 'Trắng' }],
  }, adminSession);
  assert.equal(afterArchive.status, 201, await afterArchive.clone().text());
  const afterArchiveSku = (await afterArchive.json() as { variant: { sku: string } }).variant.sku;
  assert.notEqual(afterArchiveSku, zeroBody.variant.sku, 'SKU reserved by archived record must not be reused');

  const legacyArchivedSku = `LEGACY-MATERIAL-${Date.now().toString(36).toUpperCase()}`;
  await Variant.create({
    productId: product.id,
    sku: legacyArchivedSku,
    attributes: new Map([['material', 'Gỗ sồi'], ['color', 'Tự nhiên']]),
    priceVnd: 100n,
    isActive: false,
    isArchived: true,
  });
  const duplicateLegacyBundle = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    priceVnd: '100', attributeRows: [
      { key: 'material', label: 'Chất liệu', value: 'Gỗ sồi' },
      { key: 'color', label: 'Màu sắc', value: 'Tự nhiên' },
    ],
  }, adminSession);
  assert.equal(duplicateLegacyBundle.status, 409);
  const legacyDuplicateBody = await duplicateLegacyBundle.json() as { error: { code: string; sku: string; message: string } };
  assert.equal(legacyDuplicateBody.error.code, 'VARIANT_ATTRIBUTES_ARCHIVED');
  const suggestedArchivedVariant = await Variant.findOne({ sku: legacyDuplicateBody.error.sku }).exec();
  assert.ok(suggestedArchivedVariant, 'the response should identify an existing SKU to restore');
  assert.equal(String(suggestedArchivedVariant.productId), product.id);
  assert.equal(suggestedArchivedVariant.isArchived, true);
  assert.deepEqual(Object.fromEntries(suggestedArchivedVariant.attributes), { material: 'Gỗ sồi', color: 'Tự nhiên' });
  assert.match(legacyDuplicateBody.error.message, /khôi phục SKU/i);

  const detailResponse = await catalogApiRequest(`/api/catalog/products/${product.slug}`);
  assert.equal(detailResponse.status, 200);
  const detail = await detailResponse.json() as { product: { variants: Array<{ sku: string }> } };
  assert.equal(detail.product.variants.some((variant) => variant.sku === zeroBody.variant.sku), false);
});
