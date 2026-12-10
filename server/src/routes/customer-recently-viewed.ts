import { Router, type RequestHandler } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import {
  customerProductsUnavailable,
  sendCustomerProductsError,
} from '../customer-products/customer-products-errors.js';
import {
  clearCustomerRecentlyViewed,
  getCustomerRecentlyViewed,
  recordCustomerRecentlyViewed,
  removeCustomerRecentlyViewed,
} from '../customer-products/recently-viewed-service.js';
import { mergeCustomerRecentlyViewed } from '../customer-products/recent-history-merge-service.js';
import {
  customerProductsWriteUnavailable,
  initializeCustomerProductsReadiness,
} from '../customer-products/readiness.js';

const customerRecentlyViewedRouter = Router();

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

customerRecentlyViewedRouter.use(requireAuth, requireRole('CUSTOMER'), requireCustomerProductsReady);

customerRecentlyViewedRouter.get('/', async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    response.status(200).json(await getCustomerRecentlyViewed(String(request.authUser!._id)));
  } catch (error) {
    sendCustomerProductsError(response, error);
  }
});

customerRecentlyViewedRouter.post('/view', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const productId = request.body?.productId;
    if (typeof productId !== 'string') throw new Error('INVALID_RECENT_PRODUCT');
    response.status(200).json(await recordCustomerRecentlyViewed(String(request.authUser!._id), productId));
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_RECENT_PRODUCT') {
      response.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Sản phẩm không hợp lệ.' } });
      return;
    }
    sendCustomerProductsError(response, error);
  }
});

customerRecentlyViewedRouter.delete('/', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    await clearCustomerRecentlyViewed(String(request.authUser!._id));
    response.status(200).json({ cleared: true });
  } catch (error) {
    sendCustomerProductsError(response, error);
  }
});

customerRecentlyViewedRouter.delete('/:productId', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw new Error('INVALID_RECENT_PRODUCT');
    await removeCustomerRecentlyViewed(String(request.authUser!._id), productId);
    response.status(200).json({ removed: true });
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_RECENT_PRODUCT') {
      response.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Sản phẩm không hợp lệ.' } });
      return;
    }
    sendCustomerProductsError(response, error);
  }
});

customerRecentlyViewedRouter.post('/merge', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    response.status(200).json(await mergeCustomerRecentlyViewed(String(request.authUser!._id), request.body));
  } catch (error) {
    sendCustomerProductsError(response, error);
  }
});

export default customerRecentlyViewedRouter;
