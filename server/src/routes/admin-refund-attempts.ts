import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { orderConflict, orderNotFound, sendOrderError } from '../orders/order-errors.js';
import RefundCase from '../models/RefundCase.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import RefundAttempt from '../models/RefundAttempt.js';
import Payment from '../models/Payment.js';
import { ACTIVE_REFUND_STATUSES, listRefundAttempts } from '../payments/refund-capacity.js';

const router = Router();
router.use(requireAuth, requireRole('ADMIN'), (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
function params(kind: unknown, id: unknown): { kind: 'CASE' | 'RETURN'; id: string } {
  if ((kind !== 'CASE' && kind !== 'RETURN') || typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id))
    throw orderNotFound();
  return { kind, id };
}
router.get('/:kind/:id', async (req, res) => {
  try {
    const { kind, id } = params(req.params.kind, req.params.id);
    const entry = kind === 'CASE' ? await RefundCase.findById(id) : await ReturnRefundObligation.findById(id);
    if (!entry) throw orderNotFound();
    const payment = await Payment.findById(entry.paymentId);
    if (!payment) throw orderNotFound();
    const pending = await RefundAttempt.find({
      paymentId: payment._id,
      status: { $in: ACTIVE_REFUND_STATUSES },
    });
    res.json({
      attempts: await listRefundAttempts(kind, id),
      pendingAmountVnd: pending.reduce((sum, a) => sum + a.amountVnd, 0n).toString(),
      manualOnly: true,
      hasPendingAttempt: pending.length > 0,
      queryBlocker: pending.length ? 'REFUND_RESULT_UNKNOWN' : 'VNPAY_REFUND_MANUAL_ONLY',
    });
  } catch (error) {
    sendOrderError(res, error);
  }
});
router.post('/:kind/:id', requireCsrf, async (req, res) => {
  try {
    params(req.params.kind, req.params.id);
    throw orderConflict(
      'VNPAY_REFUND_MANUAL_ONLY',
      'Không gửi yêu cầu hoàn tự động. ADMIN thực hiện chuyển hoàn bên ngoài rồi ghi nhận mã giao dịch và bằng chứng thành công.',
    );
  } catch (error) {
    sendOrderError(res, error);
  }
});
export default router;
