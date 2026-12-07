import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeReportScope, REPORT_SCOPES } from '../../src/reports/report-scope.js';

test('legacy BusinessEvent and classification records still validate the two stored values', () => {
  assert.deepEqual([...REPORT_SCOPES], ['REAL', 'UNCLASSIFIED']);
});

test('legacy scope normalization remains fail-closed for historical data (not report selection)', () => {
  assert.equal(normalizeReportScope('REAL'), 'REAL');
  assert.equal(normalizeReportScope('UNCLASSIFIED'), 'UNCLASSIFIED');
  assert.equal(normalizeReportScope('DEMO'), 'UNCLASSIFIED');
  assert.equal(normalizeReportScope('SOMETHING_ELSE'), 'UNCLASSIFIED');
  assert.equal(normalizeReportScope(null), 'UNCLASSIFIED');
  assert.equal(normalizeReportScope(undefined), 'UNCLASSIFIED');
});
