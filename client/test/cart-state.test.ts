import assert from 'node:assert/strict';
import test from 'node:test';
import { isCartDto } from '../src/cart/cart-state.ts';

const validCart = {
  owner: 'GUEST',
  cartId: '65b000000000000000000001',
  guestContext: { state: 'ACTIVE', reason: null },
  version: 0,
  items: [
    {
      variantId: '64b000000000000000000001',
      image: null,
      sku: 'SOFA-OAK-2S',
      productName: 'Sofa gỗ sồi',
      productSlug: 'sofa-go-soi',
      variantAttributes: { material: 'Gỗ sồi', size: '2 chỗ' },
      variantAttributeLabels: { material: 'Chất liệu', size: 'Kích thước' },
      quantity: '2',
      unitPriceVnd: '0',
      lineTotalVnd: '0',
      priceAtAddVnd: '12500000',
      availability: { state: 'AVAILABLE', availableQuantity: '5' },
      statusMessage: null,
    },
  ],
  eligibleSubtotalVnd: '0',
  excludedUnavailableCount: 0,
};

test('cart DTO validator accepts exact decimal quantities and zero VND as a valid current price', () => {
  assert.equal(isCartDto(validCart), true);
  const legacyItem = { ...validCart.items[0] };
  delete (legacyItem as Partial<typeof legacyItem>).variantAttributeLabels;
  assert.equal(isCartDto({ ...validCart, items: [legacyItem] }), true);
});

test('cart DTO validator rejects invalid owner, identifiers, version and line shape', () => {
  assert.equal(isCartDto({ ...validCart, owner: 'STAFF' }), false);
  assert.equal(isCartDto({ ...validCart, cartId: 'not-an-object-id' }), false);
  assert.equal(isCartDto({ ...validCart, version: Number.MAX_SAFE_INTEGER + 1 }), false);
  assert.equal(isCartDto({ ...validCart, items: [{ ...validCart.items[0], variantId: 'bad' }] }), false);
});

test('cart DTO validator rejects malformed quantities, negative or numeric prices, and unknown availability states', () => {
  const item = validCart.items[0];
  assert.equal(isCartDto({ ...validCart, items: [{ ...item, quantity: '0' }] }), false);
  assert.equal(isCartDto({ ...validCart, items: [{ ...item, quantity: '01' }] }), false);
  assert.equal(isCartDto({ ...validCart, items: [{ ...item, quantity: 2 }] }), false);
  assert.equal(isCartDto({ ...validCart, items: [{ ...item, unitPriceVnd: '-1' }] }), false);
  assert.equal(isCartDto({ ...validCart, items: [{ ...item, unitPriceVnd: 0 }] }), false);
  assert.equal(
    isCartDto({ ...validCart, items: [{ ...item, image: { url: 'https://example.test/image.png' } }] }),
    false,
  );
  assert.equal(
    isCartDto({ ...validCart, items: [{ ...item, variantAttributeLabels: { material: 12 } }] }),
    false,
  );
  assert.equal(
    isCartDto({
      ...validCart,
      items: [{ ...item, availability: { state: 'IN_STOCK', availableQuantity: '5' } }],
    }),
    false,
  );
});

test('cart DTO validator accepts archived product and SKU snapshot lines as unavailable', () => {
  const item = validCart.items[0];
  for (const state of ['PRODUCT_ARCHIVED', 'VARIANT_ARCHIVED']) {
    assert.equal(
      isCartDto({
        ...validCart,
        items: [
          {
            ...item,
            image: null,
            unitPriceVnd: null,
            lineTotalVnd: null,
            availability: { state, availableQuantity: null },
            statusMessage: 'Đã lưu trữ.',
          },
        ],
        eligibleSubtotalVnd: '0',
        excludedUnavailableCount: 1,
      }),
      true,
    );
  }
});

test('cart DTO validator requires coherent line totals, status, and reset context', () => {
  const item = validCart.items[0];
  assert.equal(isCartDto({ ...validCart, items: [{ ...item, lineTotalVnd: '1' }] }), false);
  assert.equal(isCartDto({ ...validCart, items: [{ ...item, statusMessage: 1 }] }), false);
  assert.equal(
    isCartDto({
      ...validCart,
      guestContext: { state: 'RESET', reason: 'PREVIOUS_CONTEXT_UNAVAILABLE' },
    }),
    true,
  );
  assert.equal(
    isCartDto({
      ...validCart,
      guestContext: { state: 'RESET', reason: null },
    }),
    false,
  );
});
