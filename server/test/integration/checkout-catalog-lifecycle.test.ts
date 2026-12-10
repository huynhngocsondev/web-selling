import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import Category from '../../src/models/Category.js';
import CatalogLifecycleEvent from '../../src/models/CatalogLifecycleEvent.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import Product from '../../src/models/Product.js';
import Variant from '../../src/models/Variant.js';
import { initializeCatalogReadiness, resetCatalogReadinessForTests } from '../../src/catalog/readiness.js';
import { setCatalogLifecycleTestHooks } from '../../src/catalog/catalog-lifecycle-service.js';
import {
  assertCatalogLifecycleHistory,
  cleanupCatalogLifecycleFixtures,
  createLifecycleFixture,
} from '../helpers/catalog-lifecycle-fixtures.js';
import {
  checkoutApiRequest,
  createCheckoutUser,
  loginCheckoutUser,
  startCheckoutApiTest,
  stopCheckoutApiTest,
  type CheckoutTestSession,
} from '../helpers/checkout-api.js';

after(async () => {
  await cleanupCatalogLifecycleFixtures();
  await stopCheckoutApiTest();
});

let adminId = '';
let admin: CheckoutTestSession;
let staff: CheckoutTestSession;
let customer: CheckoutTestSession;

before(async () => {
  await startCheckoutApiTest();
  const [adminUser, staffUser, customerUser] = await Promise.all([
    createCheckoutUser('ADMIN'),
    createCheckoutUser('STAFF'),
    createCheckoutUser('CUSTOMER'),
  ]);
  adminId = String(adminUser._id);
  [admin, staff, customer] = await Promise.all([
    loginCheckoutUser(adminUser.email),
    loginCheckoutUser(staffUser.email),
    loginCheckoutUser(customerUser.email),
  ]);
});

