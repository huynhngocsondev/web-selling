import { isContactPhone } from '../shipping/contact-phone.js';
import { Types } from 'mongoose';
import { checkoutInvalid } from './checkout-errors.js';

export interface CheckoutQuoteRequest {
  expectedCartId: string;
  expectedCartVersion: number;
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
  wardCode?: string;
  voucherCode?: string;
}

const allowedKeys = new Set([
  'expectedCartId',
  'expectedCartVersion',
  'recipientName',
  'phone',
  'streetAddress',
  'localityId',
  'wardCode',
  'voucherCode',
]);

function readText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') throw checkoutInvalid(`${field} không hợp lệ.`);
  const text = value.trim();
  if (text.length < 1 || text.length > maxLength || /[^\u0020-\u007e\u0080-\uffff]/.test(text)) {
    throw checkoutInvalid(`${field} phải có từ 1 đến ${maxLength} ký tự.`);
  }
  return text;
}

export function parseCheckoutQuoteRequest(value: unknown): CheckoutQuoteRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw checkoutInvalid('Thông tin báo giá không hợp lệ.');
  }
  const input = value as Record<string, unknown>;
  const extra = Object.keys(input).filter((key) => !allowedKeys.has(key));
  if (extra.length > 0) {
    throw checkoutInvalid('Chỉ gửi giỏ hàng, người nhận, địa chỉ và tỉnh/thành cần báo giá.', {
      fields: extra,
    });
  }
  if (typeof input.expectedCartId !== 'string' || !Types.ObjectId.isValid(input.expectedCartId)) {
    throw checkoutInvalid('Giỏ hàng cần báo giá không hợp lệ.');
  }
  if (
    typeof input.expectedCartVersion !== 'number' ||
    !Number.isSafeInteger(input.expectedCartVersion) ||
    input.expectedCartVersion < 0
  ) {
    throw checkoutInvalid('Phiên bản giỏ hàng không hợp lệ.');
  }
  if (typeof input.localityId !== 'string' || !Types.ObjectId.isValid(input.localityId)) {
    throw checkoutInvalid('Hãy chọn tỉnh/thành từ danh sách được cung cấp.');
  }
  if (typeof input.wardCode !== 'string' || !/^\d{5}$/u.test(input.wardCode)) {
    throw checkoutInvalid('Hãy chọn phường/xã từ danh sách được cung cấp.');
  }
  let voucherCode: string | undefined;
  if (input.voucherCode !== undefined) {
    if (typeof input.voucherCode !== 'string') throw checkoutInvalid('Mã giảm giá không hợp lệ.');
    const trimmed = input.voucherCode.trim().toUpperCase();
    if (trimmed && (trimmed.length > 40 || !/^[A-Z0-9][A-Z0-9_-]*$/.test(trimmed))) {
      throw checkoutInvalid('Mã giảm giá không hợp lệ.');
    }
    voucherCode = trimmed || undefined;
  }
  const phone = readText(input.phone, 'Số liên hệ', 40);
  if (!isContactPhone(phone)) throw checkoutInvalid('Số liên hệ cần có từ 9 đến 15 chữ số.');
  return {
    expectedCartId: new Types.ObjectId(input.expectedCartId).toHexString(),
    expectedCartVersion: input.expectedCartVersion,
    recipientName: readText(input.recipientName, 'Tên người nhận', 100),
    phone,
    streetAddress: readText(input.streetAddress, 'Địa chỉ', 300),
    localityId: new Types.ObjectId(input.localityId).toHexString(),
    wardCode: input.wardCode,
    ...(voucherCode ? { voucherCode } : {}),
  };
}
