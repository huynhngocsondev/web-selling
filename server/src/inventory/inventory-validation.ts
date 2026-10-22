import { inventoryConflict, inventoryInvalid } from './inventory-errors.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;

export function parseInventoryQuantity(value: unknown, options: { allowZero: boolean }): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) {
    throw inventoryInvalid('Số lượng phải là số nguyên không âm dạng văn bản.');
  }

  let quantity: bigint;
  try {
    quantity = BigInt(value);
  } catch {
    throw inventoryInvalid('Số lượng không hợp lệ.');
  }

  if (quantity > MAX_INT64) throw inventoryInvalid('Số lượng vượt giới hạn cho phép.');
  if (!options.allowZero && quantity === 0n) throw inventoryInvalid('Số lượng phải lớn hơn 0.');
  return quantity;
}

export function assertBalanceInvariant(onHand: unknown, reserved: unknown): bigint {
  if (typeof onHand !== 'bigint' || typeof reserved !== 'bigint') {
    throw inventoryInvalid('Số dư kho phải được biểu diễn bằng số nguyên chính xác.');
  }
  if (onHand < 0n || reserved < 0n) throw inventoryInvalid('Số dư kho không được âm.');
  if (reserved > onHand) throw inventoryConflict('Lượng giữ không thể lớn hơn tồn thực tế.');
  return onHand - reserved;
}

export function assertOrdinaryMovementInitialized(openingStatus: unknown): void {
  if (openingStatus !== 'OPENING_RECORDED') {
    throw inventoryConflict('Cần ghi nhận tồn đầu kỳ trước khi lập phiếu nhập hoặc xuất.');
  }
}

export function assertPositiveQuantity(quantity: bigint): void {
  if (quantity <= 0n) throw inventoryInvalid('Số lượng phải lớn hơn 0.');
}
