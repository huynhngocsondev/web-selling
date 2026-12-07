import assert from 'node:assert/strict';
import test from 'node:test';
import { isReportOrderEligible } from '../../src/reports/report-eligible-orders.js';

test('reports exclude simulated or missing orders even when old event scope says REAL', () => {
  const eligible = new Set(['real-order']);
  assert.equal(isReportOrderEligible('real-order', eligible, 'SALE'), true);
  assert.equal(isReportOrderEligible('simulated-order', eligible, 'SALE'), false);
  assert.equal(isReportOrderEligible('missing-order', eligible, 'COGS'), false);
  assert.equal(isReportOrderEligible(null, eligible, 'SALE'), false);
  assert.equal(isReportOrderEligible(null, eligible, 'DELIVERY_LOSS'), true);
});
