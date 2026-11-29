import assert from 'node:assert/strict';
import test from 'node:test';
import { reportPeriodLabel } from '../../src/reports/business-report-service.js';

test('chart periods bucket by Vietnam calendar, not UTC date', () => {
  const lateUtc = new Date('2026-11-30T20:15:00.000Z'); // 01/12 03:15 Asia/Ho_Chi_Minh
  assert.equal(reportPeriodLabel(lateUtc, 'day'), '2026-12-01');
  assert.equal(reportPeriodLabel(lateUtc, 'month'), '2026-12');
  assert.equal(reportPeriodLabel(lateUtc, 'year'), '2026');

  const earlyUtc = new Date('2026-11-01T02:00:00.000Z'); // 01/11 09:00 Asia/Ho_Chi_Minh
  assert.equal(reportPeriodLabel(earlyUtc, 'day'), '2026-11-01');
  assert.equal(reportPeriodLabel(earlyUtc, 'month'), '2026-11');
  assert.equal(reportPeriodLabel(earlyUtc, 'year'), '2026');
});