test('legacy records without isArchived remain public and default list eligible', async () => {
  const fixture = await createLifecycleFixture();
  await Product.updateOne({ _id: fixture.product.id }, { $unset: { isArchived: 1 } });
  await Variant.updateOne({ _id: fixture.variants[0]!.id }, { $unset: { isArchived: 1 } });
  await Category.updateOne({ _id: fixture.category.id }, { $unset: { isArchived: 1 } });

  const publicList = await checkoutApiRequest(
    `/api/catalog/products?q=${encodeURIComponent(fixture.product.productCode)}`,
  );
  assert.equal(publicList.status, 200);
  assert.equal(
    ((await publicList.json()) as { items: Array<{ id: string }> }).items.some(
      (item) => item.id === fixture.product.id,
    ),
    true,
  );

  const adminList = await checkoutApiRequest(
    `/api/admin/catalog/products?q=${encodeURIComponent(fixture.product.productCode)}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(adminList.status, 200);
  assert.equal(
    ((await adminList.json()) as { items: Array<{ id: string }> }).items.some(
      (item) => item.id === fixture.product.id,
    ),
    true,
  );
});

test('lifecycle model indexes are ready before catalog writes', async () => {
  const indexes = await CatalogLifecycleEvent.collection.indexes();
  assert.ok(
    indexes.some(
      (index) => index.key.targetType === 1 && index.key.targetId === 1 && index.key.occurredAt === -1,
    ),
  );
  assert.ok(indexes.some((index) => index.key.actorId === 1 && index.key.occurredAt === -1));
});

test('lifecycle mutations fail closed when catalog transaction/index readiness is unavailable', async () => {
  const fixture = await createLifecycleFixture();
  resetCatalogReadinessForTests();
  try {
    const response = await checkoutApiRequest(
      `/api/admin/catalog/products/${fixture.product.id}/archive`,
      'POST',
      {},
      admin,
    );
    assert.equal(response.status, 503);
    assert.equal((await Product.findById(fixture.product.id).lean())?.isArchived, false);
    assert.equal(await CatalogLifecycleEvent.countDocuments({ targetId: fixture.product.id }), 0);
  } finally {
    const readiness = await initializeCatalogReadiness();
    assert.equal(readiness.indexesReady, true);
    assert.equal(readiness.transactionsSupported, true);
  }
});

test('archived product, SKU and category lists search and paginate on the server', async () => {
  const productFixtures = await Promise.all(Array.from({ length: 11 }, () => createLifecycleFixture()));
  for (const fixture of productFixtures) {
    const response = await checkoutApiRequest(
      `/api/admin/catalog/products/${fixture.product.id}/archive`,
      'POST',
      {},
      admin,
    );
    assert.equal(response.status, 200);
  }
  const archivedProducts = await checkoutApiRequest(
    '/api/admin/catalog/products?view=archived&q=Lifecycle+product&page=2&limit=10',
    'GET',
    undefined,
    admin,
  );
  assert.equal(archivedProducts.status, 200);
  const archivedProductsBody = (await archivedProducts.json()) as {
    items: unknown[];
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  assert.equal(archivedProductsBody.totalItems, 11);
  assert.equal(archivedProductsBody.totalPages, 2);
  assert.equal(archivedProductsBody.page, 2);
  assert.equal(archivedProductsBody.pageSize, 10);
  assert.equal(archivedProductsBody.items.length, 1);
  const lifecycleHistory = await checkoutApiRequest(
    '/api/admin/catalog/lifecycle-events?targetType=PRODUCT&page=2&limit=10',
    'GET',
    undefined,
    admin,
  );
  assert.equal(lifecycleHistory.status, 200);
  const lifecycleHistoryBody = (await lifecycleHistory.json()) as {
    items: unknown[];
    page: number;
    totalItems: number;
    totalPages: number;
  };
  assert.equal(lifecycleHistoryBody.totalItems, 11);
  assert.equal(lifecycleHistoryBody.totalPages, 2);
  assert.equal(lifecycleHistoryBody.page, 2);
  assert.equal(lifecycleHistoryBody.items.length, 1);

  const categories: string[] = [];
  for (let index = 0; index < 11; index += 1) {
    const category = await checkoutApiRequest(
      '/api/admin/catalog/categories',
      'POST',
      { name: `Paged lifecycle category ${index}` },
      admin,
    );
    assert.equal(category.status, 201);
    const categoryId = ((await category.json()) as { category: { id: string } }).category.id;
    categories.push(categoryId);
    assert.equal(
      (await checkoutApiRequest(`/api/admin/catalog/categories/${categoryId}/archive`, 'POST', {}, admin))
        .status,
      200,
    );
  }
  const archivedCategories = await checkoutApiRequest(
    '/api/admin/catalog/categories/archived?q=Paged+lifecycle&page=2&limit=10',
    'GET',
    undefined,
    admin,
  );
  assert.equal(archivedCategories.status, 200);
  const archivedCategoriesBody = (await archivedCategories.json()) as {
    items: unknown[];
    page: number;
    totalItems: number;
    totalPages: number;
  };
  assert.equal(archivedCategoriesBody.totalItems, 11);
  assert.equal(archivedCategoriesBody.totalPages, 2);
  assert.equal(archivedCategoriesBody.page, 2);
  assert.equal(archivedCategoriesBody.items.length, 1);

  const skuFixture = await createLifecycleFixture({ variantActive: Array(11).fill(true) });
  for (const variant of skuFixture.variants) {
    assert.equal(
      (await checkoutApiRequest(`/api/admin/catalog/variants/${variant.id}/archive`, 'POST', {}, admin))
        .status,
      200,
    );
  }
  const archivedSkus = await checkoutApiRequest(
    '/api/admin/catalog/variants?view=archived&q=LIFE-&page=2&limit=10',
    'GET',
    undefined,
    admin,
  );
  assert.equal(archivedSkus.status, 200);
  const archivedSkusBody = (await archivedSkus.json()) as {
    items: unknown[];
    page: number;
    totalItems: number;
    totalPages: number;
  };
  assert.equal(archivedSkusBody.totalItems, 11);
  assert.equal(archivedSkusBody.totalPages, 2);
  assert.equal(archivedSkusBody.page, 2);
  assert.equal(archivedSkusBody.items.length, 1);
});

test('archive state and audit event roll back together; repeated archive records only one success', async () => {
  const fixture = await createLifecycleFixture();
  const beforeEventFailure = setCatalogLifecycleTestHooks({
    beforeEventInsert: () => {
      throw new Error('TEST_ONLY audit insert failure');
    },
  });
  try {
    const failed = await checkoutApiRequest(
      `/api/admin/catalog/products/${fixture.product.id}/archive`,
      'POST',
      {},
      admin,
    );
    assert.equal(failed.status, 503);
  } finally {
    beforeEventFailure();
  }
  assert.equal((await Product.findById(fixture.product.id).lean())?.isArchived, false);
  assert.equal(
    await CatalogLifecycleEvent.countDocuments({ targetType: 'PRODUCT', targetId: fixture.product.id }),
    0,
  );

  const results = await Promise.all([
    checkoutApiRequest(`/api/admin/catalog/products/${fixture.product.id}/archive`, 'POST', {}, admin),
    checkoutApiRequest(`/api/admin/catalog/products/${fixture.product.id}/archive`, 'POST', {}, admin),
  ]);
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);
  assert.equal(
    await CatalogLifecycleEvent.countDocuments({
      targetType: 'PRODUCT',
      targetId: fixture.product.id,
      action: 'ARCHIVE',
    }),
    1,
  );
});

test('ADMIN archive product gates all child SKUs and records actor/time; direct non-ADMIN writes fail', async () => {
  const fixture = await createLifecycleFixture({ variantActive: [true, false] });
  const productId = fixture.product.id;
  const archivePath = `/api/admin/catalog/products/${productId}/archive`;

  assert.equal((await checkoutApiRequest(archivePath, 'POST', {})).status, 401);
  assert.equal((await checkoutApiRequest(archivePath, 'POST', {}, staff)).status, 403);
  assert.equal((await checkoutApiRequest(archivePath, 'POST', {}, customer)).status, 403);
  assert.equal(
    (await checkoutApiRequest(archivePath, 'POST', {}, { ...admin, csrfToken: 'wrong-token' })).status,
    403,
  );
  assert.equal(await CatalogLifecycleEvent.countDocuments({ targetId: productId }), 0);

  const archivedResponse = await checkoutApiRequest(archivePath, 'POST', {}, admin);
  assert.equal(archivedResponse.status, 200, await archivedResponse.clone().text());
  const body = (await archivedResponse.json()) as {
    product: { isArchived: boolean };
    lifecycleEvent: { action: string; actorId: string; occurredAt: string };
  };
  assert.equal(body.product.isArchived, true);
  assert.deepEqual(
    await Promise.all(
      fixture.variants.map(async (variant) => {
        const stored = await Variant.findById(variant.id).lean();
        return [stored?.isActive, stored?.isArchived];
      }),
    ),
    [
      [true, false],
      [false, false],
    ],
  );
  assert.equal(body.lifecycleEvent.action, 'ARCHIVE');
  assert.equal(body.lifecycleEvent.actorId, adminId);
  assert.ok(Number.isFinite(Date.parse(body.lifecycleEvent.occurredAt)));
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/products/${productId}/restore`, 'POST', {}, staff)).status,
    403,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/products/${productId}/restore`, 'POST', {}, customer))
      .status,
    403,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/products/${productId}/restore`, 'POST', {})).status,
    401,
  );
  assert.equal(await CatalogLifecycleEvent.countDocuments({ targetId: productId, action: 'RESTORE' }), 0);
  await assertCatalogLifecycleHistory({
    targetType: 'PRODUCT',
    targetId: productId,
    actions: ['ARCHIVE'],
    actorId: adminId,
  });

  const activeList = await checkoutApiRequest(
    `/api/admin/catalog/products?q=${encodeURIComponent(fixture.product.productCode)}`,
    'GET',
    undefined,
    admin,
  );
  const archivedList = await checkoutApiRequest(
    `/api/admin/catalog/products?view=archived&q=${encodeURIComponent(fixture.product.productCode)}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(((await activeList.json()) as { totalItems: number }).totalItems, 0);
  assert.equal(((await archivedList.json()) as { totalItems: number }).totalItems, 1);
  assert.equal((await checkoutApiRequest(`/api/catalog/products/${fixture.product.slug}`)).status, 404);
  const publicList = await checkoutApiRequest(
    `/api/catalog/products?q=${encodeURIComponent(fixture.product.productCode)}`,
  );
  assert.equal(publicList.status, 200);
  assert.equal(((await publicList.json()) as { totalItems: number }).totalItems, 0);

  const history = await checkoutApiRequest(
    `/api/admin/catalog/lifecycle-events?targetType=PRODUCT&targetId=${productId}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(history.status, 200);
  assert.equal(
    ((await history.json()) as { items: Array<{ actorId: string; action: string }> }).items[0]?.actorId,
    adminId,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/lifecycle-events?targetType=PRODUCT&targetId=${productId}`,
        'GET',
        undefined,
        staff,
      )
    ).status,
    403,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/lifecycle-events?targetType=PRODUCT&targetId=${productId}`))
      .status,
    401,
  );
});

