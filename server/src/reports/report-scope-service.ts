import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import Order from '../models/Order.js';
import ReportScopeClassification from '../models/ReportScopeClassification.js';
import User from '../models/User.js';
import { costStockTransitionStaged } from '../inventory/cost-stock-transition.js';
import { inventoryConflict, inventoryForbidden, inventoryInvalid, inventoryNotFound, inventoryUnavailable } from '../inventory/inventory-errors.js';
import { normalizeReportScope, type ReportScope } from './report-scope.js';

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

/** One supported transition: UNCLASSIFIED -> evidenced REAL. No retroactive price, payment, order or stock writes. */
export async function classifyReportScope(actorValue: string, raw: unknown, now = new Date()) {
  if (!costStockTransitionStaged()) throw inventoryUnavailable('Phân loại nguồn báo cáo chưa được mở.');
  if (!Types.ObjectId.isValid(actorValue) || !raw || typeof raw !== 'object' || Array.isArray(raw) ||
      !Number.isFinite(now.getTime())) throw inventoryInvalid('Thông tin phân loại không hợp lệ.');
  const input = raw as Record<string, unknown>;
  if (Object.keys(input).some((key) => !['orderId', 'scope', 'reason', 'evidenceReference', 'idempotencyKey', 'expectedVersion'].includes(key)) ||
      typeof input.orderId !== 'string' || !Types.ObjectId.isValid(input.orderId) ||
      input.scope !== 'REAL' ||
      typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 1000 ||
      typeof input.evidenceReference !== 'string' || !input.evidenceReference.trim() || input.evidenceReference.length > 1000 ||
      typeof input.idempotencyKey !== 'string' || !KEY.test(input.idempotencyKey) ||
      input.expectedVersion !== 0) throw inventoryInvalid('Xác nhận giao dịch thật cần nguồn, lý do và phiên bản 0.');
  const actorId = new Types.ObjectId(actorValue);
  const orderId = new Types.ObjectId(input.orderId);
  const operationKey = `report-scope:${orderId}:${input.idempotencyKey}`;
  const originEvidence = input.evidenceReference.trim();
  const reason = input.reason.trim();
  const scope: ReportScope = 'REAL';
  const fingerprint = createHash('sha256').update(JSON.stringify({
    orderId: String(orderId), scope, reason, originEvidence, actorId: String(actorId),
  })).digest('hex');
  const replay = async () => {
    const existing = await ReportScopeClassification.findOne({ operationKey }).exec();
    if (!existing) return null;
    if (existing.scope !== scope || existing.reason !== reason ||
        existing.requestFingerprint !== fingerprint ||
        String(existing.actorId) !== String(actorId)) throw inventoryConflict('Mã yêu cầu phân loại đã dùng cho nội dung khác.');
    return { id: String(existing._id), scope: existing.scope, idempotent: true };
  };
  if (!await User.exists({ _id: actorId, role: 'ADMIN', isActive: true })) throw inventoryForbidden();
  const existing = await replay();
  if (existing) return existing;
  const id = new Types.ObjectId();
  try {
    await mongoose.connection.transaction(async (session) => {
      if (!await User.exists({ _id: actorId, role: 'ADMIN', isActive: true }).session(session)) throw inventoryForbidden();
      const order = await Order.findById(orderId).session(session).exec();
      if (!order) throw inventoryNotFound('Không tìm thấy đơn.');
      if (order.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR') {
        throw inventoryConflict('Đơn mô phỏng giữ trạng thái chưa phân loại; không xác nhận là giao dịch thật.');
      }
      if (await ReportScopeClassification.exists({ orderId }).session(session)) {
        throw inventoryConflict('Đơn đã được phân loại; không được ghi đè quyết định.');
      }
      await ReportScopeClassification.create([{
        _id: id, orderId, scope, reason,
        originEvidence, requestFingerprint: fingerprint, actorId, effectiveAt: now, operationKey,
      }], { session });
    });
  } catch (error) {
    const recovered = await User.exists({ _id: actorId, role: 'ADMIN', isActive: true })
      ? await replay() : null;
    if (recovered) return recovered;
    throw error;
  }
  return { id: String(id), scope, idempotent: false };
}

export async function readOrderReportScope(orderValue: string) {
  if (!costStockTransitionStaged()) throw inventoryUnavailable('Phân loại nguồn báo cáo chưa được mở.');
  if (!Types.ObjectId.isValid(orderValue)) throw inventoryInvalid('Mã đơn không hợp lệ.');
  const order = await Order.findById(orderValue).select('_id demoOnly simulationProviderId').exec();
  if (!order) throw inventoryNotFound('Không tìm thấy đơn.');
  if (order.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR') {
    return {
      orderId: orderValue, scope: 'UNCLASSIFIED' as const, fixed: true,
      reason: 'Đơn mô phỏng giữ trạng thái chưa phân loại; không xác nhận là giao dịch thật.',
    };
  }
  const record = await ReportScopeClassification.findOne({ orderId: order._id }).exec();
  return {
    orderId: orderValue, scope: normalizeReportScope(record?.scope),
    fixed: !!record, reason: record?.reason ?? null,
    evidenceReference: record?.originEvidence ?? null,
  };
}
