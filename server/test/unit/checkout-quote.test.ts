import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateShippingQuote,
  CheckoutQuoteError,
  isSameShippingBreakdown,
} from '../../src/checkout/quote-calculation.js';

const maximumInt64 = 9_223_372_036_854_775_807n;

test('shipping fee adds locality base once and every line quantity surcharge', () => {
  const quote = calculateShippingQuote({
    baseFeeVnd: 100_000n,
    isServed: true,
    lines: [
      {
        lineId: 'line-a',
        quantity: 2n,
        group: { id: 'group-a', code: 'A', name: 'Group A', perUnitSurchargeVnd: 5_000n, isActive: true },
      },
      {
        lineId: 'line-b',
        quantity: 1n,
        group: { id: 'group-a', code: 'A', name: 'Group A', perUnitSurchargeVnd: 5_000n, isActive: true },
      },
      {
        lineId: 'line-c',
        quantity: 3n,
        group: { id: 'group-b', code: 'B', name: 'Group B', perUnitSurchargeVnd: 2_000n, isActive: true },
      },
    ],
  });
  assert.equal(quote.baseFeeVnd, 100_000n);
  assert.equal(quote.groupSurchargeVnd, 21_000n);
  assert.deepEqual(
    quote.lines.map((line) => line.surchargeTotalVnd),
    [10_000n, 5_000n, 6_000n],
  );
  assert.equal(quote.shippingFeeVnd, 121_000n);
});

test('explicit zero is a valid configured fee while missing fee is unavailable', () => {
  const quote = calculateShippingQuote({
    baseFeeVnd: 0n,
    isServed: true,
    lines: [
      {
        lineId: 'zero-line',
        quantity: 2n,
        group: { id: 'zero', code: 'ZERO', name: 'Zero', perUnitSurchargeVnd: 0n, isActive: true },
      },
    ],
  });
  assert.equal(quote.shippingFeeVnd, 0n);
  assert.throws(
    () =>
      calculateShippingQuote({
        baseFeeVnd: undefined,
        isServed: true,
        lines: [],
      }),
    CheckoutQuoteError,
  );
  assert.throws(
    () =>
      calculateShippingQuote({
        baseFeeVnd: 0n,
        isServed: false,
        lines: [],
      }),
    CheckoutQuoteError,
  );
});

test('missing and inactive groups make the whole quote unavailable', () => {
  for (const group of [
    undefined,
    { id: 'inactive', code: 'OFF', name: 'Inactive', perUnitSurchargeVnd: 0n, isActive: false },
  ]) {
    assert.throws(
      () =>
        calculateShippingQuote({
          baseFeeVnd: 0n,
          isServed: true,
          lines: [{ lineId: 'invalid-line', quantity: 1n, group }],
        }),
      CheckoutQuoteError,
    );
  }
});

test('quote calculation rejects invalid quantities, negative amounts and int64 overflow', () => {
  assert.throws(
    () => calculateShippingQuote({ baseFeeVnd: -1n, isServed: true, lines: [] }),
    CheckoutQuoteError,
  );
  assert.throws(
    () =>
      calculateShippingQuote({
        baseFeeVnd: 0n,
        isServed: true,
        lines: [
          {
            lineId: 'zero-qty',
            quantity: 0n,
            group: { id: 'g', code: 'G', name: 'G', perUnitSurchargeVnd: 0n, isActive: true },
          },
        ],
      }),
    CheckoutQuoteError,
  );
  assert.throws(
    () =>
      calculateShippingQuote({
        baseFeeVnd: maximumInt64,
        isServed: true,
        lines: [
          {
            lineId: 'overflow',
            quantity: 1n,
            group: { id: 'g', code: 'G', name: 'G', perUnitSurchargeVnd: 1n, isActive: true },
          },
        ],
      }),
    CheckoutQuoteError,
  );
});

test('same payable total with a changed line breakdown is not the same quote', () => {
  const original = calculateShippingQuote({
    baseFeeVnd: 100n,
    isServed: true,
    lines: [
      {
        lineId: 'line',
        quantity: 1n,
        group: { id: 'g1', code: 'G1', name: 'Group 1', perUnitSurchargeVnd: 50n, isActive: true },
      },
    ],
  });
  const changed = calculateShippingQuote({
    baseFeeVnd: 120n,
    isServed: true,
    lines: [
      {
        lineId: 'line',
        quantity: 1n,
        group: { id: 'g2', code: 'G2', name: 'Group 2', perUnitSurchargeVnd: 30n, isActive: true },
      },
    ],
  });
  assert.equal(original.shippingFeeVnd, changed.shippingFeeVnd);
  assert.equal(isSameShippingBreakdown(original, changed), false);
});