test('individual SKU archive affects only that SKU and appears in the SKU archive query', async () => {
  const fixture = await createLifecycleFixture({ variantActive: [true, true] });
  const [archivedVariant, siblingVariant] = fixture.variants;
  assert.ok(archivedVariant && siblingVariant);

  const response = await checkoutApiRequest(
    `/api/admin/catalog/variants/${archivedVariant.id}/archive`,
    'POST',
    {},
    admin,
  );
  assert.equal(response.status, 200, await response.clone().text());
  const after = await Product.findById(fixture.product.id).lean();
  assert.equal(after?.businessStatus, 'ACTIVE');
  assert.equal(await Variant.findById(archivedVariant.id).then((variant) => variant?.isArchived), true);
  assert.equal(await Variant.findById(siblingVariant.id).then((variant) => variant?.isArchived), false);

  const publicDetail = await checkoutApiRequest(`/api/catalog/products/${fixture.product.slug}`);
  const detailBody = (await publicDetail.json()) as { product: { variants: Array<{ id: string }> } };
  assert.equal(
    detailBody.product.variants.some((variant) => variant.id === archivedVariant.id),
    false,
  );
  assert.equal(
    detailBody.product.variants.some((variant) => variant.id === siblingVariant.id),
    true,
  );

  const archivedSkus = await checkoutApiRequest(
    `/api/admin/catalog/variants?view=archived&q=${archivedVariant.sku}`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(archivedSkus.status, 200);
  assert.equal(((await archivedSkus.json()) as { totalItems: number }).totalItems, 1);
});

test('product reactivation does not expose or sell an individually archived child SKU', async () => {
  const fixture = await createLifecycleFixture({ variantActive: [true, true] });
  const [archivedVariant, regularVariant] = fixture.variants;
  assert.ok(archivedVariant && regularVariant);
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/variants/${archivedVariant.id}/archive`, 'POST', {}, admin))
      .status,
    200,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/products/${fixture.product.id}/archive`, 'POST', {}, admin))
      .status,
    200,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/products/${fixture.product.id}/restore`, 'POST', {}, admin))
      .status,
    200,
  );
  assert.equal(
    (
      await checkoutApiRequest(
        `/api/admin/catalog/products/${fixture.product.id}`,
        'PATCH',
        { businessStatus: 'ACTIVE' },
        admin,
      )
    ).status,
    200,
  );

  const publicDetail = await checkoutApiRequest(`/api/catalog/products/${fixture.product.slug}`);
  assert.equal(publicDetail.status, 200, await publicDetail.clone().text());
  const publicBody = (await publicDetail.json()) as { product: { variants: Array<{ id: string }> } };
  assert.equal(
    publicBody.product.variants.some((variant) => variant.id === archivedVariant.id),
    false,
  );
  assert.equal(
    publicBody.product.variants.some((variant) => variant.id === regularVariant.id),
    true,
  );

  const customerUser = await createCheckoutUser('CUSTOMER');
  const customerSession = await loginCheckoutUser(customerUser.email);
  const cart = await checkoutApiRequest(
    `/api/cart/items/${archivedVariant.id}`,
    'PUT',
    {
      expectedOwner: 'CUSTOMER',
      expectedCartId: '000000000000000000000000',
      expectedVersion: 0,
      quantity: '1',
    },
    customerSession,
  );
  assert.equal(cart.status, 409);
  const balance = await InventoryBalance.findOne({ variantId: archivedVariant.id }).lean();
  assert.equal(BigInt(String(balance?.reserved)), 0n);
});

test('restoring an individually archived SKU removes only its archive state and leaves it inactive', async () => {
  const fixture = await createLifecycleFixture({ variantActive: [true, true] });
  const [restoredVariant, sibling] = fixture.variants;
  assert.ok(restoredVariant && sibling);
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/variants/${restoredVariant.id}/archive`, 'POST', {}, admin))
      .status,
    200,
  );
  const restored = await checkoutApiRequest(
    `/api/admin/catalog/variants/${restoredVariant.id}/restore`,
    'POST',
    {},
    admin,
  );
  assert.equal(restored.status, 200, await restored.clone().text());
  const variant = await Variant.findById(restoredVariant.id).lean();
  assert.equal(variant?.isArchived, false);
  assert.equal(variant?.isActive, false);
  assert.equal((await Variant.findById(sibling.id).lean())?.isActive, true);
  assert.equal((await Variant.findById(sibling.id).lean())?.isArchived, false);
  const events = await CatalogLifecycleEvent.find({ targetType: 'VARIANT', targetId: restoredVariant.id })
    .sort({ occurredAt: 1 })
    .lean();
  assert.deepEqual(
    events.map((event) => [event.action, String(event.actorId)]),
    [
      ['ARCHIVE', adminId],
      ['RESTORE', adminId],
    ],
  );
  assert.ok(variant?.lastRestoredAt instanceof Date);
  assert.equal(String(variant?.lastRestoredBy), adminId);
});

