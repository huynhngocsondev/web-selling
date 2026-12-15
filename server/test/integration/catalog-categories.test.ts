import assert from 'node:assert/strict';
import test from 'node:test';
import Category from '../../src/models/Category.js';
import Product from '../../src/models/Product.js';
import {
  createCategory,
  createProduct,
  listAdminCategories,
  updateCategory,
  updateProduct,
} from '../../src/catalog/catalog-service.js';
import { CatalogError } from '../../src/catalog/errors.js';
import { catalogApiRequest, startCatalogApiTest, stopCatalogApiTest } from '../helpers/catalog-api.js';

test.before(startCatalogApiTest);
test.after(stopCatalogApiTest);

test('admin category tree lists newest roots and siblings first without moving children outside their parent', async () => {
  const olderRoot = await createCategory({ name: 'Gốc cũ' });
  const olderChild = await createCategory({ name: 'Con cũ', parentId: olderRoot.id });
  const newerRoot = await createCategory({ name: 'Gốc mới' });
  const newerChild = await createCategory({ name: 'Con mới', parentId: olderRoot.id });

  const roots = await listAdminCategories();
  assert.deepEqual(
    roots.map((root) => root.id),
    [newerRoot.id, olderRoot.id],
  );
  assert.deepEqual(
    roots.find((root) => root.id === olderRoot.id)?.children.map((child) => child.id),
    [newerChild.id, olderChild.id],
  );

  await updateCategory(olderRoot.id, { name: 'Gốc cũ đã sửa' });
  await updateCategory(olderChild.id, { name: 'Con cũ đã sửa' });
  const afterEdit = await listAdminCategories();
  assert.deepEqual(
    afterEdit.map((root) => root.id),
    [newerRoot.id, olderRoot.id],
  );
  assert.deepEqual(
    afterEdit.find((root) => root.id === olderRoot.id)?.children.map((child) => child.id),
    [newerChild.id, olderChild.id],
  );
});

test('category/product mutations enforce leaf guards, reparent counters and atomic rollback', async () => {
  const rootWithProduct = await createCategory({ name: 'Bàn' });
  const directProduct = await createProduct({
    name: 'Bàn gỗ',
    productCode: 'TABLE-ONE',
    slug: 'ban-go',
    categoryId: rootWithProduct.id,
  });
  await assert.rejects(createCategory({ name: 'Bàn con', parentId: rootWithProduct.id }), CatalogError);
  const productDestination = await createCategory({ name: 'Bàn đã chuyển' });
  await updateProduct(directProduct.id, { categoryId: productDestination.id });
  const movedSource = await Category.findById(rootWithProduct.id).select('+directProductCount');
  const movedTarget = await Category.findById(productDestination.id).select('+directProductCount');
  assert.equal(movedSource?.directProductCount, 0);
  assert.equal(movedTarget?.directProductCount, 1);
  await createCategory({ name: 'Bàn con hợp lệ', parentId: rootWithProduct.id });

  const rootA = await createCategory({ name: 'Ghế' });
  const rootB = await createCategory({ name: 'Ghế khác' });
  const child = await createCategory({ name: 'Ghế gỗ', parentId: rootA.id });
  await createCategory({ name: 'Ghế bọc', parentId: rootA.id });
  await updateCategory(child.id, { parentId: rootB.id });
  const [rootADoc, rootBDoc] = await Promise.all([
    Category.findById(rootA.id).select('+childCount +directProductCount'),
    Category.findById(rootB.id).select('+childCount +directProductCount'),
  ]);
  assert.equal(rootADoc?.childCount, 1);
  assert.equal(rootBDoc?.childCount, 1);

  await assert.rejects(updateCategory(rootA.id, { parentId: rootB.id }), CatalogError);
  await assert.rejects(updateCategory(rootA.id, { parentId: rootA.id }), CatalogError);

  const rollbackTarget = await createCategory({ name: 'Ghế đích' });
  await assert.rejects(
    createProduct({
      name: 'Trùng mã',
      productCode: directProduct.productCode,
      slug: 'trung-ma',
      categoryId: rollbackTarget.id,
    }),
  );
  const rollbackCategory = await Category.findById(rollbackTarget.id).select('+directProductCount');
  assert.equal(rollbackCategory?.directProductCount, 0);
  assert.equal(await Product.countDocuments({ categoryId: rollbackTarget.id }), 0);

  const raceRoot = await createCategory({ name: 'Cuộc đua' });
  const raceResults = await Promise.allSettled([
    createCategory({ name: 'Nhánh cuộc đua', parentId: raceRoot.id }),
    createProduct({
      name: 'Sản phẩm cuộc đua',
      productCode: 'RACE-001',
      slug: 'san-pham-cuoc-dua',
      categoryId: raceRoot.id,
    }),
  ]);
  assert.equal(raceResults.filter((result) => result.status === 'fulfilled').length, 1);
  const [childCount, directProductCount] = await Category.findById(raceRoot.id)
    .select('+childCount +directProductCount')
    .then((category) => [category?.childCount, category?.directProductCount]);
  assert.ok((childCount === 1 && directProductCount === 0) || (childCount === 0 && directProductCount === 1));
  assert.equal(childCount > 0 && directProductCount > 0, false);

  const rejectedDepth = await catalogApiRequest(`/api/admin/catalog/categories/${rootA.id}`, 'PATCH', {
    parentId: child.id,
  });
  assert.ok(rejectedDepth.status === 401 || rejectedDepth.status === 403);
});
