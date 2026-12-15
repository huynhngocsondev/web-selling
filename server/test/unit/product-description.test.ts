import assert from 'node:assert/strict';
import test from 'node:test';
import {
  descriptionImageUrls,
  descriptionPlainText,
  parseProductDescription,
} from '../../src/catalog/product-description.js';

test('structured description keeps text and local image references without trusting HTML', () => {
  const input = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Sofa thử' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Mềm', marks: [{ type: 'bold' }] }] },
      { type: 'image', attrs: { src: '/api/catalog/images/aaaaaaaaaaaaaaaaaaaaaaaa', alt: 'Ảnh sản phẩm' } },
    ],
  };
  const parsed = parseProductDescription(input);
  assert.ok(parsed);
  assert.equal(descriptionPlainText(parsed), 'Sofa thử\nMềm');
  assert.deepEqual(descriptionImageUrls(parsed), ['/api/catalog/images/aaaaaaaaaaaaaaaaaaaaaaaa']);
});

test('description rejects active content, external images, oversized content and nested unsupported nodes', () => {
  for (const content of [
    [{ type: 'script', content: [{ type: 'text', text: 'X' }] }],
    [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'X', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
        ],
      },
    ],
    [{ type: 'image', attrs: { src: 'https://outside.example/a.png', alt: 'Ảnh' } }],
    [{ type: 'image', attrs: { src: 'data:image/png;base64,YQ==', alt: 'Ảnh' } }],
    [{ type: 'paragraph', content: [{ type: 'text', text: 'a'.repeat(10_001) }] }],
    [
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              { type: 'image', attrs: { src: '/api/catalog/images/aaaaaaaaaaaaaaaaaaaaaaaa', alt: 'Ảnh' } },
            ],
          },
        ],
      },
    ],
  ]) {
    assert.throws(() => parseProductDescription({ type: 'doc', content }));
  }
  assert.equal(parseProductDescription(null), null);
});
