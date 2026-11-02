import type { ClientSession, Types } from 'mongoose';
import ShippingConfigFence from '../models/ShippingConfigFence.js';
import { orderConflict, orderInvalid } from '../orders/order-errors.js';

export type ShippingFenceRevisions = Readonly<Record<string, number>>;

function validateScope(scopeKey: string): void {
  if (typeof scopeKey !== 'string' || scopeKey.trim().length === 0) {
    throw orderInvalid('Phạm vi cấu hình giao hàng không hợp lệ.');
  }
}

export async function advanceShippingConfigFence(
  scopeKey: string,
  session: ClientSession,
): Promise<number> {
  validateScope(scopeKey);
  const now = new Date();
  const updated = await ShippingConfigFence.findOneAndUpdate(
    { _id: scopeKey },
    {
      $inc: { revision: 1 },
      $set: { updatedAt: now },
      $setOnInsert: { lastCheckoutOrderId: null },
    },
    { returnDocument: 'after', upsert: true, session, setDefaultsOnInsert: true },
  ).exec();
  if (!updated || !Number.isSafeInteger(updated.revision)) {
    throw orderConflict('SHIPPING_CONFIGURATION_CHANGED', 'Không thể cập nhật phiên bản cấu hình giao hàng.');
  }
  return updated.revision;
}

export async function acquireCheckoutShippingFences(
  expectedRevisions: ShippingFenceRevisions,
  orderId: Types.ObjectId,
  session: ClientSession,
): Promise<void> {
  const scopes = Object.keys(expectedRevisions).sort();
  if (scopes.length === 0) throw orderInvalid('Báo giá không có phiên bản cấu hình cần xác nhận.');

  for (const scopeKey of scopes) {
    validateScope(scopeKey);
    const expectedRevision = expectedRevisions[scopeKey];
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw orderInvalid('Phiên bản cấu hình giao hàng không hợp lệ.');
    }

    const result = await ShippingConfigFence.updateOne(
      { _id: scopeKey, revision: expectedRevision },
      { $set: { lastCheckoutOrderId: orderId, updatedAt: new Date() } },
      { session },
    ).exec();
    if (result.matchedCount !== 1) {
      throw orderConflict('QUOTE_STALE', 'Cấu hình giao hàng đã thay đổi; cần tạo và xác nhận lại báo giá.');
    }
  }
}
