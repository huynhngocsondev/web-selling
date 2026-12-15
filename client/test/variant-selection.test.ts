import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CatalogVariant } from '../src/api.js';
import { cardVariants } from '../src/catalog/card-variants.js';
import { isConfiguredColorHex, resolveSwatch } from '../src/catalog/swatch-color.js';
import VariantSelector from '../src/catalog/VariantSelector.js';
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

test('out-of-stock attribute options are muted without visible warning text but remain selectable', () => {
  const variants = [
    variant({ id: 'oos', sku: 'OOS', attributes: { material: 'Gỗ' }, availability: 'OUT_OF_STOCK' }),
    variant({ id: 'ready', sku: 'READY', attributes: { material: 'Sắt' } }),
    variant({
      id: 'unknown',
      sku: 'UNKNOWN',
      attributes: { material: 'Mây' },
      availability: 'STOCK_NOT_CONFIRMED',
    }),
    variant({ id: 'inactive', sku: 'INACTIVE', attributes: { material: 'Nhựa' }, isActive: false }),
  ];
  const groups = buildVariantGroups(variants);
  assert.equal(groups[0].options[0].disabled, false);
  assert.equal(groups[0].options[2].availability, 'STOCK_NOT_CONFIRMED');
  const markup = renderToStaticMarkup(
    createElement(VariantSelector, { groups, selection: {}, onChange: () => {} }),
  );
  const out = markup.match(/<label[^>]*title="Hết hàng"[\s\S]*?<\/label>/)?.[0];
  assert.ok(out);
  assert.match(out, /aria-describedby="variant-material-0-status"/);
  assert.doesNotMatch(out, /<input[^>]*disabled/);
  assert.match(out, /border-line bg-surface-muted text-secondary-text/);
  assert.match(out, /<span id="variant-material-0-status" class="sr-only">Hết hàng<\/span>/);
  assert.match(markup, /title="Ngừng hoạt động"[\s\S]*?>Ngừng hoạt động<\/span>/);
  assert.doesNotMatch(markup, /title="Chưa ghi nhận tồn kho"/);
});

test('a configured display color overrides legacy samples without combining distinct names', () => {
  const colorHex = '#382E14';
  const variants = ['Kem', 'Kem', 'New weave'].map((color, i) =>
    variant({ id: String(i), sku: `sample-${i}`, attributes: { color, material: String(i) }, colorHex }),
  );
  const colors = buildVariantGroups(variants).find((g) => g.key === 'color')!.options;
  assert.deepEqual(
    colors.map((o) => o.label),
    ['Kem', 'New weave'],
  );
  const solid = { kind: 'solid', color: colorHex };
  assert.deepEqual(
    colors.map((o) => resolveSwatch(o.value, o.colorHex)),
    [solid, solid],
  );
  assert.deepEqual(resolveSwatch('#112233', colorHex), solid);
  assert.deepEqual(resolveSwatch('Kem + Nâu', colorHex, { url: '/fixture.png', altText: '' }), solid);
  assert.equal(isConfiguredColorHex('#do'), false);
  assert.deepEqual(resolveSwatch('Kem', '#do'), { kind: 'empty' });
  assert.equal(cardVariants(variants, 'Kem').directVariant, undefined);
});

test('display uses literal HEX or the SKU image without inventing a color from names', () => {
  const image = { url: '/fixture.png', altText: '' };
  assert.deepEqual(resolveSwatch('#112233'), { kind: 'solid', color: '#112233' });
  assert.deepEqual(resolveSwatch(' #aBc ', undefined, image), { kind: 'solid', color: '#aBc' });
  assert.deepEqual(resolveSwatch('Kem', undefined, image), { kind: 'image', image });
  assert.deepEqual(resolveSwatch('Kem + Nâu', undefined, image), { kind: 'image', image });
  assert.deepEqual(resolveSwatch('Kem + Nâu'), { kind: 'empty' });
  assert.deepEqual(resolveSwatch('Kem + New weave'), { kind: 'empty' });
  assert.deepEqual(resolveSwatch('#do'), { kind: 'empty' });
  assert.deepEqual(resolveSwatch('đỏ3'), { kind: 'empty' });
  assert.deepEqual(resolveSwatch('New weave'), { kind: 'empty' });
});

