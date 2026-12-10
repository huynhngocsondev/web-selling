import { Types } from 'mongoose';
import { MAX_INT64 } from '../models/cost-model-validation.js';
import { assertInt64Vnd, parseCostVnd } from './cost-calculation.js';
import { inventoryConflict, inventoryInvalid } from './inventory-errors.js';

export interface PurchaseDraftLine {
  lineId: string;
  variantId: string;
  quantity: bigint;
  note: string;
  unitCostVnd: bigint | null;
  zeroCostReason: string | null;
  zeroCostSource: string | null;
  priceApproval: 'MISSING' | 'STALE' | 'APPROVED';
  approvedQuantity: bigint | null;
}

function assertPositiveQuantity(quantity: unknown): asserts quantity is bigint {
  if (typeof quantity !== 'bigint' || quantity < 1n || quantity > MAX_INT64) {
    throw inventoryInvalid('Số lượng mua phải là số nguyên dương int64.');
  }
}

function readEvidence(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 300) {
    throw inventoryInvalid(`${field} cần căn cứ rõ ràng, tối đa 300 ký tự.`);
  }
  return value.trim();
}

/** Only quantity, SKU and note may enter from STAFF. Never trust a posted unit cost in this input. */
export function reconcileStaffPurchaseDraft(
  existing: ReadonlyArray<PurchaseDraftLine>,
  raw: unknown,
  newLineId: () => string = () => new Types.ObjectId().toString(),
): PurchaseDraftLine[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 500) {
    throw inventoryInvalid('Phiếu mua cần từ 1 đến 500 dòng.');
  }
  const byId = new Map(existing.map((line) => [line.lineId, line]));
  if (byId.size !== existing.length) throw inventoryConflict('Phiếu nháp có dòng bị trùng.');
  const ids = new Set<string>();
  const variants = new Set<string>();
  return raw.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw inventoryInvalid('Dòng nháp không hợp lệ.');
    const incoming = value as Record<string, unknown>;
    if (
      Object.keys(incoming).some((field) => !['lineId', 'variantId', 'quantity', 'note'].includes(field)) ||
      (incoming.lineId !== undefined &&
        (typeof incoming.lineId !== 'string' || !byId.has(incoming.lineId))) ||
      typeof incoming.variantId !== 'string' ||
      !incoming.variantId ||
      typeof incoming.note !== 'string' ||
      incoming.note.length > 1000
    ) {
      throw inventoryInvalid('STAFF chỉ được sửa SKU, số lượng và ghi chú của dòng nháp.');
    }
    assertPositiveQuantity(incoming.quantity);
    if (
      incoming.lineId === undefined &&
      existing.some((line) => line.variantId === incoming.variantId && line.unitCostVnd !== null)
    ) {
      throw inventoryConflict('Dòng đã được định giá phải giữ mã dòng khi sửa. Hãy tải lại phiếu.');
    }
    const lineId = incoming.lineId ?? newLineId();
    if (typeof lineId !== 'string' || !lineId || ids.has(lineId) || variants.has(incoming.variantId)) {
      throw inventoryInvalid('Mỗi dòng và SKU trong phiếu mua phải duy nhất.');
    }
    ids.add(lineId);
    variants.add(incoming.variantId);
    const prior = byId.get(lineId);
    if (!prior || prior.variantId !== incoming.variantId) {
      return {
        lineId,
        variantId: incoming.variantId,
        quantity: incoming.quantity,
        note: incoming.note.trim(),
        unitCostVnd: null,
        zeroCostReason: null,
        zeroCostSource: null,
        priceApproval: 'MISSING',
        approvedQuantity: null,
      };
    }
    return {
      ...prior,
      quantity: incoming.quantity,
      note: incoming.note.trim(),
      priceApproval:
        prior.unitCostVnd === null
          ? 'MISSING'
          : prior.approvedQuantity === incoming.quantity && prior.priceApproval === 'APPROVED'
            ? 'APPROVED'
            : 'STALE',
    };
  });
}

/** ADMIN explicitly approves a price against the current quantity, not the former draft quantity. */
export function approvePurchaseLine(
  line: PurchaseDraftLine,
  raw: { unitCostVnd: unknown; expectedQuantity: bigint; zeroCostReason?: unknown; zeroCostSource?: unknown },
): PurchaseDraftLine {
  assertPositiveQuantity(line.quantity);
  if (raw.expectedQuantity !== line.quantity)
    throw inventoryConflict('Số lượng dòng phiếu đã thay đổi. Hãy tải lại trước khi duyệt giá.');
  let unitCostVnd: bigint;
  try {
    unitCostVnd = parseCostVnd(raw.unitCostVnd);
  } catch {
    throw inventoryInvalid('Giá nhập phải là VND int64 không âm.');
  }
  assertInt64Vnd(unitCostVnd * line.quantity);
  const zeroCostReason = unitCostVnd === 0n ? readEvidence(raw.zeroCostReason, 'Lý do giá 0') : null;
  const zeroCostSource = unitCostVnd === 0n ? readEvidence(raw.zeroCostSource, 'Nguồn giá 0') : null;
  return {
    ...line,
    unitCostVnd,
    zeroCostReason,
    zeroCostSource,
    priceApproval: 'APPROVED',
    approvedQuantity: line.quantity,
  };
}

/** Validate every purchase line before any stock or cost write in the shared transaction. */
export function validatePricedPurchaseLines(lines: ReadonlyArray<PurchaseDraftLine>): bigint {
  if (
    lines.length < 1 ||
    lines.length > 500 ||
    new Set(lines.map((line) => line.lineId)).size !== lines.length ||
    new Set(lines.map((line) => line.variantId)).size !== lines.length
  ) {
    throw inventoryInvalid('Phiếu mua phải có từ 1 đến 500 dòng SKU duy nhất.');
  }
  let total = 0n;
  for (const line of lines) {
    assertPositiveQuantity(line.quantity);
    if (
      line.unitCostVnd === null ||
      line.priceApproval !== 'APPROVED' ||
      line.approvedQuantity !== line.quantity
    ) {
      throw inventoryConflict('Phiếu mua còn dòng chưa được ADMIN xác nhận giá cho số lượng hiện tại.');
    }
    assertInt64Vnd(line.unitCostVnd);
    if (line.unitCostVnd === 0n) {
      readEvidence(line.zeroCostReason, 'Lý do giá 0');
      readEvidence(line.zeroCostSource, 'Nguồn giá 0');
    }
    total = assertInt64Vnd(total + line.quantity * line.unitCostVnd);
  }
  return total;
}
