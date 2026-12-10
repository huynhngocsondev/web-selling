import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { orderInvalid, sendOrderError } from '../orders/order-errors.js';
import { readRefundEvidence } from '../payments/refund-evidence-service.js';

const router = Router();
router.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'private, no-store');
  next();
});
router.get('/:id', requireAuth, requireRole('CUSTOMER', 'ADMIN'), async (request, response) => {
  try {
    const id = request.params.id;
    const download = request.query.download;
    if (typeof id !== 'string' || (download !== undefined && download !== '1'))
      throw orderInvalid('Yêu cầu ảnh không hợp lệ.');
    const role = request.authUser!.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER';
    const image = await readRefundEvidence(String(request.authUser!._id), role, id);
    const disposition = download === '1' ? 'attachment' : 'inline';
    response.setHeader('Content-Type', image.contentType);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Disposition', `${disposition}; filename="${image.downloadName}"`);
    response.status(200).send(image.bytes);
  } catch (error) {
    sendOrderError(response, error);
  }
});
export default router;
