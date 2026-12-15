import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLocalOrderReviewPlan,
  localOrderReviewPlanHash,
} from '../../src/cli/local-order-review-plan.js';

const products = Array.from({ length: 100 }, (_, index) => {
  const code = `NX-${1000000 + index}`;
  return {
    id: `product-${index}`,
    code,
    variants: Array.from({ length: index < 34 ? 3 : 2 }, (_, option) => ({
      id: `${index}-${option}`,
      sku: `${code}-V${String(option + 1).padStart(2, '0')}`,
      priceVnd: String(3_200_000 + index * 10_000 + option * 900_000),
    })),
  };
});
const customers = ['user-5', 'user-2', 'user-3', 'user-4', 'user-1'];

test('100 orders, 600 unique review slots, five customers, six occurrences per product', () => {
  const plan = buildLocalOrderReviewPlan(products, customers);
  assert.equal(plan.length, 100);
  assert.equal(plan.flatMap((order) => order.lines).length, 600);
  for (const customerId of customers) {
    assert.equal(plan.filter((order) => order.customerId === customerId).length, 20);
  }
  for (const product of products) {
    const lines = plan
      .filter((order) => order.lines.some((line) => line.productId === product.id))
      .flatMap((order) => order.lines.filter((line) => line.productId === product.id));
    assert.equal(lines.length, 6);
    assert.deepEqual(lines.map((line) => line.reviewOrdinal).sort(), [1, 2, 3, 4, 5, 6]);
    const skuCounts = new Map<string, number>();
    for (const line of lines) skuCounts.set(line.sku, (skuCounts.get(line.sku) ?? 0) + 1);
    assert.ok([...skuCounts.values()].every((count) => count <= 3));
  }
  for (const order of plan) {
    assert.equal(order.lines.length, 6);
    assert.equal(new Set(order.lines.map((line) => line.productId)).size, 6);
  }
  assert.equal(
    localOrderReviewPlanHash(plan),
    localOrderReviewPlanHash(buildLocalOrderReviewPlan([...products].reverse(), [...customers].reverse())),
  );
});

test('reject incomplete product, variant or account baseline', () => {
  assert.throws(() => buildLocalOrderReviewPlan(products.slice(1), customers));
  assert.throws(() => buildLocalOrderReviewPlan(products, customers.slice(1)));
  assert.throws(() => buildLocalOrderReviewPlan([...products.slice(0, -1), products[0]!], customers));
});
