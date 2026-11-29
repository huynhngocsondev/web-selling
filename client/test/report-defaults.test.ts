import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeReportChartGroupParam, normalizeReportScopeParam, vietnamReportDefaults } from '../src/reports/report-defaults';

test('report defaults use current Vietnam month and REAL scope', () => {
  assert.deepEqual(vietnamReportDefaults(Date.UTC(2026, 10, 29, 16, 0, 0)), {
    from: '2026-11-01', to: '2026-11-29', scope: 'REAL',
  });
  // 20:00 UTC on 28/11 is already 29/11 in Asia/Ho_Chi_Minh.
  assert.deepEqual(vietnamReportDefaults(Date.UTC(2026, 10, 28, 20, 0, 0)), {
    from: '2026-11-01', to: '2026-11-29', scope: 'REAL',
  });
  assert.deepEqual(vietnamReportDefaults(Date.UTC(2026, 10, 30, 20, 0, 0)), {
    from: '2026-12-01', to: '2026-12-01', scope: 'REAL',
  });
});

test('scope absent means REAL; DEMO and unknown values stay UNCLASSIFIED', () => {
  assert.equal(normalizeReportScopeParam(null), 'REAL');
  assert.equal(normalizeReportScopeParam('REAL'), 'REAL');
  assert.equal(normalizeReportScopeParam('UNCLASSIFIED'), 'UNCLASSIFIED');
  assert.equal(normalizeReportScopeParam('DEMO'), 'UNCLASSIFIED');
  assert.equal(normalizeReportScopeParam(''), 'UNCLASSIFIED');
  assert.equal(normalizeReportScopeParam('OTHER'), 'UNCLASSIFIED');
});

test('chart period defaults to day and accepts only day/month/year', () => {
  assert.equal(normalizeReportChartGroupParam(null), 'day');
  assert.equal(normalizeReportChartGroupParam('day'), 'day');
  assert.equal(normalizeReportChartGroupParam('month'), 'month');
  assert.equal(normalizeReportChartGroupParam('year'), 'year');
  assert.equal(normalizeReportChartGroupParam('DEMO'), 'day');
  assert.equal(normalizeReportChartGroupParam('quarter'), 'day');
});
