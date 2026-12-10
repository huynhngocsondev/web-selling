import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import {
  listVouchers,
  createVoucher,
  updateVoucher,
  updateVoucherStatus,
} from '../vouchers/voucher-admin-service.js';

const adminVouchersRouter = Router();
adminVouchersRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
adminVouchersRouter.use(requireAuth, requireRole('ADMIN'));

adminVouchersRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listVouchers(request.query));
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminVouchersRouter.post('/', requireCsrf, async (request, response) => {
  try {
    const voucher = await createVoucher(request.body, String(request.authUser!._id));
    response.status(201).json({ voucher });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminVouchersRouter.patch('/:voucherId', requireCsrf, async (request, response) => {
  try {
    const voucherId = request.params.voucherId;
    if (typeof voucherId !== 'string') throw new Error('Voucher ID required.');
    const voucher = await updateVoucher(voucherId, request.body, String(request.authUser!._id));
    response.status(200).json({ voucher });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminVouchersRouter.patch('/:voucherId/status', requireCsrf, async (request, response) => {
  try {
    const voucherId = request.params.voucherId;
    if (typeof voucherId !== 'string') throw new Error('Voucher ID required.');
    const status = typeof request.body?.status === 'string' ? request.body.status : '';
    const voucher = await updateVoucherStatus(voucherId, status, String(request.authUser!._id));
    response.status(200).json({ voucher });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

export default adminVouchersRouter;
