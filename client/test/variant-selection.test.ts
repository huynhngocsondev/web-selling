import assert from 'node:assert/strict';
import test from 'node:test';
import type { CatalogVariant } from '../src/api.js';
import {
  BASE_VARIANT_GROUP_KEY,
  BASE_VARIANT_VALUE,
  buildVariantGroups,
  isSelectionComplete,
  resolveSelectedVariant,
  toggleVariantSelection,
  variantAvailabilityLabel,
} from '../src/catalog/variant-selection.js';

function variant(input: Partial<CatalogVariant> & Pick<CatalogVariant, 'id' | 'sku'>): CatalogVariant {
  return {
    attributes: {},
    attributeLabels: {},
    priceVnd: '1000',
    isActive: true,
    availability: 'AVAILABLE',
    ...input,
  };
}

test('groups come from real attributes and an unattributed variant gets a neutral group', () => {
  const variants = [
    variant({ id: 'v0', sku: 'NX-01', image: { url: 'https://example.test/base.webp', altText: 'Gốc' } }),
    variant({
      id: 'v1',
      sku: 'NX-02',
      attributes: { color: 'Xám nhạt', material: 'Gỗ tự nhiên' },
      attributeLabels: { color: 'Màu sắc', material: 'Chất liệu' },
    }),
    variant({
      id: 'v2',
      sku: 'NX-03',
      attributes: { color: 'Kem', material: 'Vải' },
      attributeLabels: { color: 'Màu sắc', material: 'Chất liệu' },
    }),
  ];

  const groups = buildVariantGroups(variants);
  assert.deepEqual(groups.map((group) => group.key), ['color', 'material', BASE_VARIANT_GROUP_KEY]);
  assert.equal(groups[0].label, 'Màu sắc');
  assert.deepEqual(groups[0].options.map((option) => option.label), ['Xám nhạt', 'Kem']);
  assert.equal(groups[1].label, 'Chất liệu');
  assert.deepEqual(groups[2].options.map((option) => option.label), ['Phiên bản gốc']);
  assert.equal(groups[2].options[0].image?.url, 'https://example.test/base.webp');

  // The base option is an alternative, not a fourth required attribute.
  const selection = { color: 'Kem', material: 'Vải' };
  assert.equal(isSelectionComplete(groups, selection), true);
  assert.equal(resolveSelectedVariant(variants, groups, selection)?.sku, 'NX-03');
});

test('deselecting one attribute immediately removes the resolved SKU', () => {
  const variants = [
    variant({ id: 'v0', sku: 'NX-01' }),
    variant({ id: 'v1', sku: 'NX-02', attributes: { color: 'Xám nhạt', material: 'Gỗ' } }),
    variant({ id: 'v2', sku: 'NX-03', attributes: { color: 'Kem', material: 'Vải' } }),
  ];
  const groups = buildVariantGroups(variants);

  assert.equal(isSelectionComplete(groups, {}), false);
  assert.equal(resolveSelectedVariant(variants, groups, {}), null);
  assert.equal(isSelectionComplete(groups, { color: 'Xám nhạt' }), false);
  assert.equal(resolveSelectedVariant(variants, groups, { color: 'Xám nhạt' }), null);

  const complete = { color: 'Xám nhạt', material: 'Gỗ' };
  assert.equal(resolveSelectedVariant(variants, groups, complete)?.sku, 'NX-02');
  const deselected = toggleVariantSelection(complete, 'material', 'Gỗ');
  assert.deepEqual(deselected, { color: 'Xám nhạt' });
  assert.equal(isSelectionComplete(groups, deselected), false);
  assert.equal(resolveSelectedVariant(variants, groups, deselected), null);
});

test('a complete combination resolves the exact variant, price and status', () => {
  const variants = [
    variant({ id: 'v1', sku: 'NX-01-01', attributes: { color: 'Xám nhạt', size: '160cm' }, priceVnd: '100000' }),
    variant({ id: 'v2', sku: 'NX-01-02', attributes: { color: 'Xám nhạt', size: '180cm' }, priceVnd: '120000', availability: 'OUT_OF_STOCK' }),
    variant({ id: 'v3', sku: 'NX-01-03', attributes: { color: 'Kem', size: '180cm' }, priceVnd: '140000' }),
  ];
  const groups = buildVariantGroups(variants);
  const selection = { color: 'Xám nhạt', size: '180cm' };
  const selected = resolveSelectedVariant(variants, groups, selection);

  assert.equal(isSelectionComplete(groups, selection), true);
  assert.equal(selected?.id, 'v2');
  assert.equal(selected?.sku, 'NX-01-02');
  assert.equal(selected?.priceVnd, '120000');
  assert.equal(variantAvailabilityLabel(selected?.availability), 'Hết hàng');
});

