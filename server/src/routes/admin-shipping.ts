import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import {
  createShippingGroup,
  createShippingRate,
  listShippingGroups,
  listShippingLocalities,
  updateShippingGroup,
  updateShippingRate,
} from '../shipping/shipping-admin-service.js';

const adminShippingRouter = Router();
adminShippingRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
adminShippingRouter.use(requireAuth, requireRole('ADMIN'));

adminShippingRouter.get('/groups', async (request, response) => {
  try {
    const result = await listShippingGroups(request.query);
    response.status(200).json(Array.isArray(result) ? { groups: result } : result);
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminShippingRouter.post('/groups', requireCsrf, async (request, response) => {
  try {
    const group = await createShippingGroup(request.body, String(request.authUser!._id));
    response.status(201).json({ group });
  } catch (error) {
    sendShippingAdminError(response, error);
  }
});

adminShippingRouter.patch('/groups/:groupId', requireCsrf, async (request, response) => {
  try {
    const groupId = request.params.groupId;
    if (typeof groupId !== 'string') throw new Error('Group ID required.');
    const group = await updateShippingGroup(groupId, request.body, String(request.authUser!._id));
    response.status(200).json({ group });
  } catch (error) {
    sendShippingAdminError(response, error);
  }
});

adminShippingRouter.get('/localities', async (_request, response) => {
  try {
    response.status(200).json(await listShippingLocalities());
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminShippingRouter.post('/rates', requireCsrf, async (request, response) => {
  try {
    const rate = await createShippingRate(request.body, String(request.authUser!._id));
    response.status(201).json({ rate });
  } catch (error) {
    sendShippingAdminError(response, error);
  }
});

adminShippingRouter.patch('/rates/:rateId', requireCsrf, async (request, response) => {
  try {
    const rateId = request.params.rateId;
    if (typeof rateId !== 'string') throw new Error('Rate ID required.');
    const rate = await updateShippingRate(rateId, request.body, String(request.authUser!._id));
    response.status(200).json({ rate });
  } catch (error) {
    sendShippingAdminError(response, error);
  }
});

function sendShippingAdminError(response: import('express').Response, error: unknown): void {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
    response.status(409).json({
      error: {
        code: 'SHIPPING_CONFIGURATION_CHANGED',
        message: 'Cấu hình giao hàng đã tồn tại hoặc vừa được cập nhật. Hãy tải lại.',
      },
    });
    return;
  }
  sendCheckoutError(response, error);
}

export default adminShippingRouter;
