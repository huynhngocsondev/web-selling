export type InventoryMovementKind =
  'OPENING_BALANCE' | 'RECEIPT' | 'ISSUE' | 'ADJUSTMENT' | 'REVERSAL' | 'RESERVATION' | 'RESERVATION_RELEASE';

export interface InventoryMovementItem {
  id: string;
  sku: string;
  kind: InventoryMovementKind;
  deltaOnHand: string;
  deltaReserved: string;
  onHandAfter: string;
  reservedAfter: string;
  voucherId: string;
  voucherLineId: string;
  actor: { id: string; displayName: string };
  createdAt: string;
  reason: string | null;
}

const movementKinds: ReadonlySet<string> = new Set([
  'OPENING_BALANCE',
  'RECEIPT',
  'ISSUE',
  'ADJUSTMENT',
  'REVERSAL',
  'RESERVATION',
  'RESERVATION_RELEASE',
]);
const isObjectId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value);
function isNonnegativeInt64(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) return false;
  try {
    return BigInt(value) <= 9_223_372_036_854_775_807n;
  } catch {
    return false;
  }
}

export function isInventoryMovementItem(value: unknown): value is InventoryMovementItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  const actor = item.actor as Record<string, unknown> | null;
  return (
    isObjectId(item.id) &&
    typeof item.sku === 'string' &&
    movementKinds.has(String(item.kind)) &&
    typeof item.deltaOnHand === 'string' &&
    /^-?(0|[1-9]\d*)$/.test(item.deltaOnHand) &&
    typeof item.deltaReserved === 'string' &&
    /^-?(0|[1-9]\d*)$/.test(item.deltaReserved) &&
    isNonnegativeInt64(item.onHandAfter) &&
    isNonnegativeInt64(item.reservedAfter) &&
    isObjectId(item.voucherId) &&
    isObjectId(item.voucherLineId) &&
    Boolean(
      actor && (isObjectId(actor.id) || actor.id === 'SYSTEM') && typeof actor.displayName === 'string',
    ) &&
    typeof item.createdAt === 'string' &&
    Number.isFinite(Date.parse(item.createdAt)) &&
    (item.reason === null || typeof item.reason === 'string')
  );
}
