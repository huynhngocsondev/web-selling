import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import {
  createCategory,
  createProduct,
  createVariant,
  getAdminProduct,
  listAdminCategories,
  listAdminProducts,
  updateCategory,
  updateProduct,
  updateVariant,
} from '../catalog/catalog-service.js';
import { invalidCatalogInput, sendCatalogError } from '../catalog/errors.js';

const adminCatalogRouter = Router();
adminCatalogRouter.use(requireAuth, requireRole('ADMIN'));

adminCatalogRouter.get('/categories', async (_request, response) => {
  try {
    response.status(200).json({ categories: await listAdminCategories() });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.post('/categories', requireCsrf, async (request, response) => {
  try {
    response.status(201).json({ category: await createCategory(request.body) });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.patch('/categories/:categoryId', requireCsrf, async (request, response) => {
  try {
    const categoryId = request.params.categoryId;
    if (typeof categoryId !== 'string') throw invalidCatalogInput('Danh mục không hợp lệ.');
    response.status(200).json({ category: await updateCategory(categoryId, request.body) });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.get('/products', async (request, response) => {
  try {
    response.status(200).json(await listAdminProducts(request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.post('/products', requireCsrf, async (request, response) => {
  try {
    response.status(201).json({ product: await createProduct(request.body) });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.get('/products/:productId', async (request, response) => {
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCatalogInput('Sản phẩm không hợp lệ.');
    response.status(200).json(await getAdminProduct(productId));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.patch('/products/:productId', requireCsrf, async (request, response) => {
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCatalogInput('Sản phẩm không hợp lệ.');
    response.status(200).json({ product: await updateProduct(productId, request.body) });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.post('/products/:productId/variants', requireCsrf, async (request, response) => {
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCatalogInput('Sản phẩm không hợp lệ.');
    response.status(201).json({ variant: await createVariant(productId, request.body) });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.patch('/variants/:variantId', requireCsrf, async (request, response) => {
  try {
    const variantId = request.params.variantId;
    if (typeof variantId !== 'string') throw invalidCatalogInput('Biến thể không hợp lệ.');
    response.status(200).json({ variant: await updateVariant(variantId, request.body) });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

export default adminCatalogRouter;
