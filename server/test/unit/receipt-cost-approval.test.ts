import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Types } from 'mongoose';
import InventoryReceipt from '../../src/models/InventoryReceipt.js';
import {
  approvePurchaseLine,
  reconcileStaffPurchaseDraft,
  validatePricedPurchaseLines,
  type PurchaseDraftLine,
} from '../../src/inventory/receipt-cost-approval.js';

const priced: PurchaseDraftLine = {
  lineId: 'test-line-a',
  variantId: 'sku-a',
  quantity: 2n,
  note: 'Hàng nhập',
  unitCostVnd: 100_000n,
  zeroCostReason: null,
  zeroCostSource: null,
  priceApproval: 'APPROVED',
  approvedQuantity: 2n,
};

test('TC-03b: STAFF note edits preserve approval, quantity edits make it stale without exposing price via input', () => {
  const [noted] = reconcileStaffPurchaseDraft(
    [priced],
    [
      {
        lineId: priced.lineId,
        variantId: 'sku-a',
        quantity: 2n,
        note: 'Đã kiểm tra',
      },
    ],
  );
  assert.equal(noted?.priceApproval, 'APPROVED');
  assert.equal(noted?.unitCostVnd, 100_000n);
  assert.equal(noted?.note, 'Đã kiểm tra');
  const [changed] = reconcileStaffPurchaseDraft(
    [priced],
    [
      {
        lineId: priced.lineId,
        variantId: 'sku-a',
        quantity: 3n,
        note: 'Đổi số lượng',
      },
    ],
  );
  assert.equal(changed?.priceApproval, 'STALE');
  assert.equal(changed?.unitCostVnd, 100_000n);
  assert.equal(changed?.approvedQuantity, 2n);
  assert.throws(() => validatePricedPurchaseLines([changed!]));
  assert.throws(() =>
    reconcileStaffPurchaseDraft(
      [priced],
      [
        {
          lineId: priced.lineId,
          variantId: 'sku-a',
          quantity: 2n,
          note: '',
          unitCostVnd: '0',
        },
      ],
    ),
  );
  assert.throws(
    () =>
      reconcileStaffPurchaseDraft(
        [priced],
        [
          {
            variantId: 'sku-a',
            quantity: 2n,
            note: 'Client cũ bỏ lineId',
          },
        ],
      ),
    'Omitting lineId must not silently erase an ADMIN-approved price',
  );
});

test('TC-03b: STAFF SKU change clears all price/evidence, and reusing a line ID fails closed', () => {
  const [changed] = reconcileStaffPurchaseDraft(
    [priced],
    [
      {
        lineId: priced.lineId,
        variantId: 'sku-b',
        quantity: 2n,
        note: '',
      },
    ],
  );
  assert.equal(changed?.priceApproval, 'MISSING');
  assert.equal(changed?.unitCostVnd, null);
  assert.equal(changed?.zeroCostReason, null);
  assert.equal(changed?.zeroCostSource, null);
  assert.throws(() => validatePricedPurchaseLines([changed!]));
  assert.throws(() =>
    reconcileStaffPurchaseDraft(
      [priced],
      [
        {
          lineId: 'unknown-line',
          variantId: 'sku-b',
          quantity: 2n,
          note: '',
        },
      ],
    ),
  );
});

test('TC-04/20: ADMIN approval uses current exact quantity; valid zero requires reason and source', () => {
  const stale = { ...priced, quantity: 3n, priceApproval: 'STALE' as const };
  const approved = approvePurchaseLine(stale, { unitCostVnd: '120000', expectedQuantity: 3n });
  assert.equal(approved.priceApproval, 'APPROVED');
  assert.equal(approved.approvedQuantity, 3n);
  assert.equal(validatePricedPurchaseLines([approved]), 360_000n);
  assert.throws(() => approvePurchaseLine(stale, { unitCostVnd: '120000', expectedQuantity: 2n }));
  assert.throws(() => approvePurchaseLine(stale, { unitCostVnd: '0', expectedQuantity: 3n }));
  const gift = approvePurchaseLine(stale, {
    unitCostVnd: '0',
    expectedQuantity: 3n,
    zeroCostReason: 'Hàng tặng',
    zeroCostSource: 'Biên bản nội bộ #23',
  });
  assert.equal(gift.unitCostVnd, 0n);
  assert.equal(validatePricedPurchaseLines([gift]), 0n);
});

