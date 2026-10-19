import { Router } from 'express';
import { getPublicProduct, listPublicCategories, listPublicProducts } from '../catalog/catalog-service.js';
import { invalidCatalogInput, sendCatalogError } from '../catalog/errors.js';

const catalogRouter = Router();

catalogRouter.get('/categories', async (_request, response) => {
  try {
    response.status(200).json({ categories: await listPublicCategories() });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

catalogRouter.get('/products', async (request, response) => {
  try {
    response.status(200).json(await listPublicProducts(request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

catalogRouter.get('/products/:slug', async (request, response) => {
  try {
    const slug = request.params.slug;
    if (!slug) throw invalidCatalogInput('Slug sản phẩm không hợp lệ.');
    response.status(200).json(await getPublicProduct(slug));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

export default catalogRouter;
