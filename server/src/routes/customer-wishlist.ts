import { Router, type RequestHandler } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import {
  customerProductsUnavailable,
  invalidCustomerProductsInput,
  sendCustomerProductsError,
} from '../customer-products/customer-products-errors.js';
import {
  customerProductsWriteUnavailable,
  initializeCustomerProductsReadiness,
} from '../customer-products/readiness.js';
import {
  addCustomerWishlistItem,
  getCustomerWishlistStatus,
  listCustomerWishlist,
  removeCustomerWishlistItem,
} from '../customer-products/wishlist-service.js';

const customerWishlistRouter = Router();

const requireCustomerProductsReady: RequestHandler = async (_request, response, next) => {
  try {
    const readiness = await initializeCustomerProductsReadiness();
    if (!readiness.indexesReady || customerProductsWriteUnavailable(true)) {
      sendCustomerProductsError(response, customerProductsUnavailable());
      return;
    }
    next();
  } catch (error) {
    sendCustomerProductsError(response, error);
  }
};

customerWishlistRouter.use(requireAuth, requireRole('CUSTOMER'), requireCustomerProductsReady);

customerWishlistRouter.get('/', async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const result = await listCustomerWishlist(
      String(request.authUser!._id),
      request.query as Record<string, unknown>,
    );
    response.status(200).json(result);
  } catch (error) {
    sendCustomerProductsError(response, error);
  }
});

customerWishlistRouter.get('/status', async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const rawIds = request.query.productIds;
    if (typeof rawIds !== 'string' || rawIds.length === 0)
      throw invalidCustomerProductsInput('Chọn sản phẩm cần kiểm tra.');
    const productIds = rawIds.split(',');
    response.status(200).json(await getCustomerWishlistStatus(String(request.authUser!._id), productIds));
  } catch (error) {
    sendCustomerProductsError(response, error);
  }
});

customerWishlistRouter.put('/:productId', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCustomerProductsInput('Sản phẩm không hợp lệ.');
    const result = await addCustomerWishlistItem(String(request.authUser!._id), productId);
    response.status(200).json(result);
  } catch (error) {
    sendCustomerProductsError(response, error);
  }
});

customerWishlistRouter.delete('/:productId', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCustomerProductsInput('Sản phẩm không hợp lệ.');
    await removeCustomerWishlistItem(String(request.authUser!._id), productId);
    response.status(200).json({ removed: true });
  } catch (error) {
    sendCustomerProductsError(response, error);
  }
});

export default customerWishlistRouter;
