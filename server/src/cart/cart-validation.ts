import { Types } from 'mongoose';
import { cartConflict, cartInvalid } from './cart-errors.js';

export const MAX_CART_LINES = 100;
export const MAX_CART_QUANTITY = 9_223_372_036_854_775_807n;

export type CartOwner = 'GUEST' | 'CUSTOMER';

export interface NormalizedCartLine {
  variantId: string;
  quantity: bigint;
}

export function parseCartQuantity(value: unknown): bigint {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw cartInvalid('Số lượng phải là chuỗi số nguyên dương.');
  }
  let quantity: bigint;
  try {
    quantity = BigInt(value);
  } catch {
    throw cartInvalid('Số lượng không hợp lệ.');
  }
  if (quantity > MAX_CART_QUANTITY) throw cartInvalid('Số lượng vượt giới hạn được hỗ trợ.');
  return quantity;
}

export function parseCartVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw cartInvalid('Phiên bản giỏ hàng không hợp lệ. Tải lại giỏ rồi thử lại.');
  }
  return value;
}

export function parseCartOwner(value: unknown): CartOwner {
  if (value !== 'GUEST' && value !== 'CUSTOMER') throw cartInvalid('Ngữ cảnh giỏ hàng không hợp lệ.');
  return value;
}

export function parseCartId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) {
    throw cartInvalid('Mã giỏ hàng không hợp lệ. Tải lại giỏ rồi thử lại.');
  }
  return value.toLowerCase();
}

export function parseCartVariantId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value) || !Types.ObjectId.isValid(value)) {
    throw cartInvalid('Biến thể sản phẩm không hợp lệ.');
  }
  return value.toLowerCase();
}

export function normalizeCartLines(value: unknown): NormalizedCartLine[] {
  if (!Array.isArray(value)) throw cartInvalid('Danh sách mặt hàng trong giỏ không hợp lệ.');

  const quantities = new Map<string, bigint>();
  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw cartInvalid('Dòng hàng trong giỏ không hợp lệ.');
    }
    const line = item as Record<string, unknown>;
    const variantId = parseCartVariantId(line.variantId);
    const quantity = parseCartQuantity(line.quantity);
    const accumulated = (quantities.get(variantId) ?? 0n) + quantity;
    if (accumulated > MAX_CART_QUANTITY) {
      throw cartConflict('CART_QUANTITY_OVERFLOW', 'Tổng số lượng mặt hàng vượt giới hạn được hỗ trợ.');
    }
    quantities.set(variantId, accumulated);
    if (quantities.size > MAX_CART_LINES) {
      throw cartInvalid('Giỏ hàng không thể có quá 100 biến thể khác nhau.');
    }
  }

  return [...quantities].map(([variantId, quantity]) => ({ variantId, quantity }));
}
