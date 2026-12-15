import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLocalCatalogContent } from '../../src/cli/local-catalog-content.js';

const image = { url: '/api/catalog/images/aaaaaaaaaaaaaaaaaaaaaaaa', altText: 'Sofa Penny — ảnh nguồn' };

test('local catalog enriches only source-backed color, material and measurements', () => {
  const result = buildLocalCatalogContent(
    {
      name: 'Sofa Penny 3 Chỗ',
      category: 'Sofa băng',
      sourceCode: '3*119984',
      facts: [
        'Sofa 3 chỗ',
        'Màu xám',
        'Vải Tana 902; chân kim loại sơn',
        'Dài 2400 mm; rộng 880 mm; cao 850 mm',
      ],
    },
    image,
  );
  assert.deepEqual(
    result.specifications.map(({ label }) => label),
    ['Số chỗ theo tên/mô tả', 'Màu sắc', 'Vật liệu/hoàn thiện theo nguồn', 'Dài', 'Rộng', 'Cao'],
  );
  assert.match(result.description, /dài 2400 mm, rộng 880 mm, cao 850 mm/);
  assert.equal(result.descriptionContent.content.filter((node) => node.type === 'image').length, 1);
  assert.ok(result.description.length > 420);
  assert.ok(!result.description.includes('Bảo hành một năm'));
});

test('missing measurements are not inferred from a product name', () => {
  const result = buildLocalCatalogContent(
    {
      name: 'Ghế Bành Oriental',
      category: 'Armchair',
      sourceCode: '3*113321',
      facts: ['Armchair; màu Cream'],
    },
    image,
  );
  assert.equal(
    result.specifications.some(({ label }) => label === 'Dài'),
    false,
  );
  assert.match(result.description, /chưa công bố đủ số đo tổng thể/);
});

test('an individually reviewed factual note adds distinct context without changing product specs', () => {
  const result = buildLocalCatalogContent(
    {
      name: 'Sofa 3 Chỗ Moretti II Màu Nâu',
      category: 'Sofa băng',
      sourceCode: '3*120307',
      specifications: [{ label: 'Màu sắc', value: 'Nâu' }],
      editorialNote: 'Mẫu có tựa lưng cao, đệm ngồi nhiều lớp và lớp bọc da theo trang sản phẩm nguồn.',
    },
    image,
  );
  assert.match(result.description, /tựa lưng cao, đệm ngồi nhiều lớp/);
  assert.match(result.shortDescription, /tựa lưng cao, đệm ngồi nhiều lớp/);
  assert.ok(result.highlights.some((line) => line.includes('tựa lưng cao')));
  assert.deepEqual(result.specifications, [{ label: 'Màu sắc', value: 'Nâu' }]);
});

test('source accessories are not presented as this storefront’s included goods', () => {
  const result = buildLocalCatalogContent(
    {
      name: 'Sofa Vintage Mansion Hoa',
      category: 'Sofa băng',
      sourceCode: '3*120273',
      specifications: [
        { label: 'Sản phẩm bao gồm', value: 'Ghế sofa kèm 7 gối trang trí' },
        { label: 'Chất liệu', value: 'Vải polyester' },
      ],
    },
    image,
  );
  assert.deepEqual(result.specifications, [{ label: 'Chất liệu', value: 'Vải polyester' }]);
  assert.doesNotMatch(result.description, /kèm 7 gối/);
});
