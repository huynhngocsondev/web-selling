import assert from 'node:assert/strict';
import { test } from 'node:test';
import Order from '../../src/models/Order.js';
import User from '../../src/models/User.js';
import { readAdminDashboard } from '../../src/services/admin-dashboard-service.js';
import { isContactPhone } from '../../src/shipping/contact-phone.js';

test('delivery phone accepts formatted numbers and rejects invalid lengths and letters', () => {
  for (const phone of ['123', '', '090000000a', '1234567890123456'])
    assert.equal(isContactPhone(phone), false);
  for (const phone of ['0900000000', '+84 900 000 000', '123456789', '123456789012345'])
    assert.equal(isContactPhone(phone), true);
});

test('monthly dashboard includes every day through the last day', async (t) => {
  const empty = { exec: async () => [] };
  t.mock.method(Order, 'find', () => ({
    sort: () => ({ limit: () => ({ lean: () => empty }) }),
    lean: () => empty,
  }));
  t.mock.method(User, 'find', () => ({ lean: () => empty }));
  t.mock.method(User, 'countDocuments', () => ({ exec: async () => 0 }));
  const report = await readAdminDashboard({ from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(
    report.revenue.map((row) => row.label),
    Array.from({ length: 30 }, (_, i) => '11-' + String(i + 1).padStart(2, '0')),
  );
});
