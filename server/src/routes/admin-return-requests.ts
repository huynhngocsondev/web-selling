import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendOrderError, orderInvalid } from '../orders/order-errors.js';
import { getAdminReturnRequest, listAdminReturnRequests } from '../orders/return-request-query.js';
import { inspectDeliveredReturnRequest, reviewDeliveredReturnRequest } from '../orders/return-request-service.js';
import { postSellableReturnReceipt } from '../inventory/return-receipt-service.js';
import { recordReturnRefundTransfer } from '../payments/return-refund-service.js';
import { reviewPaidCancellation } from '../orders/paid-cancellation-service.js';

const router = Router();
router.use((_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); }, requireAuth, requireRole('ADMIN'));
router.get('/', async (request, response) => { try { response.json(await listAdminReturnRequests(request.query as Record<string, unknown>)); } catch (error) { sendOrderError(response, error); } });
router.get('/:id', async (request, response) => { try { response.json({ request: await getAdminReturnRequest(String(request.params.id)) }); } catch (error) { sendOrderError(response, error); } });
router.post('/:id/review', requireCsrf, async (request, response) => { try { if (typeof request.body?.idempotencyKey !== 'string') throw orderInvalid('Cần mã yêu cầu xét duyệt.'); response.json(await reviewDeliveredReturnRequest(String(request.authUser!._id), String(request.params.id), request.body)); } catch (error) { sendOrderError(response, error); } });
router.post('/:id/inspect', requireCsrf, async (request, response) => { try { if (typeof request.body?.idempotencyKey !== 'string') throw orderInvalid('Cần mã yêu cầu kiểm tra.'); response.json(await inspectDeliveredReturnRequest(String(request.authUser!._id), String(request.params.id), request.body)); } catch (error) { sendOrderError(response, error); } });
router.post('/:id/paid-cancellation-review', requireCsrf, async (request, response) => { try { response.json(await reviewPaidCancellation(String(request.authUser!._id), String(request.params.id), request.body)); } catch (error) { sendOrderError(response, error); } });
router.post('/:id/stock-receipt', requireCsrf, async (request, response) => { try { response.json(await postSellableReturnReceipt(String(request.authUser!._id), String(request.params.id), request.body)); } catch (error) { sendOrderError(response, error); } });
router.post('/:id/refund-transfers', requireCsrf, async (request, response) => {
  try {
    const body = request.body as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !['obligationId', 'expectedVersion', 'amountVnd', 'transferReference', 'successEvidence', 'idempotencyKey', 'actualTransferConfirmed'].includes(key)) ||
        typeof body.obligationId !== 'string' || typeof body.amountVnd !== 'string' || !/^[1-9]\d{0,18}$/.test(body.amountVnd) ||
        typeof body.expectedVersion !== 'number' || typeof body.transferReference !== 'string' ||
        (body.successEvidence !== undefined && (typeof body.successEvidence !== 'string' || body.successEvidence.trim().length > 2000)) ||
        typeof body.idempotencyKey !== 'string' || body.actualTransferConfirmed !== true) throw orderInvalid('Cần mã giao dịch và bằng chứng thành công để ghi nhận hoàn tiền.');
    const requested = await getAdminReturnRequest(String(request.params.id));
    if (!requested.refund || requested.refund.id !== body.obligationId) throw orderInvalid('Nghĩa vụ hoàn không thuộc yêu cầu này.');
    response.json(await recordReturnRefundTransfer({ adminId: String(request.authUser!._id), obligationId: body.obligationId, expectedVersion: body.expectedVersion,
      amountVnd: BigInt(body.amountVnd), transferReference: body.transferReference, successEvidence: body.successEvidence, idempotencyKey: body.idempotencyKey, actualTransferConfirmed: true, now: new Date() }));
  } catch (error) { sendOrderError(response, error); }
});
export default router;
