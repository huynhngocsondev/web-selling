import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeReportChartGroupParam, vietnamReportDefaults } from '../src/reports/report-defaults';

test('report defaults use current Vietnam month', () => {
  assert.deepEqual(vietnamReportDefaults(Date.UTC(2026, 10, 29, 16, 0, 0)), {
    from: '2026-11-01',
    to: '2026-11-29',
  });
  // 20:00 UTC on 28/11 is already 29/11 in Asia/Ho_Chi_Minh.
  assert.deepEqual(vietnamReportDefaults(Date.UTC(2026, 10, 28, 20, 0, 0)), {
    from: '2026-11-01',
    to: '2026-11-29',
  });
  assert.deepEqual(vietnamReportDefaults(Date.UTC(2026, 10, 30, 20, 0, 0)), {
    from: '2026-12-01',
    to: '2026-12-01',
  });
});

test('chart period defaults to day and accepts only day/month/year', () => {
  assert.equal(normalizeReportChartGroupParam(null), 'day');
  assert.equal(normalizeReportChartGroupParam('day'), 'day');
  assert.equal(normalizeReportChartGroupParam('month'), 'month');
  assert.equal(normalizeReportChartGroupParam('year'), 'year');
  assert.equal(normalizeReportChartGroupParam('DEMO'), 'day');
  assert.equal(normalizeReportChartGroupParam('quarter'), 'day');
});
