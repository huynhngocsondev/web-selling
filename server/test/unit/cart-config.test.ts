import assert from 'node:assert/strict';
import test from 'node:test';
import { readGuestCartInactivityDays } from '../../src/config.js';

test('guest cart inactivity config defaults to the owner-confirmed 30 days', () => {
  assert.equal(readGuestCartInactivityDays(undefined), 30);
  assert.equal(readGuestCartInactivityDays(''), 30);
  assert.equal(readGuestCartInactivityDays('  '), 30);
  assert.equal(readGuestCartInactivityDays('30'), 30);
});

test('guest cart inactivity config accepts positive integer overrides', () => {
  assert.equal(readGuestCartInactivityDays('1'), 1);
  assert.equal(readGuestCartInactivityDays('365'), 365);
});

test('guest cart inactivity config rejects invalid, non-positive, non-integer and unsafe durations', () => {
  for (const value of ['0', '-1', '1.5', 'NaN', '1e2', '9007199254740992', '100000001']) {
    assert.throws(() => readGuestCartInactivityDays(value), `must reject ${JSON.stringify(value)}`);
  }
});
