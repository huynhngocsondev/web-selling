import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import RefundCase from '../../src/models/RefundCase.js';
import ReturnRefundObligation from '../../src/models/ReturnRefundObligation.js';
import Payment from '../../src/models/Payment.js';
import Order from '../../src/models/Order.js';
import RefundEvidence from '../../src/models/RefundEvidence.js';

export async function createRefundEvidenceFixture(input: {
  kind: 'CASE' | 'RETURN';
  targetId: string;
  adminId: string;
  count?: number;
}): Promise<string[]> {
  const target =
    input.kind === 'CASE'
      ? await RefundCase.findById(input.targetId).lean().exec()
      : await ReturnRefundObligation.findById(input.targetId).lean().exec();
  if (!target) throw new Error('TEST_ONLY refund target missing.');
  const payment = await Payment.findById(target.paymentId).lean().exec();
  const order = payment ? await Order.findById(payment.orderId).lean().exec() : null;
  if (!payment || !order) throw new Error('TEST_ONLY payment/order missing.');
  const rows = await RefundEvidence.create(
    Array.from({ length: input.count ?? 1 }, () => ({
      customerId: order.customerId,
      orderId: order._id,
      targetKind: input.kind,
      targetId: target._id,
      uploadedBy: new mongoose.Types.ObjectId(input.adminId),
      storageKey: randomBytes(32).toString('hex'),
      storageState: 'READY' as const,
      contentType: 'image/png' as const,
      sizeBytes: 128,
    })),
  );
  return rows.map((row) => String(row._id));
}
