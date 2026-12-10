import assert from 'node:assert/strict';
import test from 'node:test';
import { isInventoryMovementItem } from '../src/inventory/movement-dto.ts';

const id = '0123456789abcdef01234567';
const movement = {
  id,
  sku: 'NX-3115492-01',
  kind: 'OPENING_BALANCE',
  deltaOnHand: '1',
  deltaReserved: '0',
  onHandAfter: '1',
  reservedAfter: '0',
  voucherId: id,
  voucherLineId: id,
  actor: { id, displayName: 'Quản trị' },
  createdAt: '2026-11-25T01:00:00.000Z',
  reason: null,
};

test('inventory history accepts voucher and order reservation movements without relaxing identity checks', () => {
  for (const kind of [
    'OPENING_BALANCE',
    'RECEIPT',
    'ISSUE',
    'ADJUSTMENT',
    'REVERSAL',
    'RESERVATION',
    'RESERVATION_RELEASE',
  ]) {
    assert.equal(isInventoryMovementItem({ ...movement, kind }), true, kind);
  }
  assert.equal(
    isInventoryMovementItem({
      ...movement,
      kind: 'RESERVATION',
      deltaOnHand: '0',
      deltaReserved: '1',
      reservedAfter: '1',
      actor: { id, displayName: 'Khách hàng' },
    }),
    true,
  );
  assert.equal(
    isInventoryMovementItem({
      ...movement,
      kind: 'RESERVATION_RELEASE',
      deltaOnHand: '0',
      deltaReserved: '-1',
      actor: { id: 'SYSTEM', displayName: 'Hệ thống' },
    }),
    true,
  );
  assert.equal(isInventoryMovementItem({ ...movement, kind: 'UNKNOWN' }), false);
  assert.equal(
    isInventoryMovementItem({ ...movement, actor: { id: 'not-an-id', displayName: 'Khác' } }),
    false,
  );
  assert.equal(isInventoryMovementItem({ ...movement, voucherLineId: 'bad' }), false);
  assert.equal(isInventoryMovementItem({ ...movement, onHandAfter: '-1' }), false);
});