test('TC-04: an unpriced line or total int64 overflow aborts the whole voucher', () => {
  assert.throws(() =>
    validatePricedPurchaseLines([
      priced,
      {
        ...priced,
        lineId: 'test-line-b',
        unitCostVnd: null,
        priceApproval: 'MISSING',
        approvedQuantity: null,
      },
    ]),
  );
  assert.throws(() =>
    approvePurchaseLine(
      { ...priced, quantity: 2n },
      {
        unitCostVnd: '9223372036854775807',
        expectedQuantity: 2n,
      },
    ),
  );
});

test('TC-03b/20: draft purchase price survives serialization; legacy and return receipts remain unpriced', async () => {
  const line = { variantId: new Types.ObjectId(), skuSnapshot: 'TEST-SKU-1', quantity: 2n };
  const voucher = new InventoryReceipt({
    receiptCode: 'TEST-PRICED-DRAFT-1',
    kind: 'RECEIPT',
    createdBy: new Types.ObjectId(),
    lines: [
      {
        ...line,
        unitCostVnd: 0n,
        zeroCostReason: 'Hàng tặng',
        zeroCostSource: 'Biên bản #1',
        costOrigin: 'PURCHASE',
        priceApproval: 'APPROVED',
        approvedQuantity: 2n,
      },
    ],
  });
  await voucher.validate();
  const rebuilt = InventoryReceipt.hydrate(voucher.toObject());
  assert.equal(rebuilt.lines[0]?.unitCostVnd, 0n);
  assert.equal(rebuilt.lines[0]?.approvedQuantity, 2n);
  assert.equal(rebuilt.lines[0]?.priceApproval, 'APPROVED');
  await new InventoryReceipt({
    receiptCode: 'TEST-LEGACY-DRAFT-1',
    kind: 'RECEIPT',
    createdBy: new Types.ObjectId(),
    lines: [line],
  }).validate();
  await new InventoryReceipt({
    receiptCode: 'TEST-RETURN-DRAFT-1',
    kind: 'RECEIPT',
    createdBy: new Types.ObjectId(),
    returnRequestId: new Types.ObjectId(),
    lines: [line],
  }).validate();
});

test('TC-04/20: schema rejects forged approval, missing zero-cost evidence and cost on a return', async () => {
  const line = {
    variantId: new Types.ObjectId(),
    skuSnapshot: 'TEST-SKU-2',
    quantity: 2n,
    costOrigin: 'PURCHASE',
    priceApproval: 'APPROVED',
    approvedQuantity: 2n,
    unitCostVnd: 0n,
    zeroCostReason: 'Hàng tặng',
    zeroCostSource: 'Biên bản #2',
  };
  const voucher = (receiptLine: Record<string, unknown>, returnRequestId?: Types.ObjectId) =>
    new InventoryReceipt({
      receiptCode: 'TEST-INVALID-PRICE',
      kind: 'RECEIPT',
      createdBy: new Types.ObjectId(),
      returnRequestId,
      lines: [receiptLine],
    });
  await assert.rejects(voucher({ ...line, zeroCostSource: '' }).validate());
  await assert.rejects(voucher({ ...line, approvedQuantity: 1n }).validate());
  await assert.rejects(voucher({ ...line, unitCostVnd: 9_223_372_036_854_775_808n }).validate());
  await assert.rejects(voucher({ ...line }, new Types.ObjectId()).validate());
  await assert.rejects(voucher({ ...line, priceApproval: 'STALE', approvedQuantity: null }).validate());
});
