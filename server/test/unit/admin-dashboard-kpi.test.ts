import assert from 'node:assert/strict';
import { test } from 'node:test';
import Order from '../../src/models/Order.js';
import User from '../../src/models/User.js';
import { readAdminDashboard } from '../../src/services/admin-dashboard-service.js';

function order(quantity: bigint, day: number, status = 'COMPLETED') {
  return {
    status,
    createdAt: new Date(Date.UTC(2026, 11, day)),
    totalVnd: 100n * quantity,
    items: [{ productName: 'Test', quantity }],
  };
}

for (const [current, previous, expected] of [
  [3n, 2n, '+50.0%'],
  [1n, 4n, '-75.0%'],
  [2n, 0n, '+100%'],
  [0n, 0n, '0%'],
] as const) {
  test(`dashboard products sold: ${previous} to ${current}, excluding cancellations`, async (t) => {
    const periods = [
      [...(current ? [order(current, 2)] : []), order(99n, 2, 'CANCELLED')],
      previous ? [order(previous, 1)] : [],
    ];
    const empty = { exec: async () => [] };
    t.mock.method(Order, 'find', (filter: { createdAt?: unknown }) => {
      if (!filter.createdAt) return { sort: () => ({ limit: () => ({ lean: () => empty }) }) };
      const rows = periods.shift();
      return { lean: () => ({ exec: async () => rows }) };
    });
    t.mock.method(User, 'find', () => ({ lean: () => empty }));
    t.mock.method(User, 'countDocuments', () => ({ exec: async () => 0 }));
    const report = await readAdminDashboard({ from: '2026-12-02', to: '2026-12-02' });
    const sold = report.kpis.find((kpi) => kpi.label === 'Sản phẩm bán ra');
    assert.equal(sold?.value, String(current));
    assert.equal(sold.change, expected);
    assert.equal(sold.positive, current >= previous);
  });
}
