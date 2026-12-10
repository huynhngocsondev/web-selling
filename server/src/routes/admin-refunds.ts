import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import { parseOrderAmount } from '../orders/order-validation.js';
import { parseAdminRefundTransferRequest } from '../payments/payment-validation.js';
import { recordRefundTransfer } from '../payments/refund-service.js';
import multer from 'multer';
import { assertRefundEvidenceTarget, storeAdminRefundEvidence } from '../payments/refund-evidence-service.js';
import {
  getAdminRefund,
  listAdminRefundRecords,
  listAdminRefunds,
} from '../payments/payment-admin-service.js';
import {
  getAdminUnlinkedRefundObligation,
  listAdminRefundWorkspace,
} from '../payments/refund-workspace-query.js';

const adminRefundsRouter = Router();
const parseRefundEvidence = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5, fields: 0, parts: 5 },
}).array('files', 5);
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

adminRefundsRouter.get('/records', async (request, response) => {
  try {
    response.status(200).json(await listAdminRefundRecords(request.query as Record<string, unknown>));
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminRefundsRouter.get('/workspace', async (request, response) => {
  try {
    response.status(200).json(await listAdminRefundWorkspace(request.query as Record<string, unknown>));
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminRefundsRouter.get('/orphan-obligations/:id', async (request, response) => {
  try {
    response
      .status(200)
      .json({ obligation: await getAdminUnlinkedRefundObligation(String(request.params.id)) });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminRefundsRouter.post('/:refundCaseId/evidence', requireCsrf, (request, response) => {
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
      const refundCaseId = request.params.refundCaseId;
      if (typeof refundCaseId !== 'string') throw new Error('Refund case id is invalid.');
      await assertRefundEvidenceTarget('CASE', refundCaseId, String(request.authUser!._id));
      const files = (Array.isArray(request.files) ? request.files : []) as Express.Multer.File[];
      response.status(201).json({
        evidence: await storeAdminRefundEvidence(
          String(request.authUser!._id),
          'CASE',
          refundCaseId,
          files.map((file) => ({ bytes: file.buffer, mime: file.mimetype })),
        ),
      });
    } catch (error) {
      sendCheckoutError(response, error);
    }
  });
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
      refundMethod: input.refundMethod,
      transferReference: input.transferReference,
      evidenceIds: input.evidenceIds,
      refundNote: input.refundNote,
      idempotencyKey: input.idempotencyKey,
      expectedVersion: input.expectedVersion,
      now: new Date(),
      actualTransferConfirmed: input.actualTransferConfirmed,
    });
    response.status(200).json({ refundCase: result });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

export default adminRefundsRouter;
