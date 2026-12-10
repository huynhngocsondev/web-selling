import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n, { detectInitialLanguage } from '../src/i18n/index.ts';
import LanguageSwitcher from '../src/components/LanguageSwitcher.tsx';
import { resources } from '../src/i18n/resources.ts';
import { formatVnd } from '../src/lib/format.ts';
import {
  orderStatusLabel,
  paymentStatusLabel,
  receiptReasonLabel,
} from '../src/payments/admin-financial-utils.ts';
import { variantAvailabilityLabel } from '../src/catalog/variant-selection.ts';
import { returnReasonLabel } from '../src/orders/return-labels.ts';
import { validateReturnSubmission } from '../src/orders/return-request-validation.ts';
import { AuthApiError } from '../src/api.ts';
import { customerPaymentMethodLabel } from '../src/orders/payment-method-label.ts';

function leaves(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, entry]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof entry === 'object' && entry !== null ? leaves(entry, path) : [path];
  });
}

function leafValues(value: object, prefix = ''): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return typeof entry === 'object' && entry !== null
        ? Object.entries(leafValues(entry, path))
        : [[path, String(entry)]];
    }),
  );
}

test('all registered namespaces have matching keys in Vietnamese and English', () => {
  assert.deepEqual(Object.keys(resources.vi).sort(), Object.keys(resources.en).sort());
  for (const namespace of Object.keys(resources.vi) as (keyof typeof resources.vi)[]) {
    assert.deepEqual(
      leaves(resources.vi[namespace]).sort(),
      leaves(resources.en[namespace]).sort(),
      namespace,
    );
    const viValues = leafValues(resources.vi[namespace]);
    const enValues = leafValues(resources.en[namespace]);
    for (const [key, vi] of Object.entries(viValues)) {
      const en = enValues[key]!;
      assert.ok(vi.trim() && en.trim(), `${namespace}:${key} must not be empty`);
      const placeholders = (text: string) =>
        [...text.matchAll(/\{\{\s*([\w]+)\s*\}\}/g)].map((match) => match[1]).sort();
      assert.deepEqual(placeholders(vi), placeholders(en), `${namespace}:${key} interpolation`);
    }
  }
});

test('language defaults to Vietnamese even when browser language is English', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        navigator: { language: 'en-US' },
        localStorage: { getItem: () => null },
      },
    });
    assert.equal(detectInitialLanguage(), 'vi');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { localStorage: { getItem: () => 'en' } },
    });
    assert.equal(detectInitialLanguage(), 'en');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: () => {
            throw new Error('blocked');
          },
        },
      },
    });
    assert.equal(detectInitialLanguage(), 'vi');
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('language toggle shows the current flag and names the next language', async () => {
  await i18n.changeLanguage('vi');
  const vi = renderToStaticMarkup(createElement(LanguageSwitcher, { compact: true }));
  assert.match(vi, /<button[^>]*aria-label="Chuyển sang English"/);
  assert.match(vi, /fill="#DA251D"/);
  assert.doesNotMatch(vi, /combobox|listbox/);

  await i18n.changeLanguage('en');
  const en = renderToStaticMarkup(createElement(LanguageSwitcher, { compact: false }));
  assert.match(en, /<button[^>]*aria-label="Switch to Tiếng Việt"/);
  assert.match(en, /fill="#012169"/);
  assert.match(en, />English<\/span>/);
  await i18n.changeLanguage('vi');
});

test('cart translation keys match in Vietnamese and English', () => {
  assert.deepEqual(leaves(resources.vi.cart).sort(), leaves(resources.en.cart).sort());
});

test('checkout address and summary keys match in Vietnamese and English', () => {
  assert.deepEqual(leaves(resources.vi.checkout).sort(), leaves(resources.en.checkout).sort());
});

test('account and catalog keys match in Vietnamese and English', () => {
  assert.deepEqual(leaves(resources.vi.account).sort(), leaves(resources.en.account).sort());
  assert.deepEqual(leaves(resources.vi.catalog).sort(), leaves(resources.en.catalog).sort());
});

test('payment keys match and simulator messages retain their meanings in both languages', async () => {
  assert.deepEqual(leaves(resources.vi.payment).sort(), leaves(resources.en.payment).sort());
  await i18n.changeLanguage('en');
  assert.match(i18n.t('payment:simulator.noticeMessage'), /do not.*transfer real money/i);
  assert.match(
    i18n.t('payment:simulator.result.RECONCILIATION_REQUIRED'),
    /not automatically confirmed or reopened/,
  );
  await i18n.changeLanguage('vi');
  assert.match(i18n.t('payment:simulator.noticeMessage'), /không chuyển tiền thật/);
});

test('order progress keys match in Vietnamese and English', () => {
  assert.deepEqual(leaves(resources.vi.order).sort(), leaves(resources.en.order).sort());
});

