// Amounts are exact integer VND. A missing source cost is not a zero-cost purchase.
import { isCostSource, MAX_INT64, type CostSource } from '../models/cost-model-validation.js';

export type CostBalance =
  | { onHand: bigint; costState: 'KNOWN'; onHandCostVnd: bigint; costSource?: CostSource }
  | { onHand: bigint; costState: 'INCOMPLETE'; onHandCostVnd: null };

export function assertInt64Vnd(amount: bigint): bigint {
  if (typeof amount !== 'bigint' || amount < 0n || amount > MAX_INT64) {
    throw new RangeError('Giá trị VND phải là số nguyên không âm trong giới hạn int64.');
  }
  return amount;
}

export function parseCostVnd(value: unknown): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(value)) {
    throw new RangeError('Giá vốn phải là chuỗi số nguyên VND không âm.');
  }
  return assertInt64Vnd(BigInt(value));
}

function assertQuantity(quantity: bigint, allowZero = false): bigint {
  if (typeof quantity !== 'bigint' || quantity < (allowZero ? 0n : 1n) || quantity > MAX_INT64) {
    throw new RangeError('Số lượng vượt giới hạn int64 hoặc không hợp lệ.');
  }
  return quantity;
}

function assertCostBalance(balance: CostBalance): void {
  assertQuantity(balance.onHand, true);
  if (balance.costState === 'KNOWN') {
    assertInt64Vnd(balance.onHandCostVnd);
    if (balance.onHand === 0n && balance.onHandCostVnd !== 0n)
      throw new RangeError('Kho rỗng không có giá trị tồn.');
    if (balance.costSource !== undefined && !isCostSource(balance.costSource)) {
      throw new RangeError('Nguồn giá vốn không hợp lệ.');
    }
  } else if (balance.onHandCostVnd !== null || balance.onHand === 0n) {
    throw new RangeError('Giá trị tồn thiếu phải là null; kho rỗng phải là KNOWN(0,0).');
  }
}

export function allocateIssuedCost(
  totalCostVnd: bigint,
  totalQuantity: bigint,
  allocatedQuantity: bigint,
): bigint {
  assertInt64Vnd(totalCostVnd);
  assertQuantity(totalQuantity);
  assertQuantity(allocatedQuantity, true);
  if (allocatedQuantity > totalQuantity) throw new RangeError('Không thể phân bổ nhiều hơn lượng gốc.');
  if (allocatedQuantity === totalQuantity) return totalCostVnd;
  return (totalCostVnd * allocatedQuantity) / totalQuantity;
}

/** incomingCostVnd is the whole cost of the received line, not a per-unit price. */
export function applyPricedReceipt(
  balance: CostBalance,
  quantity: bigint,
  incomingCostVnd: bigint,
): CostBalance {
  assertCostBalance(balance);
  assertQuantity(quantity);
  assertInt64Vnd(incomingCostVnd);
  assertQuantity(balance.onHand + quantity);
  if (balance.costState === 'INCOMPLETE') {
    return { onHand: balance.onHand + quantity, costState: 'INCOMPLETE', onHandCostVnd: null };
  }
  return {
    onHand: balance.onHand + quantity,
    costState: 'KNOWN',
    onHandCostVnd: assertInt64Vnd(balance.onHandCostVnd + incomingCostVnd),
    ...(balance.costSource ? { costSource: balance.costSource } : {}),
  };
}

export function applyReturnedGoods(
  balance: CostBalance,
  sellableQuantity: bigint,
  originalCostVnd: bigint | null,
): CostBalance {
  assertCostBalance(balance);
  assertQuantity(sellableQuantity);
  assertQuantity(balance.onHand + sellableQuantity);
  if (originalCostVnd === null || balance.costState === 'INCOMPLETE') {
    return { onHand: balance.onHand + sellableQuantity, costState: 'INCOMPLETE', onHandCostVnd: null };
  }
  return {
    onHand: balance.onHand + sellableQuantity,
    costState: 'KNOWN',
    onHandCostVnd: assertInt64Vnd(balance.onHandCostVnd + assertInt64Vnd(originalCostVnd)),
    ...(balance.costSource ? { costSource: balance.costSource } : {}),
  };
}

export function issueFromCostBalance(
  balance: CostBalance,
  quantity: bigint,
): { next: CostBalance; issuedCostVnd: bigint | null } {
  assertCostBalance(balance);
  assertQuantity(quantity);
  if (quantity > balance.onHand) throw new RangeError('Không thể xuất nhiều hơn tồn thực tế.');
  const onHand = balance.onHand - quantity;
  if (balance.costState === 'INCOMPLETE') {
    const carriedCostSource = (balance as { costSource?: unknown }).costSource;
    return {
      next:
        onHand === 0n
          ? {
              onHand: 0n,
              costState: 'KNOWN',
              onHandCostVnd: 0n,
              ...(isCostSource(carriedCostSource) ? { costSource: carriedCostSource } : {}),
            }
          : { onHand, costState: 'INCOMPLETE', onHandCostVnd: null },
      issuedCostVnd: null,
    };
  }
  const issuedCostVnd = allocateIssuedCost(balance.onHandCostVnd, balance.onHand, quantity);
  return {
    next: {
      onHand,
      costState: 'KNOWN',
      onHandCostVnd: balance.onHandCostVnd - issuedCostVnd,
      ...(balance.costSource ? { costSource: balance.costSource } : {}),
    },
    issuedCostVnd,
  };
}