test('a representative quotes a finish but cannot purchase an unconfirmed size', () => {
  const sku = (id: string, color: string, size: string, priceVnd: string, available = true) =>
    variant({
      id,
      sku: id,
      attributes: { color, size },
      priceVnd,
      availability: available ? 'AVAILABLE' : 'OUT_OF_STOCK',
    });
  const sofa = [
    sku('01', 'Beige', '2', '6990000'),
    sku('02', 'Beige', '3', '8990000'),
    sku('03', 'Beige', '4', '3990000', false),
    sku('04', 'Olive', '2', '7490000'),
    sku('05', 'Olive', '3', '9490000'),
    sku('06', 'Grey', '3', '8490000'),
  ];
  const initial = cardVariants(sofa);
  assert.equal(initial.selectedColor, 'Beige');
  assert.equal(initial.displayVariant?.id, '01');
  assert.equal(initial.directVariant, undefined);
  assert.equal(initial.hasRange, true);
  const olive = cardVariants(sofa, 'Olive');
  assert.equal(olive.displayVariant?.id, '04');
  const groups = buildVariantGroups(olive.visible);
  assert.equal(resolveSelectedVariant(olive.visible, groups, { color: 'Olive' }), null);
  assert.equal(resolveSelectedVariant(olive.visible, groups, { color: 'Olive', size: '3' })?.id, '05');
  assert.equal(cardVariants(sofa, 'Grey').directVariant?.id, '06');
  assert.equal(cardVariants(sofa, 'Grey').hasRange, false);
});

test('ties keep source order; unavailable, unknown and absent stock never imply a buyable SKU', () => {
  const a = variant({ id: 'a', sku: 'A', priceVnd: '9007199254740993' });
  const b = { ...a, id: 'b' };
  const blocked = { ...a, id: 'c', priceVnd: '1', availability: 'OUT_OF_STOCK' as const };
  const view = cardVariants([{ ...blocked, isArchived: true }, blocked, b, a]);
  assert.equal(view.displayVariant?.id, 'b');
  assert.equal(view.hasRange, false);
  assert.equal(view.directVariant, undefined);
  assert.equal(cardVariants([blocked]).availability, 'OUT_OF_STOCK');
  assert.equal(
    cardVariants([blocked, { ...b, availability: 'STOCK_NOT_CONFIRMED' }]).availability,
    'STOCK_NOT_CONFIRMED',
  );
  assert.equal(cardVariants([{ ...a, isActive: false }]).inactive, true);
  assert.equal(cardVariants([]).directVariant, undefined);
  assert.equal(cardVariants([a]).colorKey, undefined);
});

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
  assert.deepEqual(
    groups.map((group) => group.key),
    ['color', 'material', BASE_VARIANT_GROUP_KEY],
  );
  assert.equal(groups[0].label, 'Màu sắc');
  assert.deepEqual(
    groups[0].options.map((option) => option.label),
    ['Xám nhạt', 'Kem'],
  );
  assert.equal(groups[1].label, 'Chất liệu');
  assert.deepEqual(
    groups[2].options.map((option) => option.label),
    ['Phiên bản gốc'],
  );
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
    variant({
      id: 'v1',
      sku: 'NX-01-01',
      attributes: { color: 'Xám nhạt', size: '160cm' },
      priceVnd: '100000',
    }),
    variant({
      id: 'v2',
      sku: 'NX-01-02',
      attributes: { color: 'Xám nhạt', size: '180cm' },
      priceVnd: '120000',
      availability: 'OUT_OF_STOCK',
    }),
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

  assert.deepEqual(
    colors.options.map((option) => [option.label, option.disabled]),
    [
      ['Đỏ', false],
      ['Xanh', false],
    ],
  );
  assert.deepEqual(
    sizes.options.map((option) => [option.label, option.disabled]),
    [
      ['S', false],
      ['L', false],
    ],
  );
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
    variant({
      id: 'v2',
      sku: 'NX-03-02',
      attributes: { color: 'Nâu' },
      isActive: false,
      availability: 'AVAILABLE',
    }),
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
  assert.deepEqual(
    groups.map((group) => group.key),
    ['color', BASE_VARIANT_GROUP_KEY],
  );

  const baseSelection = { [BASE_VARIANT_GROUP_KEY]: BASE_VARIANT_VALUE };
  assert.equal(resolveSelectedVariant(variants, groups, baseSelection)?.sku, 'NX-04');
  assert.equal(resolveSelectedVariant(variants, groups, { ...baseSelection, color: 'Kem' }), null);
  assert.deepEqual(
    toggleVariantSelection({ ...baseSelection, color: 'Kem' }, BASE_VARIANT_GROUP_KEY, BASE_VARIANT_VALUE),
    { color: 'Kem' },
  );
});

test('partial attribute sets get an explicit not-applicable option', () => {
  const variants = [
    variant({ id: 'v1', sku: 'NX-05-01', attributes: { color: 'Kem' } }),
    variant({ id: 'v2', sku: 'NX-05-02', attributes: { color: 'Nâu', material: 'Da' } }),
  ];
  const groups = buildVariantGroups(variants);
  const material = groups.find((group) => group.key === 'material')!;

  assert.deepEqual(
    material.options.map((option) => option.label),
    ['Da', 'Không áp dụng'],
  );
  const selection = { color: 'Kem', material: '' };
  assert.equal(resolveSelectedVariant(variants, groups, selection)?.sku, 'NX-05-01');
});
