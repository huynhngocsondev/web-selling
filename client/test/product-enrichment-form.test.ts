import assert from 'node:assert/strict';
import test from 'node:test';
import {
  linesToValues,
  parseProductReferenceIds,
  parseSpecifications,
  productReferenceIdsToLines,
  specificationsToLines,
  valuesToLines,
} from '../src/catalog/admin/product-enrichment.js';

test('highlights parse preserves order and rejects duplicates', () => {
  assert.deepEqual(linesToValues('  Gỗ tự nhiên \n\nKhử mùi  ', 6, 160, 'Điểm nổi bật'), [
    'Gỗ tự nhiên',
    'Khử mùi',
  ]);
  assert.deepEqual(valuesToLines(['A', 'B']), 'A\nB');
  assert.throws(() => linesToValues('A\nA', 6, 160, 'Điểm nổi bật'), /không được trùng/);
  assert.throws(() => linesToValues('A\nB\nC\nD\nE\nF\nG', 6, 160, 'Điểm nổi bật'), /tối đa 6/);
});

test('specifications parse label/value pairs and reject malformed lines', () => {
  assert.deepEqual(parseSpecifications('Chất liệu: Gỗ sồi\nKích thước: 120 cm'), [
    { label: 'Chất liệu', value: 'Gỗ sồi' },
    { label: 'Kích thước', value: '120 cm' },
  ]);
  assert.deepEqual(specificationsToLines([{ label: 'Màu', value: 'Nâu' }]), 'Màu: Nâu');
  assert.throws(() => parseSpecifications('Chất liệu'), /dạng "Tên: Giá trị"/);
  assert.throws(() => parseSpecifications('Chất liệu:'), /cả tên và giá trị/);
});

test('product references are lowercase, unique, capped and never self', () => {
  const ids = ['aaaaaaaaaaaaaaaaaaaaaaaa', 'BBBBBBBBBBBBBBBBBBBBBBBB'];
  assert.deepEqual(
    parseProductReferenceIds(ids.join('\n'), 'Sản phẩm liên quan'),
    ids.map((id) => id.toLowerCase()),
  );
  assert.deepEqual(productReferenceIdsToLines(ids), ids.join('\n'));
  assert.throws(
    () => parseProductReferenceIds(`${ids[0]}\n${ids[0]}`, 'Sản phẩm liên quan'),
    /không được trùng/,
  );
  assert.throws(
    () => parseProductReferenceIds(ids[0], 'Sản phẩm liên quan', ids[0].toUpperCase()),
    /chính sản phẩm này/,
  );
  assert.throws(() => parseProductReferenceIds('not-an-id', 'Sản phẩm liên quan'), /ID sản phẩm hợp lệ/);
});
