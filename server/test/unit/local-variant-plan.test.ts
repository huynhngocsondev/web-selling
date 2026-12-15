import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalVariantPlan, localVariantPlanHash } from '../../src/cli/local-variant-plan.js';

const products = Array.from({ length: 100 }, (_, index) => ({
  id: String(index + 1),
  code: `NX-${1000000 + index}`,
  slug: `product-${index + 1}`,
  category: index % 2 ? 'Ghế ăn' : 'Sofa băng',
}));

test('a stable plan gives every product two or three distinct, priced demo options', () => {
  const plan = buildLocalVariantPlan(products);
  const reversed = buildLocalVariantPlan([...products].reverse());
  assert.deepEqual(plan, reversed);
  assert.equal(localVariantPlanHash(plan), localVariantPlanHash(reversed));
  assert.equal(plan.length, 234);
  assert.equal(new Set(plan.map((item) => item.sku)).size, 234);
  assert.equal(new Set(plan.map((item) => item.productId)).size, 100);
  for (const product of products) {
    const choices = plan.filter((item) => item.productId === product.id);
    assert.ok(choices.length === 2 || choices.length === 3);
    assert.equal(new Set(choices.map((item) => item.option)).size, choices.length);
    assert.ok(choices.every((item) => BigInt(item.priceVnd) > 0n));
    assert.ok(BigInt(choices[1]!.priceVnd) > BigInt(choices[0]!.priceVnd));
  }
});

test('unknown category or duplicate product code blocks the plan', () => {
  assert.throws(() => buildLocalVariantPlan(products.map((item) => ({ ...item, category: 'Unapproved' }))));
  assert.throws(() => buildLocalVariantPlan([...products.slice(0, 99), products[0]!]));
});
