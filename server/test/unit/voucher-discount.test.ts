import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateVoucherDiscount,
  isVoucherLineEligible,
  normalizeVoucherCode,
  type VoucherLineInput,
} from '../../src/vouchers/voucher-service.js';

function line(
  lineId: string,
  unitPriceVnd: bigint,
  quantity = 1n,
  categoryId: string | null = null,
  productId: string | null = null,
): VoucherLineInput {
  return { lineId, productId, categoryId, quantity, unitPriceVnd };
}

test('voucher code is canonicalized and rejects unsafe formats', () => {
  assert.equal(normalizeVoucherCode('  savings-2026 '), 'SAVINGS-2026');
  assert.equal(normalizeVoucherCode(null), null);
  assert.equal(normalizeVoucherCode(''), null);
  assert.equal(normalizeVoucherCode('MÃ MỚI'), null);
  assert.equal(normalizeVoucherCode('X'.repeat(41)), null);
});

test('scope matching treats MIXED as a union without counting a line twice', () => {
  const policy = { applicability: 'MIXED', categoryIds: ['cat-1'], productIds: ['pro-2'] } as const;
  const lines = [
    line('a', 100n, 1n, 'cat-1', 'pro-1'),
    line('b', 100n, 1n, 'cat-1', 'pro-2'),
    line('c', 100n, 1n, 'cat-9', 'pro-2'),
    line('d', 100n, 1n, 'cat-9', 'pro-9'),
  ];
  assert.deepEqual(
    lines.filter((item) => isVoucherLineEligible(policy, item)).map((item) => item.lineId),
    ['a', 'b', 'c'],
  );
  assert.equal(
    isVoucherLineEligible({ applicability: 'ALL', categoryIds: [], productIds: [] }, lines[3]),
    true,
  );
  assert.equal(
    isVoucherLineEligible({ applicability: 'CATEGORY', categoryIds: ['cat-9'], productIds: [] }, lines[0]),
    false,
  );
  assert.equal(
    isVoucherLineEligible({ applicability: 'PRODUCT', categoryIds: [], productIds: ['pro-1'] }, lines[0]),
    true,
  );
});

test('percentage discount caps the total and removes the excess from the last line', () => {
  const result = calculateVoucherDiscount(
    { discountType: 'PERCENTAGE', discountValue: '20', maxDiscountVnd: '25000' },
    [line('a', 100000n), line('b', 100000n)],
  );
  assert.equal(result.discountVnd, 25000n);
  assert.equal(result.allocations.get('a'), 20000n);
  assert.equal(result.allocations.get('b'), 5000n);
  assert.equal(
    [...result.allocations.values()].reduce((sum, value) => sum + value, 0n),
    result.discountVnd,
  );
});

test('fixed discount is capped to eligible goods and allocated exactly once', () => {
  const capped = calculateVoucherDiscount({ discountType: 'FIXED_AMOUNT', discountValue: '500000' }, [
    line('a', 300000n),
    line('b', 100000n),
  ]);
  assert.equal(capped.discountVnd, 400000n);
  assert.equal(capped.allocations.get('a'), 300000n);
  assert.equal(capped.allocations.get('b'), 100000n);

  const partial = calculateVoucherDiscount({ discountType: 'FIXED_AMOUNT', discountValue: '150000' }, [
    line('a', 300000n),
    line('b', 100000n),
  ]);
  assert.equal(partial.discountVnd, 150000n);
  assert.equal(
    [...partial.allocations.values()].reduce((sum, value) => sum + value, 0n),
    partial.discountVnd,
  );
});

test('minimum order and invalid discount values fail closed', () => {
  assert.throws(
    () =>
      calculateVoucherDiscount({ discountType: 'FIXED_AMOUNT', discountValue: '1000', minOrderVnd: '2000' }, [
        line('a', 1999n),
      ]),
    /tối thiểu/,
  );
  assert.equal(
    calculateVoucherDiscount({ discountType: 'FIXED_AMOUNT', discountValue: '1000', minOrderVnd: '1999' }, [
      line('a', 1999n),
    ]).discountVnd,
    1000n,
  );
  assert.throws(() =>
    calculateVoucherDiscount({ discountType: 'PERCENTAGE', discountValue: '101' }, [line('a', 1000n)]),
  );
  assert.throws(() =>
    calculateVoucherDiscount({ discountType: 'FIXED_AMOUNT', discountValue: '-1' }, [line('a', 1000n)]),
  );
  assert.throws(() =>
    calculateVoucherDiscount({ discountType: 'PERCENTAGE', discountValue: '1' }, [line('a', 1n)]),
  );
});