async function withDroppedUniqueIndex(
  model: typeof Product | typeof Variant,
  field: string,
  operation: () => Promise<void>,
) {
  const collection = model.collection as unknown as {
    indexes(): Promise<Array<{ name?: string; key: Record<string, number> }>>;
    dropIndex(name: string): Promise<unknown>;
    createIndex(keys: Record<string, 1>, options: { unique: true }): Promise<unknown>;
  };
  const indexes = await collection.indexes();
  const index = indexes.find((candidate) => (candidate.key as Record<string, number>)[field] === 1);
  assert.ok(index, `Expected unique index for ${field} in guarded test database.`);
  await collection.dropIndex(index.name!);
  try {
    await operation();
  } finally {
    await collection.createIndex({ [field]: 1 }, { unique: true });
  }
}

test('restore rejects legacy productCode/slug conflicts and keeps target archived', async () => {
  for (const field of ['productCode', 'slug'] as const) {
    const fixture = await createLifecycleFixture();
    assert.equal(
      (
        await checkoutApiRequest(
          `/api/admin/catalog/products/${fixture.product.id}/archive`,
          'POST',
          {},
          admin,
        )
      ).status,
      200,
    );
    await withDroppedUniqueIndex(Product, field, async () => {
      const conflictingProduct = await Product.findById(fixture.product.id).lean();
      assert.ok(conflictingProduct);
      const conflictingId = new mongoose.Types.ObjectId();
      try {
        await Product.collection.insertOne({
          ...conflictingProduct,
          _id: conflictingId,
          productCode:
            field === 'productCode' ? conflictingProduct.productCode : `OTHER-${fixture.product.productCode}`,
          slug: field === 'slug' ? conflictingProduct.slug : `other-${fixture.product.slug}`,
          isArchived: false,
          businessStatus: 'DISCONTINUED',
        });
        const restore = await checkoutApiRequest(
          `/api/admin/catalog/products/${fixture.product.id}/restore`,
          'POST',
          {},
          admin,
        );
        assert.equal(restore.status, 409, await restore.clone().text());
        const body = (await restore.json()) as { error: { code: string; field: string } };
        assert.equal(body.error.code, 'CATALOG_IDENTIFIER_CONFLICT');
        assert.equal(body.error.field, field);
        assert.equal((await Product.findById(fixture.product.id).lean())?.isArchived, true);
        assert.equal(
          await CatalogLifecycleEvent.countDocuments({ targetId: fixture.product.id, action: 'RESTORE' }),
          0,
        );
      } finally {
        await Product.deleteOne({ _id: conflictingId });
      }
    });
  }

  const skuFixture = await createLifecycleFixture();
  const sku = skuFixture.variants[0]!;
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/variants/${sku.id}/archive`, 'POST', {}, admin)).status,
    200,
  );
  await withDroppedUniqueIndex(Variant, 'sku', async () => {
    const conflictingId = new mongoose.Types.ObjectId();
    try {
      await Variant.collection.insertOne({
        _id: conflictingId,
        productId: new mongoose.Types.ObjectId(skuFixture.product.id),
        sku: sku.sku,
        attributes: { legacy: 'TEST_ONLY' },
        priceVnd: 1n,
        isActive: false,
        isArchived: false,
        lifecycleVersion: 0,
        shippingGroupId: null,
      });
      const restore = await checkoutApiRequest(
        `/api/admin/catalog/variants/${sku.id}/restore`,
        'POST',
        {},
        admin,
      );
      assert.equal(restore.status, 409);
      const body = (await restore.json()) as { error: { code: string; field: string } };
      assert.equal(body.error.code, 'CATALOG_IDENTIFIER_CONFLICT');
      assert.equal(body.error.field, 'sku');
      assert.equal((await Variant.findById(sku.id).lean())?.isArchived, true);
      assert.equal(await CatalogLifecycleEvent.countDocuments({ targetId: sku.id, action: 'RESTORE' }), 0);
    } finally {
      await Variant.deleteOne({ _id: conflictingId });
    }
  });
});

test('category preview and one confirmation archive a full branch atomically; a child selling product blocks everything', async () => {
  const root = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Lifecycle root' },
    admin,
  );
  assert.equal(root.status, 201);
  const rootId = ((await root.json()) as { category: { id: string } }).category.id;
  const child = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Lifecycle child', parentId: rootId },
    admin,
  );
  assert.equal(child.status, 201);
  const childId = ((await child.json()) as { category: { id: string } }).category.id;
  const fixture = await createLifecycleFixture({ categoryId: childId, variantActive: [true] });

  const preview = await checkoutApiRequest(
    `/api/admin/catalog/categories/${rootId}/archive-preview`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(preview.status, 200);
  const previewBody = (await preview.json()) as {
    categories: Array<{ id: string; name: string }>;
    blockers: Array<{
      productId: string;
      name: string;
      productCode: string;
      categoryId: string;
      categoryName: string;
    }>;
  };
  assert.deepEqual(
    previewBody.categories.map((category) => category.id),
    [rootId, childId],
  );
  assert.equal(previewBody.blockers.length, 1);
  assert.equal(previewBody.blockers[0]?.productId, fixture.product.id);
  assert.equal(previewBody.blockers[0]?.name, fixture.product.name);
  assert.equal(previewBody.blockers[0]?.productCode, fixture.product.productCode);
  assert.equal(previewBody.blockers[0]?.categoryId, childId);
  assert.equal(previewBody.blockers[0]?.categoryName, 'Lifecycle child');

  const parentBlocked = await checkoutApiRequest(
    `/api/admin/catalog/categories/${rootId}/archive`,
    'POST',
    {},
    admin,
  );
  assert.equal(parentBlocked.status, 409);
  const blockedBody = (await parentBlocked.json()) as {
    error: { code: string; details?: { blockers?: unknown[] } };
  };
  assert.equal(blockedBody.error.code, 'CATEGORY_HAS_SELLABLE_PRODUCTS');
  assert.equal(blockedBody.error.details?.blockers?.length, 1);
  for (const categoryId of [rootId, childId]) {
    assert.notEqual((await Category.findById(categoryId).lean())?.isArchived, true);
    assert.equal(
      await CatalogLifecycleEvent.countDocuments({
        targetType: 'CATEGORY',
        targetId: categoryId,
        action: 'ARCHIVE',
      }),
      0,
    );
  }

  const discontinued = await checkoutApiRequest(
    `/api/admin/catalog/products/${fixture.product.id}`,
    'PATCH',
    { businessStatus: 'DISCONTINUED' },
    admin,
  );
  assert.equal(discontinued.status, 200);
  const clearPreview = await checkoutApiRequest(
    `/api/admin/catalog/categories/${rootId}/archive-preview`,
    'GET',
    undefined,
    admin,
  );
  assert.equal(((await clearPreview.json()) as { blockers: unknown[] }).blockers.length, 0);
  const reactivated = await checkoutApiRequest(
    `/api/admin/catalog/products/${fixture.product.id}`,
    'PATCH',
    { businessStatus: 'ACTIVE' },
    admin,
  );
  assert.equal(reactivated.status, 200);
  const staleConfirmation = await checkoutApiRequest(
    `/api/admin/catalog/categories/${rootId}/archive`,
    'POST',
    {},
    admin,
  );
  assert.equal(staleConfirmation.status, 409);
  assert.equal((await Category.findById(rootId).lean())?.isArchived, false);
  assert.equal((await Category.findById(childId).lean())?.isArchived, false);
  const quietAgain = await checkoutApiRequest(
    `/api/admin/catalog/products/${fixture.product.id}`,
    'PATCH',
    { businessStatus: 'DISCONTINUED' },
    admin,
  );
  assert.equal(quietAgain.status, 200);
  const archivedBranch = await checkoutApiRequest(
    `/api/admin/catalog/categories/${rootId}/archive`,
    'POST',
    {},
    admin,
  );
  assert.equal(archivedBranch.status, 200, await archivedBranch.clone().text());
  const archiveBody = (await archivedBranch.json()) as {
    categories: Array<{ id: string }>;
    lifecycleEvents: Array<{ targetId: string; action: string; actorId: string }>;
  };
  assert.deepEqual(
    archiveBody.categories.map((category) => category.id),
    [rootId, childId],
  );
  assert.equal(archiveBody.lifecycleEvents.length, 2);
  assert.ok(
    archiveBody.lifecycleEvents.every((event) => event.action === 'ARCHIVE' && event.actorId === adminId),
  );
  for (const categoryId of [rootId, childId]) {
    assert.equal((await Category.findById(categoryId).lean())?.isArchived, true);
    assert.equal(
      await CatalogLifecycleEvent.countDocuments({
        targetType: 'CATEGORY',
        targetId: categoryId,
        action: 'ARCHIVE',
      }),
      1,
    );
  }
  const publicCategories = await checkoutApiRequest('/api/catalog/categories');
  assert.equal(publicCategories.status, 200);
  assert.equal(
    ((await publicCategories.json()) as { categories: Array<{ id: string }> }).categories.some(
      (category) => category.id === rootId,
    ),
    false,
  );
});

test('category branch archive rollback is all-or-nothing and legacy hidden state stays non-public through restore', async () => {
  const rootResponse = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Legacy hidden root' },
    admin,
  );
  const rootId = ((await rootResponse.json()) as { category: { id: string } }).category.id;
  const childResponse = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Legacy hidden child', parentId: rootId },
    admin,
  );
  const childId = ((await childResponse.json()) as { category: { id: string } }).category.id;
  const fixture = await createLifecycleFixture({ categoryId: childId, variantActive: [true] });
  await Category.updateOne({ _id: rootId }, { $set: { isActive: false } });
  await Product.updateOne({ _id: fixture.product.id }, { $set: { businessStatus: 'DISCONTINUED' } });

  let insertCount = 0;
  const restoreHook = setCatalogLifecycleTestHooks({
    beforeEventInsert: ({ targetType, action }) => {
      if (targetType === 'CATEGORY' && action === 'ARCHIVE' && ++insertCount === 2)
        throw new Error('TEST_ONLY branch audit insert failure');
    },
  });
  try {
    const failed = await checkoutApiRequest(
      `/api/admin/catalog/categories/${rootId}/archive`,
      'POST',
      {},
      admin,
    );
    assert.equal(failed.status, 503);
  } finally {
    restoreHook();
  }
  for (const categoryId of [rootId, childId]) {
    assert.notEqual((await Category.findById(categoryId).lean())?.isArchived, true);
    assert.equal(
      await CatalogLifecycleEvent.countDocuments({
        targetType: 'CATEGORY',
        targetId: categoryId,
        action: 'ARCHIVE',
      }),
      0,
    );
  }
  assert.equal((await Category.findById(rootId).lean())?.isActive, false);
  assert.equal((await checkoutApiRequest('/api/catalog/categories')).status, 200);
  const hiddenPublicTree = await checkoutApiRequest('/api/catalog/categories');
  assert.equal(
    ((await hiddenPublicTree.json()) as { categories: Array<{ id: string }> }).categories.some(
      (category) => category.id === rootId,
    ),
    false,
  );

  const archived = await checkoutApiRequest(
    `/api/admin/catalog/categories/${rootId}/archive`,
    'POST',
    {},
    admin,
  );
  assert.equal(archived.status, 200);
  const restored = await checkoutApiRequest(
    `/api/admin/catalog/categories/${rootId}/restore`,
    'POST',
    {},
    admin,
  );
  assert.equal(restored.status, 200);
  const rootAfterRestore = await Category.findById(rootId).lean();
  assert.equal(rootAfterRestore?.isArchived, false);
  assert.equal(rootAfterRestore?.isActive, false);
  assert.equal((await Category.findById(childId).lean())?.isArchived, true);
  const publicTree = await checkoutApiRequest('/api/catalog/categories');
  assert.equal(
    ((await publicTree.json()) as { categories: Array<{ id: string }> }).categories.some(
      (category) => category.id === rootId,
    ),
    false,
  );
});

test('category preview is ADMIN-only and category PATCH rejects legacy visibility writes', async () => {
  const response = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Visibility immutable' },
    admin,
  );
  const categoryId = ((await response.json()) as { category: { id: string } }).category.id;
  const staffPreview = await checkoutApiRequest(
    `/api/admin/catalog/categories/${categoryId}/archive-preview`,
    'GET',
    undefined,
    staff,
  );
  const customerPreview = await checkoutApiRequest(
    `/api/admin/catalog/categories/${categoryId}/archive-preview`,
    'GET',
    undefined,
    customer,
  );
  assert.equal(staffPreview.status, 403);
  assert.equal(customerPreview.status, 403);
  const unauthorizedArchive = await checkoutApiRequest(
    `/api/admin/catalog/categories/${categoryId}/archive`,
    'POST',
    {},
    staff,
  );
  assert.equal(unauthorizedArchive.status, 403);
  const forbiddenVisibility = await checkoutApiRequest(
    `/api/admin/catalog/categories/${categoryId}`,
    'PATCH',
    { isActive: false },
    admin,
  );
  assert.equal(forbiddenVisibility.status, 400);
  assert.equal((await Category.findById(categoryId).lean())?.isActive, true);
  assert.equal(
    await CatalogLifecycleEvent.countDocuments({ targetType: 'CATEGORY', targetId: categoryId }),
    0,
  );
});

test('category child restore requires a live parent and parent restore does not cascade', async () => {
  const root = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Restore root' },
    admin,
  );
  const rootId = ((await root.json()) as { category: { id: string } }).category.id;
  const child = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Restore child', parentId: rootId },
    admin,
  );
  const childId = ((await child.json()) as { category: { id: string } }).category.id;

  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/categories/${childId}/archive`, 'POST', {}, admin)).status,
    200,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/categories/${rootId}/archive`, 'POST', {}, admin)).status,
    200,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/categories/${childId}/restore`, 'POST', {}, admin)).status,
    409,
  );

  const restoredRoot = await checkoutApiRequest(
    `/api/admin/catalog/categories/${rootId}/restore`,
    'POST',
    {},
    admin,
  );
  assert.equal(restoredRoot.status, 200);
  const restoredRootBody = (await restoredRoot.json()) as {
    category: { isArchived: boolean; isActive: boolean; lastRestoredBy: string };
  };
  assert.equal(restoredRootBody.category.isArchived, false);
  assert.equal(restoredRootBody.category.isActive, true);
  assert.equal(restoredRootBody.category.lastRestoredBy, adminId);
  assert.equal((await Category.findById(childId).lean())?.isArchived, true);
  const archivedChildren = await checkoutApiRequest(
    '/api/admin/catalog/categories/archived?q=Restore+child',
    'GET',
    undefined,
    admin,
  );
  assert.equal(((await archivedChildren.json()) as { totalItems: number }).totalItems, 1);

  const movedRoot = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Restore destination' },
    admin,
  );
  const movedRootId = ((await movedRoot.json()) as { category: { id: string } }).category.id;
  const restoredChild = await checkoutApiRequest(
    `/api/admin/catalog/categories/${childId}/restore`,
    'POST',
    { targetParentId: movedRootId },
    admin,
  );
  assert.equal(restoredChild.status, 200, await restoredChild.clone().text());
  const childAfter = await Category.findById(childId).lean();
  assert.equal(String(childAfter?.parentId), movedRootId);
  assert.equal(childAfter?.isActive, true);
});

