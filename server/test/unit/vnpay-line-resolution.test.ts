import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveVnpayDeliveryLines } from '../../src/orders/vnpay-line-resolution.js';

const ITEM_A = 'a'.repeat(24);
const ITEM_B = 'b'.repeat(24);

function line(orderItemId = ITEM_A, orderedQty = 3n, deliveredQty = 2n, failedQty = 1n, storeFault = false) {
  return {
    orderItemId,
    orderedQty,
    deliveredQty,
    failedQty,
    storeFault,
    unitPaidVnd: 100_000n,
    evidenceReference: 'TEST_ONLY-MINUTE',
  };
}

test('partial delivery counts sale and COGS only on delivered quantity', () => {
  const result = resolveVnpayDeliveryLines({
    shippingFeeVnd: 30_000n,
    lines: [line()],
  });
  assert.equal(result.mode, 'PARTIAL');
  assert.equal(result.deliveredQty, 2n);
  assert.equal(result.failedQty, 1n);
  assert.equal(result.deliveredSalesVnd, 200_000n);
  assert.equal(result.goodsRefundVnd, 100_000n);
  assert.equal(result.shippingRefundVnd, 0n);
  assert.equal(result.totalRefundVnd, 100_000n);
});

test('partial store fault refunds the entire shipping fee with an evidenced reason', () => {
  const result = resolveVnpayDeliveryLines({
    shippingFeeVnd: 30_000n,
    lines: [line(ITEM_A, 3n, 2n, 1n, true)],
    shippingAdjustmentReason: 'TEST_ONLY lỗi cửa hàng',
  });
  assert.equal(result.shippingRefundVnd, 30_000n);
  assert.equal(result.totalRefundVnd, 130_000n);
});

test('partial non-store fault must have an explicit reason to refund shipping', () => {
  assert.throws(
    () =>
      resolveVnpayDeliveryLines({
        shippingFeeVnd: 30_000n,
        lines: [line()],
        shippingRefundVnd: 15_000n,
      }),
    (error: unknown) => {
      assert.ok(error && typeof error === 'object' && 'code' in error);
      assert.equal((error as { code: string }).code, 'VNPAY_SHIPPING_REASON_REQUIRED');
      return true;
    },
  );
});

test('all lines failed cancels the order and refunds goods plus the entire shipping fee', () => {
  const result = resolveVnpayDeliveryLines({
    shippingFeeVnd: 30_000n,
    lines: [line(ITEM_A, 3n, 0n, 3n), line(ITEM_B, 1n, 0n, 1n)],
  });
  assert.equal(result.mode, 'ALL_FAILED');
  assert.equal(result.deliveredQty, 0n);
  assert.equal(result.deliveredSalesVnd, 0n);
  assert.equal(result.goodsRefundVnd, 400_000n);
  assert.equal(result.shippingRefundVnd, 30_000n);
  assert.equal(result.totalRefundVnd, 430_000n);
});

test('minute lines must reconcile exactly to ordered quantities and carry evidence', () => {
  const invalid = [
    () => resolveVnpayDeliveryLines({ shippingFeeVnd: 0n, lines: [line(ITEM_A, 3n, 2n, 2n)] }),
    () =>
      resolveVnpayDeliveryLines({
        shippingFeeVnd: 0n,
        lines: [line(ITEM_A, 3n, 2n, 1n), line(ITEM_A, 1n, 0n, 1n)],
      }),
    () => resolveVnpayDeliveryLines({ shippingFeeVnd: 0n, lines: [{ ...line(), evidenceReference: '' }] }),
    () => resolveVnpayDeliveryLines({ shippingFeeVnd: 0n, lines: [{ ...line(), unitPaidVnd: -1n }] }),
  ];
  for (const run of invalid) assert.throws(run);
});
