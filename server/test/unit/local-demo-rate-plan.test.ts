import assert from 'node:assert/strict';
import test from 'node:test';
import { planLocalDemoRates } from '../../src/shipping/local-demo-rate-plan.js';

const codes = [
  '01',
  '04',
  '08',
  '11',
  '12',
  '14',
  '15',
  '19',
  '20',
  '22',
  '24',
  '25',
  '31',
  '33',
  '37',
  '38',
  '40',
  '42',
  '44',
  '46',
  '48',
  '51',
  '52',
  '56',
  '66',
  '68',
  '75',
  '79',
  '80',
  '82',
  '86',
  '91',
  '92',
  '96',
];
const cities = new Set(['01', '31', '46', '48', '79', '92']);
const rows = codes.map((sourceLocalityCode) => ({
  sourceLocalityCode,
  name: cities.has(sourceLocalityCode) ? 'Thành phố minh họa' : 'Tỉnh minh họa',
}));

test('local demo base fees are integers split 2/4/28, independent of SKU surcharges', () => {
  const plan = planLocalDemoRates(rows);
  assert.equal(plan.length, 34);
  assert.deepEqual([...new Set(plan.map((entry) => entry.baseFeeVnd))], [10_000n, 30_000n, 20_000n]);
  assert.equal(plan.filter((entry) => entry.baseFeeVnd === 10_000n).length, 2);
  assert.equal(plan.filter((entry) => entry.baseFeeVnd === 20_000n).length, 4);
  assert.equal(plan.filter((entry) => entry.baseFeeVnd === 30_000n).length, 28);
  assert.equal(plan.find((entry) => entry.sourceLocalityCode === '01')?.baseFeeVnd, 10_000n);
  assert.equal(plan.find((entry) => entry.sourceLocalityCode === '92')?.baseFeeVnd, 20_000n);
});

test('local rate plan refuses incomplete, duplicate or unexpected city codes', () => {
  assert.throws(() => planLocalDemoRates(rows.slice(1)));
  assert.throws(() => planLocalDemoRates([...rows.slice(1), rows[1]!]));
  assert.throws(() =>
    planLocalDemoRates(
      rows.map((row) => (row.sourceLocalityCode === '79' ? { ...row, name: 'Tỉnh minh họa' } : row)),
    ),
  );
});