test('order detail keeps cancelled order, collected payment and refunded money distinct', async () => {
  await i18n.changeLanguage('en');
  assert.equal(i18n.t('order:detail.orderStatus.CANCELLED'), 'Cancelled');
  assert.equal(i18n.t('order:detail.paymentStatus.PAID'), 'Payment confirmed');
  assert.equal(i18n.t('order:detail.refundStatus.REFUNDED'), 'Fully refunded');
  assert.match(i18n.t('order:detail.cancelledReceipt'), /tracked separately/);
  assert.equal(i18n.t('order:detail.lineCount', { count: 2 }), '2 lines');
  assert.equal(
    i18n.t('order:inTransit.lossRecord', {
      reference: 'R-1',
      quantity: '2',
      remaining: '1',
      reason: 'Damaged',
    }),
    'Record: R-1 · Reported lost 2, remaining 1 · Damaged',
  );
  await i18n.changeLanguage('vi');
  assert.equal(i18n.t('order:detail.paymentStatus.PAID'), 'Đã xác nhận thanh toán');
  assert.equal(i18n.t('order:detail.refundStatus.REFUNDED'), 'Đã hoàn đủ');
});

test('unmapped local API errors retain their specific meaning in English', async () => {
  await i18n.changeLanguage('en');
  const notFound = new AuthApiError('Không tìm thấy đơn hàng.', 0, 'INVALID_RESPONSE');
  assert.equal(notFound.message, 'Không tìm thấy đơn hàng.');
  assert.equal(notFound.code, 'INVALID_RESPONSE');
  const csrf = new AuthApiError(i18n.t('common:api.csrfUnavailable'), 0, 'INVALID_RESPONSE');
  assert.match(csrf.message, /security token/i);
  await i18n.changeLanguage('vi');
});

test('an unknown payment method is not labelled as simulated', async () => {
  await i18n.changeLanguage('en');
  assert.equal(customerPaymentMethodLabel('LOCAL_SIMULATOR'), 'Simulated payment');
  assert.equal(customerPaymentMethodLabel('FUTURE_PROVIDER'), 'FUTURE_PROVIDER');
  assert.equal(customerPaymentMethodLabel('COD'), 'Cash on delivery');
  await i18n.changeLanguage('vi');
  assert.equal(customerPaymentMethodLabel('FUTURE_PROVIDER'), 'FUTURE_PROVIDER');
});

test('report keys match in Vietnamese and English', () => {
  assert.deepEqual(leaves(resources.vi.report).sort(), leaves(resources.en.report).sort());
});

test('voucher keys match in Vietnamese and English', () => {
  assert.deepEqual(leaves(resources.vi.voucher).sort(), leaves(resources.en.voucher).sort());
});

test('shipping keys match in Vietnamese and English', () => {
  assert.deepEqual(leaves(resources.vi.shipping).sort(), leaves(resources.en.shipping).sort());
});

test('inventory keys match in Vietnamese and English', () => {
  assert.deepEqual(leaves(resources.vi.inventory).sort(), leaves(resources.en.inventory).sort());
});

test('return reasons and validation switch language without changing reason codes', async () => {
  const line = { description: 'broken', explanation: '', visibleDefect: true, evidenceIds: [] };
  await i18n.changeLanguage('en');
  assert.equal(returnReasonLabel('DAMAGED_ON_DELIVERY'), 'Damaged on delivery');
  assert.match(validateReturnSubmission([line]) ?? '', /upload a photo/i);
  await i18n.changeLanguage('vi');
  assert.equal(returnReasonLabel('DAMAGED_ON_DELIVERY'), 'Hư hỏng khi giao');
  assert.match(validateReturnSubmission([line]) ?? '', /tải ảnh minh chứng/u);
});

test('shared payment and variant status labels follow language without changing codes', async () => {
  await i18n.changeLanguage('en');
  assert.equal(orderStatusLabel('CANCELLED'), 'Cancelled');
  assert.equal(paymentStatusLabel('PAID'), 'Confirmed');
  assert.match(receiptReasonLabel('RECEIPT_LATE'), /payment deadline/);
  assert.equal(variantAvailabilityLabel('OUT_OF_STOCK'), 'Out of stock');
  await i18n.changeLanguage('vi');
  assert.equal(orderStatusLabel('CANCELLED'), 'Đã hủy');
  assert.equal(variantAvailabilityLabel('OUT_OF_STOCK'), 'Hết hàng');
});

test('cart labels and VND formatting follow the active language', async () => {
  await i18n.changeLanguage('en');
  assert.equal(i18n.t('cart:page.title'), 'Cart');
  assert.equal(i18n.t('cart:line.removeAria', { name: 'Sofa' }), 'Remove Sofa from cart');
  assert.equal(formatVnd('1234567'), '1,234,567 ₫');

  await i18n.changeLanguage('vi');
  assert.equal(i18n.t('cart:page.title'), 'Giỏ hàng');
  assert.equal(formatVnd('1234567'), '1.234.567 ₫');
});
