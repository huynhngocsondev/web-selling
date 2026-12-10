import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

type Taxonomy = {
  categories: Array<{ name: string; children: string[] }>;
  currentProductAssignment: Record<
    string,
    { child?: string; defaultChild?: string; overrides?: Record<string, string> }
  >;
};
type SourceManifest = { items: Array<{ category: string; slug: string }> };

const taxonomy = JSON.parse(
  await readFile(resolve(process.cwd(), '../docs/catalog-refresh-2026-11/category-taxonomy.json'), 'utf8'),
) as Taxonomy;
const source = JSON.parse(
  await readFile(resolve(process.cwd(), '../docs/catalog-refresh-2026-11/products.json'), 'utf8'),
) as SourceManifest;

function resolveChild(category: string, slug: string): { root: string; child: string } {
  const assignment = taxonomy.currentProductAssignment[category];
  assert.ok(assignment, `missing assignment for source category ${category}`);
  const child = assignment.overrides?.[slug] ?? assignment.child ?? assignment.defaultChild;
  assert.ok(child, `missing leaf for ${slug}`);
  const parent = taxonomy.categories.find((group) => group.children.includes(child));
  assert.ok(parent, `missing parent for child ${child}`);
  return { root: parent.name, child };
}

test('owner taxonomy contains the complete two-level category tree', () => {
  assert.equal(taxonomy.categories.length, 11);
  assert.equal(
    taxonomy.categories.reduce((count, group) => count + group.children.length, 0),
    56,
  );
  const roots = taxonomy.categories.map((group) => group.name);
  const children = taxonomy.categories.flatMap((group) => group.children);
  assert.equal(new Set(roots).size, roots.length);
  assert.equal(new Set(children).size, children.length);
  assert.equal(roots.filter((name) => children.includes(name)).length, 0);
});

test('all imported products have a specific leaf assignment under the owner taxonomy', () => {
  assert.equal(source.items.length, 30);
  const counts = new Map<string, number>();
  for (const item of source.items) {
    const { root, child } = resolveChild(item.category, item.slug);
    counts.set(`${root} > ${child}`, (counts.get(`${root} > ${child}`) ?? 0) + 1);
  }
  assert.deepEqual(
    [...counts].sort(([left], [right]) => left.localeCompare(right)),
    [
      ['BÀN > Bàn ăn', 4],
      ['BÀN > Bàn nước', 3],
      ['GHẾ > Armchair', 5],
      ['GHẾ > Ghế ăn', 3],
      ['GIƯỜNG & NỆM > Giường', 3],
      ['SOFA > Sofa băng', 8],
      ['SOFA > Sofa góc', 1],
      ['TỦ & KỆ > Tủ tivi', 3],
    ].sort(([left], [right]) => String(left).localeCompare(String(right))),
  );
});
