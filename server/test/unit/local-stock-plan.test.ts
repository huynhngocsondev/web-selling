import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalStockPlan, localStockPlanHash } from '../../src/cli/local-stock-plan.js';

const variants = Array.from({ length: 100 }, (_, product) => {
  const code = `NX-${1000000 + product}`;
  return Array.from({ length: product % 3 === 0 ? 3 : 2 }, (_, option) => ({
    id: `${product}-${option}`,
    productId: String(product),
    productCode: code,
    sku: `${code}-V${String(option + 1).padStart(2, '0')}`,
  }));
}).flat();

test('total 10–20 is split fairly across each product, not each SKU', () => {
  const plan = buildLocalStockPlan(variants);
  assert.equal(plan.length, 234);
  assert.equal(localStockPlanHash(plan), localStockPlanHash(buildLocalStockPlan([...variants].reverse())));
  for (const product of new Set(plan.map((line) => line.productId))) {
    const lines = plan.filter((line) => line.productId === product);
    const total = lines.reduce((sum, line) => sum + line.quantity, 0);
    assert.ok(total >= 10 && total <= 20);
    assert.ok(lines.every((line) => line.productTotal === total && line.quantity > 0));
    assert.ok(
      Math.max(...lines.map((line) => line.quantity)) - Math.min(...lines.map((line) => line.quantity)) <= 1,
    );
  }
});

test('missing or duplicate SKU aborts allocation', () => {
  assert.throws(() => buildLocalStockPlan(variants.slice(1)));
  assert.throws(() => buildLocalStockPlan([...variants.slice(0, -1), variants[0]!]));
});
