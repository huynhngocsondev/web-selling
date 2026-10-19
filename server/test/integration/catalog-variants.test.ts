import assert from 'node:assert/strict';
import test from 'node:test';
import { createCategory, createProduct } from '../../src/catalog/catalog-service.js';
import { catalogApiRequest, createCatalogUser, loginCatalogUser, startCatalogApiTest, stopCatalogApiTest } from '../helpers/catalog-api.js';

test.before(startCatalogApiTest);
test.after(stopCatalogApiTest);

test('variant API preserves global SKU uniqueness, VND boundaries and inactive display', async () => {
  const category = await createCategory({ name: 'Bàn ăn' });
  const product = await createProduct({
    name: 'Bàn ăn gỗ', productCode: 'DINING-TABLE', slug: 'ban-an-go', categoryId: category.id,
  });
  const admin = await createCatalogUser('ADMIN', 'catalog-variant-admin@example.test');
  const staff = await createCatalogUser('STAFF', 'catalog-variant-staff@example.test');
  const adminSession = await loginCatalogUser(admin.email);
  const staffSession = await loginCatalogUser(staff.email);

  const denied = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    sku: 'DINING-TABLE-01', priceVnd: '0',
  }, staffSession);
  assert.equal(denied.status, 403);

  const zeroPrice = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    sku: 'DINING-TABLE-01', attributes: { material: 'Gỗ sồi' }, priceVnd: '0',
  }, adminSession);
  assert.equal(zeroPrice.status, 201);
  const zeroBody = await zeroPrice.json() as { variant: { id: string; priceVnd: string } };
  assert.equal(zeroBody.variant.priceVnd, '0');

  const negativePrice = await catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', {
    sku: 'DINING-TABLE-NEG', priceVnd: '-1',
  }, adminSession);
  assert.equal(negativePrice.status, 400);

  const race = await Promise.all([
    catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', { sku: 'DINING-TABLE-RACE', priceVnd: '8500000' }, adminSession),
    catalogApiRequest(`/api/admin/catalog/products/${product.id}/variants`, 'POST', { sku: 'DINING-TABLE-RACE', priceVnd: '8500000' }, adminSession),
  ]);
  assert.deepEqual(race.map((response) => response.status).sort(), [201, 409]);

  const updated = await catalogApiRequest(`/api/admin/catalog/variants/${zeroBody.variant.id}`, 'PATCH', {
    sku: 'DINING-TABLE-01-UPDATED', attributes: { material: 'Gỗ sồi', color: 'Tự nhiên' }, priceVnd: '9200000', isActive: false,
  }, adminSession);
  assert.equal(updated.status, 200);

  const secondProduct = await createProduct({
    name: 'Bàn phụ', productCode: 'SIDE-TABLE', slug: 'ban-phu', categoryId: category.id,
  });
  const duplicateAcrossProducts = await catalogApiRequest(`/api/admin/catalog/products/${secondProduct.id}/variants`, 'POST', {
    sku: 'DINING-TABLE-01-UPDATED', priceVnd: '100000',
  }, adminSession);
  assert.equal(duplicateAcrossProducts.status, 409);

  const detailResponse = await catalogApiRequest(`/api/catalog/products/${product.slug}`);
  assert.equal(detailResponse.status, 200);
  const detail = await detailResponse.json() as { product: { variants: Array<{ sku: string; isActive: boolean; priceVnd: string }> } };
  const inactive = detail.product.variants.find((variant) => variant.sku === 'DINING-TABLE-01-UPDATED');
  assert.equal(inactive?.isActive, false);
  assert.equal(inactive?.priceVnd, '9200000');
  assert.equal(JSON.stringify(detail).match(/onHand|reserved|stockQuantity|inventoryBalance/gi), null);
});
