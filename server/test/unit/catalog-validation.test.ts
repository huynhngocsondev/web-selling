import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';
import { CatalogError, parseVnd, requireObjectId, serializeVnd } from '../../src/catalog/errors.js';
import {
  assertCategoryCanReceiveChild,
  assertCategoryCanReceiveProduct,
  eligibleLeafIds,
  isCategoryPathActive,
  validateCategoryTree,
} from '../../src/catalog/category-tree.js';

test('parseVnd accepts zero and exact int64 decimal values', () => {
  assert.equal(parseVnd('0'), 0n);
  assert.equal(parseVnd('9223372036854775807'), 9_223_372_036_854_775_807n);
});

test('parseVnd rejects negative, non-integer, numeric and overflowing values', () => {
  for (const value of ['-1', '1.5', '', '01', '9223372036854775808', 1, null]) {
    assert.throws(() => parseVnd(value), CatalogError);
  }
});

test('serializeVnd returns decimal strings without floating-point conversion', () => {
  assert.equal(serializeVnd(9_223_372_036_854_775_807n), '9223372036854775807');
  assert.equal(serializeVnd(null), null);
});

test('requireObjectId validates and constructs stable ObjectIds', () => {
  const id = '670000000000000000000001';
  assert.ok(requireObjectId(id, 'categoryId') instanceof Types.ObjectId);
  assert.throws(() => requireObjectId('not-an-id', 'categoryId'), CatalogError);
});

test('category tree accepts roots and leaves but rejects depth three and self cycles', () => {
  const root = { _id: 'a'.repeat(24), parentId: null, name: 'Root', isActive: true };
  const child = { _id: 'b'.repeat(24), parentId: root._id, name: 'Child', isActive: true };
  validateCategoryTree([root, child]);
  assert.throws(
    () =>
      validateCategoryTree([
        root,
        child,
        { _id: 'c'.repeat(24), parentId: child._id, name: 'Grandchild', isActive: true },
      ]),
    CatalogError,
  );
  assert.throws(() => validateCategoryTree([{ ...root, parentId: root._id }]), CatalogError);
});

test('category visibility follows ancestors and parent selection returns only active leaves', () => {
  const root = { _id: 'a'.repeat(24), parentId: null, name: 'Root', isActive: true };
  const child = { _id: 'b'.repeat(24), parentId: root._id, name: 'Child', isActive: true };
  const hiddenChild = { _id: 'c'.repeat(24), parentId: root._id, name: 'Hidden', isActive: false };
  assert.equal(isCategoryPathActive(child._id, [root, child, hiddenChild]), true);
  assert.equal(isCategoryPathActive(child._id, [{ ...root, isActive: false }, child, hiddenChild]), false);
  assert.deepEqual(eligibleLeafIds(root._id, [root, child, hiddenChild]), [child._id]);
  assert.deepEqual(eligibleLeafIds(child._id, [root, child]), [child._id]);
});

test('category guards protect parent-with-products and leaf-only assignment', () => {
  assert.throws(
    () =>
      assertCategoryCanReceiveChild({
        _id: 'a'.repeat(24),
        parentId: null,
        name: 'Root',
        isActive: true,
        directProductCount: 1,
      }),
    CatalogError,
  );
  assert.throws(
    () =>
      assertCategoryCanReceiveProduct({
        _id: 'a'.repeat(24),
        parentId: null,
        name: 'Root',
        isActive: true,
        childCount: 1,
      }),
    CatalogError,
  );
});
