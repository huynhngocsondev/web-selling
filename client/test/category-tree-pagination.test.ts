import assert from 'node:assert/strict';
import test from 'node:test';
import type { CatalogCategory } from '../src/api';
import { paginateCategoryTree } from '../src/catalog/admin/category-tree-pagination';

function category(id: string, children: CatalogCategory[] = []): CatalogCategory {
  return { id, name: id, parentId: null, children };
}

test('category tree pagination counts roots, not expanded children', () => {
  const roots = Array.from({ length: 11 }, (_, index) =>
    category(
      `root-${index + 1}`,
      index === 0
        ? Array.from({ length: 12 }, (_, childIndex) => ({
            id: `child-${childIndex + 1}`,
            name: `Child ${childIndex + 1}`,
            parentId: `root-${index + 1}`,
            children: [],
          }))
        : [],
    ),
  );

  const firstPage = paginateCategoryTree(roots, new Set(['root-1']), 1, 10);
  assert.equal(firstPage.totalRoots, 11);
  assert.equal(firstPage.totalPages, 2);
  assert.equal(firstPage.rows.filter((row) => row.level === 0).length, 10);
  assert.equal(firstPage.rows.length, 22);
  assert.equal(firstPage.rows.at(-1)?.category.id, 'root-10');

  const secondPage = paginateCategoryTree(roots, new Set(), 2, 10);
  assert.equal(secondPage.page, 2);
  assert.deepEqual(
    secondPage.rows.map((row) => row.category.id),
    ['root-11'],
  );
});

test('category tree pagination clamps requested page to available roots', () => {
  const result = paginateCategoryTree([category('root-1')], new Set(), 4, 10);
  assert.equal(result.page, 1);
  assert.equal(result.totalPages, 1);
  assert.deepEqual(
    result.rows.map((row) => row.category.id),
    ['root-1'],
  );
});