test('category archival races with activating its only SKU without violating effective availability', async () => {
  const fixture = await createLifecycleFixture({ variantActive: [false] });
  const variant = fixture.variants[0]!;
  const [archiveResult, activateResult] = await Promise.all([
    checkoutApiRequest(`/api/admin/catalog/categories/${fixture.category.id}/archive`, 'POST', {}, admin),
    checkoutApiRequest(`/api/admin/catalog/variants/${variant.id}`, 'PATCH', { isActive: true }, admin),
  ]);
  const category = await Category.findById(fixture.category.id).lean();
  const finalProduct = await Product.findById(fixture.product.id).lean();
  const finalVariant = await Variant.findById(variant.id).lean();
  assert.ok(category && finalProduct && finalVariant);
  const categoryArchived = category.isArchived === true;
  const forSale =
    finalProduct.businessStatus === 'ACTIVE' &&
    !finalProduct.isArchived &&
    finalVariant.isActive &&
    !finalVariant.isArchived &&
    !category.isArchived &&
    category.isActive;
  assert.equal(categoryArchived && forSale, false);
  assert.ok(
    [archiveResult.status, activateResult.status].every((status) => status === 200 || status === 409),
  );
});

test('product archive gates a SKU activation that races with the parent transition', async () => {
  const fixture = await createLifecycleFixture({ variantActive: [false] });
  const variant = fixture.variants[0]!;
  const [archiveResponse, activateResponse] = await Promise.all([
    checkoutApiRequest(`/api/admin/catalog/products/${fixture.product.id}/archive`, 'POST', {}, admin),
    checkoutApiRequest(`/api/admin/catalog/variants/${variant.id}`, 'PATCH', { isActive: true }, admin),
  ]);
  assert.ok(
    [archiveResponse.status, activateResponse.status].every((status) => status === 200 || status === 409),
  );
  const product = await Product.findById(fixture.product.id).lean();
  const currentVariant = await Variant.findById(variant.id).lean();
  assert.ok(product && currentVariant);
  assert.equal(product.isArchived, true);
  const effectivelySellable =
    product.businessStatus === 'ACTIVE' &&
    !product.isArchived &&
    currentVariant.isActive &&
    !currentVariant.isArchived;
  assert.equal(effectivelySellable, false);
});

