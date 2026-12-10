import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import CatalogLifecycleEvent from '../../src/models/CatalogLifecycleEvent.js';
import Category from '../../src/models/Category.js';
import InventoryBalance from '../../src/models/InventoryBalance.js';
import Product from '../../src/models/Product.js';
import Variant from '../../src/models/Variant.js';
import Order from '../../src/models/Order.js';
import { createCategory, createProduct, createVariant } from '../../src/catalog/catalog-service.js';

const categoryIds = new Set<string>();
const productIds = new Set<string>();
const variantIds = new Set<string>();

export async function createLifecycleFixture(
  options: {
    categoryId?: string;
    parentId?: string;
    productStatus?: 'ACTIVE' | 'DISCONTINUED';
    variantActive?: boolean[];
  } = {},
) {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase();
  const category = options.categoryId
    ? { id: options.categoryId }
    : await createCategory({
        name: `Lifecycle ${suffix}`,
        ...(options.parentId ? { parentId: options.parentId } : {}),
      });
  categoryIds.add(category.id);
  const product = await createProduct({
    name: `Lifecycle product ${suffix}`,
    productCode: `LIFE-${suffix}`,
    slug: `lifecycle-${suffix.toLowerCase()}`,
    categoryId: category.id,
    businessStatus: options.productStatus ?? 'ACTIVE',
  });
  const variants = await Promise.all(
    (options.variantActive ?? [true]).map((isActive, index) =>
      createVariant(product.id, {
        sku: `LIFE-${suffix}-${index + 1}`,
        priceVnd: String(1_000_000 + index),
        attributes: { option: `TEST_ONLY-${index + 1}` },
        isActive,
      }),
    ),
  );
  productIds.add(product.id);
  for (const variant of variants) variantIds.add(variant.id);
  return { category, product, variants };
}

export async function createLifecycleCategoryTree() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
  const root = await createCategory({ name: `Lifecycle root ${suffix}` });
  const child = await createCategory({ name: `Lifecycle child ${suffix}`, parentId: root.id });
  categoryIds.add(root.id);
  categoryIds.add(child.id);
  return { root, child };
}

export async function cleanupCatalogLifecycleFixtures(): Promise<void> {
  const targetIds = [...categoryIds, ...productIds, ...variantIds];
  if (targetIds.length > 0) await CatalogLifecycleEvent.deleteMany({ targetId: { $in: targetIds } });
  if (variantIds.size > 0) {
    const ids = [...variantIds];
    await InventoryBalance.deleteMany({ variantId: { $in: ids } });
    await Variant.deleteMany({ _id: { $in: ids } });
  }
  if (productIds.size > 0) await Product.deleteMany({ _id: { $in: [...productIds] } });
  if (categoryIds.size > 0) await Category.deleteMany({ _id: { $in: [...categoryIds] } });
  categoryIds.clear();
  productIds.clear();
  variantIds.clear();
}

export async function assertCatalogLifecycleHistory(input: {
  targetType: 'PRODUCT' | 'VARIANT' | 'CATEGORY';
  targetId: string;
  actions: Array<'ARCHIVE' | 'RESTORE'>;
  actorId: string;
}): Promise<void> {
  const events = await CatalogLifecycleEvent.find({ targetType: input.targetType, targetId: input.targetId })
    .sort({ occurredAt: 1, _id: 1 })
    .lean()
    .exec();
  assert.deepEqual(
    events.map((event) => event.action),
    input.actions,
  );
  for (const event of events) {
    assert.equal(String(event.actorId), input.actorId);
    assert.ok(event.occurredAt instanceof Date && Number.isFinite(event.occurredAt.getTime()));
  }
}

export async function assertOrderPurchaseSnapshot(
  orderId: string,
  expected: {
    items: Array<{
      productName: string;
      sku: string;
      unitPriceVnd: string;
      quantity: string;
      lineTotalVnd: string;
    }>;
    subtotalVnd: string;
    totalVnd: string;
  },
): Promise<void> {
  const order = await Order.findById(orderId).lean().exec();
  assert.ok(order, 'Expected the pre-archive order snapshot to remain present.');
  assert.deepEqual(
    order.items.map((item) => ({
      productName: item.productName,
      sku: item.sku,
      unitPriceVnd: String(item.unitPriceVnd),
      quantity: String(item.quantity),
      lineTotalVnd: String(item.lineTotalVnd),
    })),
    expected.items,
  );
  assert.equal(String(order.subtotalVnd), expected.subtotalVnd);
  assert.equal(String(order.totalVnd), expected.totalVnd);
}
