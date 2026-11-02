import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { orderInvalid, sendOrderError } from '../orders/order-errors.js';
import { cancelCustomerOrder } from '../orders/order-expiry-service.js';
import { transitionAdminOrder } from '../orders/order-admin-service.js';
import {
  getAdminOrder,
  getCustomerOrder,
  listAdminOrders,
  listCustomerOrders,
} from '../orders/order-query-service.js';

const customerOrdersRouter = Router();
customerOrdersRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
customerOrdersRouter.use(requireAuth, requireRole('CUSTOMER'));

customerOrdersRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listCustomerOrders(String(request.authUser!._id), request.query));
  } catch (error) {
    sendOrderError(response, error);
  }
});

customerOrdersRouter.get('/:orderId', async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw new Error('Order id is invalid.');
    response.status(200).json({ order: await getCustomerOrder(String(request.authUser!._id), orderId) });
  } catch (error) {
    sendOrderError(response, error);
  }
});

customerOrdersRouter.post('/:orderId/cancel', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw new Error('Order id is invalid.');
    const expectedVersion = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
      ? (request.body as Record<string, unknown>).expectedVersion
      : undefined;
    const outcome = await cancelCustomerOrder(String(request.authUser!._id), orderId, expectedVersion as number | undefined);
    if (outcome.reason === 'EXPIRED') {
      response.status(409).json({ error: { code: 'ORDER_STATE_CHANGED', message: 'Đơn hàng đã hết hạn và được giải phóng giữ hàng.' } });
      return;
    }
    response.status(200).json(outcome);
  } catch (error) {
    sendOrderError(response, error);
  }
});

const adminOrdersRouter = Router();
adminOrdersRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
adminOrdersRouter.use(requireAuth, requireRole('ADMIN'));

adminOrdersRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listAdminOrders(request.query));
  } catch (error) {
    sendOrderError(response, error);
  }
});

adminOrdersRouter.get('/:orderId', async (request, response) => {
  try {
    const orderId = request.params.orderId;
    if (typeof orderId !== 'string') throw new Error('Order id is invalid.');
    response.status(200).json({ order: await getAdminOrder(orderId) });
  } catch (error) {
    sendOrderError(response, error);
  }
});

adminOrdersRouter.patch('/:orderId/status', requireCsrf, async (request, response) => {
  try {
    const orderId = request.params.orderId;
    const body = request.body;
    if (typeof orderId !== 'string' || !body || typeof body !== 'object' || Array.isArray(body)) {
      throw orderInvalid('Thông tin chuyển trạng thái không hợp lệ.');
    }
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some((key) => key !== 'expectedVersion' && key !== 'toStatus')) {
      throw orderInvalid('Chỉ gửi phiên bản đơn và trạng thái cần chuyển.');
    }
    const order = await transitionAdminOrder(
      String(request.authUser!._id), orderId, input.expectedVersion as number, input.toStatus,
    );
    response.status(200).json({ order });
  } catch (error) {
    sendOrderError(response, error);
  }
});

export { customerOrdersRouter, adminOrdersRouter };
