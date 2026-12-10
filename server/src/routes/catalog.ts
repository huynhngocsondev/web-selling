import { Router } from 'express';
import {
  getPublicProduct,
  getPublicProductById,
  listPublicCategories,
  listPublicProducts,
  resolvePublicProductBySlug,
} from '../catalog/catalog-service.js';
import { invalidCatalogInput, sendCatalogError } from '../catalog/errors.js';
import { readProductImage } from '../catalog/product-image-service.js';
import { listPublicProductReviews } from '../reviews/review-service.js';

const catalogRouter = Router();

catalogRouter.get('/images/:imageId', async (request, response) => {
  try {
    const imageId = request.params.imageId;
    if (typeof imageId !== 'string') {
      response.sendStatus(404);
      return;
    }
    const image = await readProductImage(imageId);
    response.setHeader('Content-Type', image.contentType);
    response.setHeader('Content-Length', image.bytes.length);
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.status(200).send(image.bytes);
  } catch (error) {
    sendCatalogError(response, error);
  }
});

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

catalogRouter.get('/products/by-id/:productId', async (request, response) => {
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCatalogInput('Sản phẩm không hợp lệ.');
    response.status(200).json(await getPublicProductById(productId));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

catalogRouter.get('/products/:slug/reviews', async (request, response) => {
  try {
    const slug = request.params.slug;
    if (!slug) throw invalidCatalogInput('Slug sản phẩm không hợp lệ.');
    const { product } = await resolvePublicProductBySlug(slug);
    response.status(200).json(await listPublicProductReviews(product._id, request.query));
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
