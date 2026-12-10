import assert from 'node:assert/strict';
import test from 'node:test';
import type { AdminVoucherDto } from '../src/api';
import {
  buildVoucherPayload,
  emptyVoucherDraft,
  normalizeVoucherCodeInput,
  voucherDraftFromDto,
} from '../src/admin/voucher-form';
import { normalizeCheckoutVoucherCode } from '../src/checkout/voucher-code';

test('checkout và admin cùng chuẩn hóa mã voucher', () => {
  assert.equal(normalizeCheckoutVoucherCode('  nhaxinh10 '), 'NHAXINH10');
  assert.equal(normalizeVoucherCodeInput('  nhaxinh10 '), 'NHAXINH10');
});

test('payload voucher gửi mã chuẩn và optional rỗng thành null', () => {
  const payload = buildVoucherPayload({
    ...emptyVoucherDraft,
    code: '  summer26 ',
    name: '  Summer  ',
    discountType: 'FIXED_AMOUNT',
    discountValue: ' 50000 ',
    startsAt: '2026-11-29T10:00',
    endsAt: '2026-12-01T10:00',
  });

  assert.equal(payload.code, 'SUMMER26');
  assert.equal(payload.name, 'Summer');
  assert.equal(payload.discountValue, '50000');
  assert.equal(payload.maxDiscountVnd, null);
  assert.equal(payload.minOrderVnd, null);
  assert.equal(payload.usageLimit, null);
  assert.equal(payload.perCustomerLimit, null);
  assert.equal(typeof payload.startsAt, 'string');
  assert.equal(typeof payload.endsAt, 'string');
});

test('draft sửa voucher lấy từ snapshot DTO, không tính lại dữ liệu đơn', () => {
  const voucher: AdminVoucherDto = {
    id: 'v1',
    code: 'OLEO2026',
    name: 'Ưu đãi nội thất',
    discountType: 'PERCENTAGE',
    discountValue: '10',
    maxDiscountVnd: '500000',
    applicability: 'ALL',
    categoryIds: [],
    productIds: [],
    customerEligibility: 'NEW_CUSTOMER',
    customerIds: [],
    minOrderVnd: null,
    usageLimit: 20,
    perCustomerLimit: 1,
    usedCount: 3,
    status: 'ACTIVE',
    startsAt: '2026-11-01T00:00:00.000Z',
    endsAt: '2026-12-01T00:00:00.000Z',
    version: 4,
  };
  const draft = voucherDraftFromDto(voucher);

  assert.equal(draft.code, 'OLEO2026');
  assert.equal(draft.maxDiscountVnd, '500000');
  assert.equal(draft.usageLimit, '20');
  assert.equal(draft.status, 'ACTIVE');
  assert.match(draft.startsAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  const payload = buildVoucherPayload(draft);
  assert.equal(payload.code, 'OLEO2026');
  assert.equal(payload.maxDiscountVnd, '500000');
  assert.equal(payload.usageLimit, '20');
});