test('category archive serializes against child creation and child restore', async () => {
  const rootResponse = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Child-create race root' },
    admin,
  );
  const rootId = ((await rootResponse.json()) as { category: { id: string } }).category.id;
  const [archiveRoot, createChild] = await Promise.all([
    checkoutApiRequest(`/api/admin/catalog/categories/${rootId}/archive`, 'POST', {}, admin),
    checkoutApiRequest(
      '/api/admin/catalog/categories',
      'POST',
      { name: 'Child-create race child', parentId: rootId },
      admin,
    ),
  ]);
  assert.ok(
    [archiveRoot.status, createChild.status].every(
      (status) => status === 200 || status === 201 || status === 400 || status === 409,
    ),
  );
  assert.ok(archiveRoot.status === 200 || createChild.status === 201);
  const childCount = await Category.countDocuments({ parentId: rootId, isArchived: { $ne: true } });
  const rootAfterRace = await Category.findById(rootId).lean();
  assert.ok(rootAfterRace);
  assert.equal(rootAfterRace.isArchived === true && childCount > 0, false);
  assert.equal(
    rootAfterRace.isArchived === true && createChild.status === 201,
    (await Category.findOne({ parentId: rootId, name: 'Child-create race child' }).lean())?.isArchived ===
      true,
  );

  const restoreRootResponse = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Child-restore race root' },
    admin,
  );
  const restoreRootId = ((await restoreRootResponse.json()) as { category: { id: string } }).category.id;
  const childResponse = await checkoutApiRequest(
    '/api/admin/catalog/categories',
    'POST',
    { name: 'Child-restore race child', parentId: restoreRootId },
    admin,
  );
  const childId = ((await childResponse.json()) as { category: { id: string } }).category.id;
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/categories/${childId}/archive`, 'POST', {}, admin)).status,
    200,
  );
  assert.equal(
    (await checkoutApiRequest(`/api/admin/catalog/categories/${restoreRootId}/archive`, 'POST', {}, admin))
      .status,
    200,
  );
  const [restoreChild, rearchiveRoot] = await Promise.all([
    checkoutApiRequest(`/api/admin/catalog/categories/${childId}/restore`, 'POST', {}, admin),
    checkoutApiRequest(`/api/admin/catalog/categories/${restoreRootId}/archive`, 'POST', {}, admin),
  ]);
  assert.ok([restoreChild.status, rearchiveRoot.status].every((status) => status === 200 || status === 409));
  const rootFinal = await Category.findById(restoreRootId).lean();
  const childFinal = await Category.findById(childId).lean();
  assert.ok(rootFinal && childFinal);
  assert.equal(rootFinal.isArchived === true && childFinal.isArchived !== true, false);
});
