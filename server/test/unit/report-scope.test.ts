import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeReportScope, REPORT_SCOPES } from '../../src/reports/report-scope.js';

test('T022: report scope has exactly two values after removing DEMO', () => {
  assert.deepEqual([...REPORT_SCOPES], ['REAL', 'UNCLASSIFIED']);
});

test('T022: only evidenced REAL stays REAL; legacy DEMO and unknown values fail closed to UNCLASSIFIED', () => {
  assert.equal(normalizeReportScope('REAL'), 'REAL');
  assert.equal(normalizeReportScope('UNCLASSIFIED'), 'UNCLASSIFIED');
  assert.equal(normalizeReportScope('DEMO'), 'UNCLASSIFIED');
  assert.equal(normalizeReportScope('SOMETHING_ELSE'), 'UNCLASSIFIED');
  assert.equal(normalizeReportScope(null), 'UNCLASSIFIED');
  assert.equal(normalizeReportScope(undefined), 'UNCLASSIFIED');
});
