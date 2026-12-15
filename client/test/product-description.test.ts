import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ProductDescriptionContent from '../src/catalog/ProductDescriptionContent.tsx';
import {
  descriptionPlainText,
  isDescriptionDocument,
  legacyDescriptionDocument,
} from '../src/catalog/product-description.ts';

test('legacy plain text opens as editable paragraphs without dropping line breaks', () => {
  const doc = legacyDescriptionDocument('Dòng đầu\nDòng sau');
  assert.equal(isDescriptionDocument(doc), true);
  assert.equal(descriptionPlainText(doc), 'Dòng đầu\nDòng sau');
});

test('public rich content accepts product images and rejects unsafe image locations and markup', () => {
  assert.equal(
    isDescriptionDocument({
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: '/api/catalog/images/aaaaaaaaaaaaaaaaaaaaaaaa',
            alt: 'Sản phẩm',
          },
        },
      ],
    }),
    true,
  );
  for (const src of ['https://evil.invalid/x', 'javascript:alert(1)', 'data:image/png;base64,YQ==']) {
    assert.equal(
      isDescriptionDocument({
        type: 'doc',
        content: [{ type: 'image', attrs: { src, alt: 'Sản phẩm' } }],
      }),
      false,
    );
  }
  assert.equal(
    isDescriptionDocument({
      type: 'doc',
      content: [{ type: 'script', content: [{ type: 'text', text: 'x' }] }],
    }),
    false,
  );
});

test('public renderer escapes text instead of interpreting HTML as markup', () => {
  const html = renderToStaticMarkup(
    createElement(ProductDescriptionContent, {
      document: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '<script>alert(1)</script>' }] }],
      },
    }),
  );
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
});

test('description image stays compact without losing its accessible text', () => {
  const html = renderToStaticMarkup(
    createElement(ProductDescriptionContent, {
      document: {
        type: 'doc',
        content: [
          {
            type: 'image',
            attrs: { src: '/api/catalog/images/aaaaaaaaaaaaaaaaaaaaaaaa', alt: 'Ghế bành màu xanh' },
          },
        ],
      },
    }),
  );
  assert.match(html, /<figure[^>]*w-full max-w-xs/);
  assert.match(html, /<img[^>]*alt="Ghế bành màu xanh"[^>]*max-h-60 max-w-full object-contain/);
});