test('every option stays visible and selectable regardless of other group choices', () => {
  const variants = [
    variant({ id: 'v1', sku: 'NX-02-01', attributes: { color: 'Đỏ', size: 'S' } }),
    variant({ id: 'v2', sku: 'NX-02-02', attributes: { color: 'Xanh', size: 'L' } }),
  ];
  const groups = buildVariantGroups(variants);
  const colors = groups.find((group) => group.key === 'color')!;
  const sizes = groups.find((group) => group.key === 'size')!;

  assert.deepEqual(colors.options.map((option) => [option.label, option.disabled]), [
    ['Đỏ', false],
    ['Xanh', false],
  ]);
  assert.deepEqual(sizes.options.map((option) => [option.label, option.disabled]), [
    ['S', false],
    ['L', false],
  ]);
  assert.equal(resolveSelectedVariant(variants, groups, { color: 'Đỏ', size: 'L' }), null);
});

test('clicking a chosen option clears only its own group', () => {
  const start = { color: 'Đỏ', material: 'Nhựa PVC', size: 'S' };

  assert.deepEqual(toggleVariantSelection(start, 'color', 'Đỏ'), { material: 'Nhựa PVC', size: 'S' });
  assert.deepEqual(toggleVariantSelection(start, 'material', 'Nhựa PVC'), { color: 'Đỏ', size: 'S' });
  assert.deepEqual(toggleVariantSelection(start, 'size', 'S'), { color: 'Đỏ', material: 'Nhựa PVC' });
  assert.deepEqual(toggleVariantSelection(start, 'color', 'Xanh'), { ...start, color: 'Xanh' });
  assert.deepEqual(toggleVariantSelection({}, BASE_VARIANT_GROUP_KEY, BASE_VARIANT_VALUE), {
    [BASE_VARIANT_GROUP_KEY]: BASE_VARIANT_VALUE,
  });
});

test('out-of-stock stays distinguishable from inactive', () => {
  const variants = [
    variant({ id: 'v1', sku: 'NX-03-01', attributes: { color: 'Kem' }, availability: 'OUT_OF_STOCK' }),
    variant({ id: 'v2', sku: 'NX-03-02', attributes: { color: 'Nâu' }, isActive: false, availability: 'AVAILABLE' }),
  ];
  const groups = buildVariantGroups(variants);
  const colors = groups.find((group) => group.key === 'color')!;
  const cream = colors.options.find((option) => option.value === 'Kem')!;
  const brown = colors.options.find((option) => option.value === 'Nâu')!;

  assert.equal(cream.disabled, false);
  assert.equal(cream.availability, 'OUT_OF_STOCK');
  assert.equal(brown.disabled, true);
  assert.equal(brown.disabledReason, 'INACTIVE');
  assert.equal(variantAvailabilityLabel(cream.availability), 'Hết hàng');
  assert.equal(variantAvailabilityLabel(undefined), 'Chưa xác định tình trạng');
});

test('the neutral base option toggles independently and cannot fake a mixed combination', () => {
  const variants = [
    variant({ id: 'v0', sku: 'NX-04' }),
    variant({ id: 'v1', sku: 'NX-04-01', attributes: { color: 'Kem' } }),
  ];
  const groups = buildVariantGroups(variants);
  assert.deepEqual(groups.map((group) => group.key), ['color', BASE_VARIANT_GROUP_KEY]);

  const baseSelection = { [BASE_VARIANT_GROUP_KEY]: BASE_VARIANT_VALUE };
  assert.equal(resolveSelectedVariant(variants, groups, baseSelection)?.sku, 'NX-04');
  assert.equal(resolveSelectedVariant(variants, groups, { ...baseSelection, color: 'Kem' }), null);
  assert.deepEqual(toggleVariantSelection({ ...baseSelection, color: 'Kem' }, BASE_VARIANT_GROUP_KEY, BASE_VARIANT_VALUE), { color: 'Kem' });
});

test('partial attribute sets get an explicit not-applicable option', () => {
  const variants = [
    variant({ id: 'v1', sku: 'NX-05-01', attributes: { color: 'Kem' } }),
    variant({ id: 'v2', sku: 'NX-05-02', attributes: { color: 'Nâu', material: 'Da' } }),
  ];
  const groups = buildVariantGroups(variants);
  const material = groups.find((group) => group.key === 'material')!;

  assert.deepEqual(material.options.map((option) => option.label), ['Da', 'Không áp dụng']);
  const selection = { color: 'Kem', material: '' };
  assert.equal(resolveSelectedVariant(variants, groups, selection)?.sku, 'NX-05-01');
});
