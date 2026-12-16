import assert from 'node:assert/strict';
import test from 'node:test';
import { createVoucher, updateVoucher } from '../../src/vouchers/voucher-admin-service.js';

const actorId = '000000000000000000000001';
const voucherId = '000000000000000000000002';
const draft = {
  code: 'SAVE10',
  name: 'Giảm 10%',
  discountType: 'PERCENTAGE',
  discountValue: 10,
  startsAt: '2026-12-01T00:00:00Z',
  endsAt: '2027-01-01T00:00:00Z',
};

const invalidInput = { status: 400, code: 'CHECKOUT_INVALID_INPUT' };

const invalidDrafts: [string, Record<string, unknown>, RegExp][] = [
  ['invalid code', { code: 'SAVE 10' }, /Mã voucher/],
  ['blank name', { name: '   ' }, /Tên voucher/],
  ['unknown discount type', { discountType: 'OTHER' }, /Loại giảm giá/],
  ['unknown scope', { applicability: 'OTHER' }, /Phạm vi áp dụng/],
  ['unknown audience', { customerEligibility: 'OTHER' }, /Điều kiện khách hàng/],
  ['missing discount', { discountValue: '' }, /Giá trị giảm là bắt buộc/],
  ['zero discount', { discountValue: 0 }, /Giá trị giảm không hợp lệ/],
  ['percentage above 100', { discountValue: 101 }, /từ 1 đến 100/],
  ['fractional VND cap', { maxDiscountVnd: 1.5 }, /Giảm tối đa không hợp lệ/],
  ['negative minimum', { minOrderVnd: -1 }, /Đơn tối thiểu không hợp lệ/],
  [
    'fixed amount above signed 64-bit range',
    { discountType: 'FIXED_AMOUNT', discountValue: '9223372036854775808' },
    /Giá trị giảm vượt giới hạn/,
  ],
  ['missing start date', { startsAt: ' ' }, /Ngày bắt đầu là bắt buộc/],
  ['invalid end date', { endsAt: 'invalid' }, /Ngày kết thúc không hợp lệ/],
  ['empty validity window', { endsAt: draft.startsAt }, /phải sau ngày bắt đầu/],
  ['zero usage limit', { usageLimit: '0' }, /Giới hạn lượt dùng/],
  ['unsafe customer limit', { usageLimit: '5', perCustomerLimit: '9007199254740992' }, /Giới hạn mỗi khách/],
  ['missing category', { applicability: 'CATEGORY', categoryIds: [] }, /ít nhất một danh mục/],
  ['invalid product ID', { applicability: 'PRODUCT', productIds: ['bad'] }, /ít nhất một sản phẩm/],
  [
    'missing customer selection',
    { customerEligibility: 'SPECIFIC_CUSTOMERS', customerIds: [] },
    /ít nhất một khách hàng/,
  ],
];

for (const [reason, fields, message] of invalidDrafts) {
  test(`createVoucher rejects ${reason}`, async () => {
    await assert.rejects(createVoucher({ ...draft, ...fields }, actorId), { ...invalidInput, message });
  });
}

test('voucher writes reject malformed bodies and invalid actor IDs', async () => {
  for (const write of [
    createVoucher,
    (body: unknown, actor: string) => updateVoucher(voucherId, body, actor),
  ]) {
    await assert.rejects(write([], actorId), { ...invalidInput, message: /Dữ liệu voucher/ });
    await assert.rejects(write(draft, 'bad'), { ...invalidInput, message: /Tài khoản/ });
  }
});

test('updateVoucher rejects malformed voucher IDs', async () => {
  await assert.rejects(updateVoucher('bad', draft, actorId), {
    ...invalidInput,
    message: /Voucher không hợp lệ/,
  });
});
