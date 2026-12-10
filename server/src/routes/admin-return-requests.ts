import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { orderInvalid } from '../orders/order-errors.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import { getAdminReturnRequest, listAdminReturnRequests } from '../orders/return-request-query.js';
import {
  inspectDeliveredReturnRequest,
  reviewDeliveredReturnRequest,
} from '../orders/return-request-service.js';
import { recordReturnRefundTransfer } from '../payments/return-refund-service.js';
import { reviewPaidCancellation } from '../orders/paid-cancellation-service.js';
import multer from 'multer';
import { assertRefundEvidenceTarget, storeAdminRefundEvidence } from '../payments/refund-evidence-service.js';
import { parseAdminRefundTransferRequest } from '../payments/payment-validation.js';

const router = Router();
const parseRefundEvidence = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5, fields: 0, parts: 5 },
}).array('files', 5);
router.use(
  (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  },
  requireAuth,
  requireRole('ADMIN'),
);
router.get('/', async (request, response) => {
  try {
    response.json(await listAdminReturnRequests(request.query as Record<string, unknown>));
  } catch (error) {
    sendCheckoutError(response, error);
  }
});
router.get('/:id', async (request, response) => {
  try {
    response.json({ request: await getAdminReturnRequest(String(request.params.id)) });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});
router.post('/:id/refund-evidence', requireCsrf, (request, response) => {
  parseRefundEvidence(request, response, async (error) => {
    if (error) {
      response
        .status(error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
        .json({
          error: { code: 'EVIDENCE_INVALID', message: 'Ảnh không hợp lệ, vượt 5 MiB hoặc quá 5 ảnh.' },
        });
      return;
    }
    try {
      const requestId = request.params.id;
      if (typeof requestId !== 'string') throw orderInvalid('Yêu cầu trả hàng không hợp lệ.');
      const detail = await getAdminReturnRequest(requestId);
      if (!detail.refund) throw orderInvalid('Yêu cầu này chưa có nghĩa vụ hoàn tiền.');
      await assertRefundEvidenceTarget('RETURN', detail.refund.id, String(request.authUser!._id));
      const files = (Array.isArray(request.files) ? request.files : []) as Express.Multer.File[];
      response.status(201).json({
        evidence: await storeAdminRefundEvidence(
          String(request.authUser!._id),
          'RETURN',
          detail.refund.id,
          files.map((file) => ({ bytes: file.buffer, mime: file.mimetype })),
        ),
      });
    } catch (error) {
      sendCheckoutError(response, error);
    }
  });
});
router.post('/:id/review', requireCsrf, async (request, response) => {
  try {
    if (typeof request.body?.idempotencyKey !== 'string') throw orderInvalid('Cần mã yêu cầu xét duyệt.');
    response.json(
      await reviewDeliveredReturnRequest(
        String(request.authUser!._id),
        String(request.params.id),
        request.body,
      ),
    );
  } catch (error) {
    sendCheckoutError(response, error);
  }
});
router.post('/:id/inspect', requireCsrf, async (request, response) => {
  try {
    if (typeof request.body?.idempotencyKey !== 'string') throw orderInvalid('Cần mã yêu cầu kiểm tra.');
    response.json(
      await inspectDeliveredReturnRequest(
        String(request.authUser!._id),
        String(request.params.id),
        request.body,
      ),
    );
  } catch (error) {
    sendCheckoutError(response, error);
  }
});
router.post('/:id/paid-cancellation-review', requireCsrf, async (request, response) => {
  try {
    response.json(
      await reviewPaidCancellation(String(request.authUser!._id), String(request.params.id), request.body),
    );
  } catch (error) {
    sendCheckoutError(response, error);
  }
});
router.post('/:id/refund-transfers', requireCsrf, async (request, response) => {
  try {
    const body = request.body as Record<string, unknown>;
    if (!body || typeof body.obligationId !== 'string')
      throw orderInvalid('Nghĩa vụ hoàn tiền không hợp lệ.');
    const input = parseAdminRefundTransferRequest(
      Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'obligationId')),
    );
    const requested = await getAdminReturnRequest(String(request.params.id));
    if (!requested.refund || requested.refund.id !== body.obligationId)
      throw orderInvalid('Nghĩa vụ hoàn không thuộc yêu cầu này.');
    response.json(
      await recordReturnRefundTransfer({
        adminId: String(request.authUser!._id),
        obligationId: body.obligationId,
        expectedVersion: input.expectedVersion,
        amountVnd: BigInt(input.amountVnd),
        refundMethod: input.refundMethod,
        transferReference: input.transferReference,
        evidenceIds: input.evidenceIds,
        refundNote: input.refundNote,
        idempotencyKey: input.idempotencyKey,
        actualTransferConfirmed: input.actualTransferConfirmed,
        now: new Date(),
      }),
    );
  } catch (error) {
    sendCheckoutError(response, error);
  }
});
export default router;
