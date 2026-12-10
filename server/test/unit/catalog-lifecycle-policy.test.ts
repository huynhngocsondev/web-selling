import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categoryBranchArchiveBlocker,
  effectiveVariantSellability,
  findIdentifierConflict,
  isCatalogRecordArchived,
} from '../../src/catalog/catalog-lifecycle-policy.js';

test('legacy documents without archive fields remain unarchived', () => {
  assert.equal(isCatalogRecordArchived({}), false);
  assert.equal(isCatalogRecordArchived({ isArchived: false }), false);
  assert.equal(isCatalogRecordArchived({ isArchived: true }), true);
});

test('product archive gates all child SKUs without changing their individual state', () => {
  const activeSku = { isActive: true, isArchived: false };
  const inactiveSku = { isActive: false, isArchived: false };
  assert.equal(
    effectiveVariantSellability({
      productBusinessStatus: 'ACTIVE',
      productArchived: true,
      variantActive: activeSku.isActive,
      variantArchived: activeSku.isArchived,
      categoryPathActive: true,
    }),
    false,
  );
  assert.equal(
    effectiveVariantSellability({
      productBusinessStatus: 'ACTIVE',
      productArchived: true,
      variantActive: inactiveSku.isActive,
      variantArchived: inactiveSku.isArchived,
      categoryPathActive: true,
    }),
    false,
  );
  assert.deepEqual(activeSku, { isActive: true, isArchived: false });
  assert.deepEqual(inactiveSku, { isActive: false, isArchived: false });
});

test('individual SKU archive and restored inactive state independently block effective sale', () => {
  const common = {
    productBusinessStatus: 'ACTIVE',
    productArchived: false,
    categoryPathActive: true,
  } as const;
  assert.equal(effectiveVariantSellability({ ...common, variantActive: true, variantArchived: true }), false);
  assert.equal(
    effectiveVariantSellability({ ...common, variantActive: false, variantArchived: false }),
    false,
  );
  assert.equal(effectiveVariantSellability({ ...common, variantActive: true, variantArchived: false }), true);
});

test('category branch archive is blocked by selling products, not unarchived descendants', () => {
  assert.equal(categoryBranchArchiveBlocker({ sellableProductCount: 3 }), 'CATEGORY_HAS_SELLABLE_PRODUCTS');
  assert.equal(categoryBranchArchiveBlocker({ sellableProductCount: 0 }), null);
});

test('legacy identifier collisions are reported with the exact unique field', () => {
  assert.equal(findIdentifierConflict({ sku: 'SKU-1' }, [{ sku: 'SKU-1' }]), 'sku');
  assert.equal(findIdentifierConflict({ productCode: 'P-1' }, [{ productCode: 'P-1' }]), 'productCode');
  assert.equal(findIdentifierConflict({ slug: 'p-1' }, [{ slug: 'p-1' }]), 'slug');
  assert.equal(findIdentifierConflict({ sku: 'SKU-2' }, [{ sku: 'SKU-1' }]), null);
});
