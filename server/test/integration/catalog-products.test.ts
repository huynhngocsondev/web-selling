import assert from 'node:assert/strict';
import test from 'node:test';
import { createCategory } from '../../src/catalog/catalog-service.js';
import { catalogApiRequest, createCatalogUser, loginCatalogUser, startCatalogApiTest, stopCatalogApiTest } from '../helpers/catalog-api.js';

test.before(startCatalogApiTest);
test.after(stopCatalogApiTest);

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
