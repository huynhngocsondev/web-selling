import assert from 'node:assert/strict';
import test from 'node:test';
import { clampPage, diacriticInsensitiveRegex, parseDateRange } from '../../src/search-query.js';

test('search regex matches Vietnamese names with or without accents and treats input literally', () => {
  assert.equal(diacriticInsensitiveRegex('giuong').test('Giường ngủ'), true);
  assert.equal(diacriticInsensitiveRegex('ĐO SOI').test('Đồ sồi'), true);
  assert.equal(diacriticInsensitiveRegex('a.b').test('a.b product'), true);
  assert.equal(diacriticInsensitiveRegex('a.b').test('axb product'), false);
});

test('pagination clamps a stale page after the result set shrinks', () => {
  assert.equal(clampPage(4, 21, 10), 3);
  assert.equal(clampPage(4, 0, 10), 1);
});

test('date filter treats the ending date as an inclusive calendar day', () => {
  const range = parseDateRange('2026-11-01', '2026-11-02', (message) => new Error(message));
  assert.equal(range?.$gte?.toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(range?.$lt?.toISOString(), '2026-11-03T00:00:00.000Z');
  assert.throws(() => parseDateRange('2026-11-03', '2026-11-02', (message) => new Error(message)));
  assert.throws(() => parseDateRange('2026-02-30', undefined, (message) => new Error(message)));
});
