import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import { parseOrderAmount } from '../orders/order-validation.js';
import { parseAdminRefundTransferRequest } from '../payments/payment-validation.js';
import { recordRefundTransfer } from '../payments/refund-service.js';
import { getAdminRefund, listAdminRefunds } from '../payments/payment-admin-service.js';

const adminRefundsRouter = Router();
adminRefundsRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
adminRefundsRouter.use(requireAuth, requireRole('ADMIN'));

adminRefundsRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listAdminRefunds(request.query as Record<string, unknown>));
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminRefundsRouter.get('/:refundCaseId', async (request, response) => {
  try {
    const refundCaseId = request.params.refundCaseId;
    if (typeof refundCaseId !== 'string') throw new Error('Refund case id is invalid.');
    response.status(200).json({ refund: await getAdminRefund(refundCaseId) });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminRefundsRouter.post('/:refundCaseId/events', requireCsrf, async (request, response) => {
  try {
    const refundCaseId = request.params.refundCaseId;
    if (typeof refundCaseId !== 'string') throw new Error('Refund case id is invalid.');
    const input = parseAdminRefundTransferRequest(request.body);
    const result = await recordRefundTransfer({
      refundCaseId,
      adminId: String(request.authUser!._id),
      amountVnd: parseOrderAmount(input.amountVnd),
      transferReference: input.transferReference,
      successEvidence: input.successEvidence,
      idempotencyKey: input.idempotencyKey,
      expectedVersion: input.expectedVersion,
      now: new Date(),
      // Reaching this ADMIN-only mutation records an attestation that the external transfer occurred.
      actualTransferConfirmed: true,
    });
    response.status(200).json({ refundCase: result });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

export default adminRefundsRouter;
