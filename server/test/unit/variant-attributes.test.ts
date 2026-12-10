import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeStoredVariantAttributes,
  normalizeVariantAttributeMaps,
  normalizeVariantAttributeRows,
} from '../../src/catalog/variant-attributes.js';

test('suggested and custom attribute labels map to stable data keys', () => {
  const normalized = normalizeVariantAttributeRows([
    { key: 'color', label: 'Màu sắc', value: ' Xám ' },
    { key: 'material', label: 'Chất liệu', value: 'Vải' },
    { key: 'size', label: 'Kích thước', value: 'Lớn' },
    { label: 'Độ cứng', value: 'Cứng vừa' },
  ]);
  assert.deepEqual(normalized.attributes, {
    color: 'Xám',
    material: 'Vải',
    size: 'Lớn',
    'do-cung': 'Cứng vừa',
  });
  assert.deepEqual(normalized.attributeLabels, {
    color: 'Màu sắc',
    material: 'Chất liệu',
    size: 'Kích thước',
    'do-cung': 'Độ cứng',
  });
});

test('completely blank rows are omitted and an empty attribute map represents a default SKU', () => {
  const normalized = normalizeVariantAttributeRows([
    { key: 'color', label: ' ', value: '' },
    { key: '', label: '', value: '  ' },
  ]);
  assert.deepEqual(normalized.attributes, {});
  assert.deepEqual(normalized.attributeLabels, {});
  assert.equal(normalized.identity, '[]');
});

test('duplicate attribute names are rejected after Vietnamese accent and case normalization', () => {
  assert.throws(
    () =>
      normalizeVariantAttributeRows([
        { label: 'Màu sắc', value: 'Đỏ' },
        { label: 'Mau sac', value: 'Xanh' },
      ]),
    /bị lặp sau khi chuẩn hóa/,
  );
});

test('a row with only a name or only a value is rejected, while a blank row is allowed', () => {
  assert.throws(
    () => normalizeVariantAttributeRows([{ label: 'Chất liệu', value: '' }]),
    /Nhập cả tên thuộc tính và giá trị/,
  );
  assert.throws(
    () => normalizeVariantAttributeRows([{ label: '', value: 'Vải' }]),
    /Nhập cả tên thuộc tính và giá trị/,
  );
  assert.deepEqual(normalizeVariantAttributeRows([{ label: '', value: '' }]).attributes, {});
});

test('legacy material/color/size keys normalize to current friendly labels and comparable identities', () => {
  const legacy = normalizeStoredVariantAttributes({ material: 'Vải', color: 'Xám', size: 'Lớn' });
  const current = normalizeVariantAttributeMaps(
    { material: 'Vải', color: 'Xám', size: 'Lớn' },
    { material: 'Chất liệu', color: 'Màu sắc', size: 'Kích thước' },
  );
  assert.deepEqual(legacy.attributeLabels, { material: 'Chất liệu', color: 'Màu sắc', size: 'Kích thước' });
  assert.equal(legacy.identity, current.identity);
});
