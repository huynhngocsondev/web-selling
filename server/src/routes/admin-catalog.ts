import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import {
  createCategory,
  createProduct,
  createVariant,
  getAdminProduct,
  listAdminCategories,
  listAdminArchivedCategoriesPage,
  listAdminLifecycleEventPage,
  listAdminProducts,
  listAdminSelectableProductCategories,
  listAdminVariantPage,
  updateCategory,
  updateProduct,
  updateVariant,
} from '../catalog/catalog-service.js';
import {
  archiveCatalogRecord,
  previewCategoryBranchArchive,
  restoreCatalogRecord,
} from '../catalog/catalog-lifecycle-service.js';
import { invalidCatalogInput, sendCatalogError } from '../catalog/errors.js';
import { discardUnattachedProductImage, uploadProductImage } from '../catalog/product-image-service.js';

const adminCatalogRouter = Router();
adminCatalogRouter.use(requireAuth, requireRole('ADMIN'));
const parseImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
}).single('file');

adminCatalogRouter.post('/images', requireCsrf, (request, response) => {
  parseImage(request, response, async (error) => {
    if (error) {
      response
        .status(error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
        .json({
          error: { code: 'PRODUCT_IMAGE_INVALID', message: 'Ảnh phải là JPEG, PNG hoặc WebP, tối đa 5 MiB.' },
        });
      return;
    }
    try {
      if (!request.file) {
        response.status(400).json({ error: { code: 'PRODUCT_IMAGE_INVALID', message: 'Hãy chọn một ảnh.' } });
        return;
      }
      response.status(201).json(await uploadProductImage(request.file.buffer, request.file.mimetype));
    } catch (failure) {
      sendCatalogError(response, failure);
    }
  });
});

adminCatalogRouter.delete('/images/:imageId', requireCsrf, async (request, response) => {
  try {
    const imageId = request.params.imageId;
    if (typeof imageId !== 'string') throw invalidCatalogInput('Ảnh sản phẩm không hợp lệ.');
    await discardUnattachedProductImage(imageId);
    response.status(204).end();
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.get('/categories', async (_request, response) => {
  try {
    response.status(200).json({ categories: await listAdminCategories() });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.get('/categories/selectable', async (request, response) => {
  try {
    response.status(200).json(await listAdminSelectableProductCategories(request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.get('/categories/archived', async (request, response) => {
  try {
    response.status(200).json(await listAdminArchivedCategoriesPage(request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.get('/categories/:categoryId/archive-preview', async (request, response) => {
  try {
    const categoryId = request.params.categoryId;
    if (typeof categoryId !== 'string') throw invalidCatalogInput('Danh mục không hợp lệ.');
    response.status(200).json(await previewCategoryBranchArchive(categoryId));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.get('/lifecycle-events', async (request, response) => {
  try {
    response.status(200).json(await listAdminLifecycleEventPage(request.query));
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

adminCatalogRouter.post('/categories/:categoryId/archive', requireCsrf, async (request, response) => {
  try {
    const categoryId = request.params.categoryId;
    if (typeof categoryId !== 'string') throw invalidCatalogInput('Danh mục không hợp lệ.');
    const result = await archiveCatalogRecord('CATEGORY', categoryId, String(request.authUser!._id));
    response.status(200).json({
      category: result.record,
      lifecycleEvent: result.lifecycleEvent,
      categories: result.categories,
      lifecycleEvents: result.lifecycleEvents,
    });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.post('/categories/:categoryId/restore', requireCsrf, async (request, response) => {
  try {
    const categoryId = request.params.categoryId;
    if (typeof categoryId !== 'string') throw invalidCatalogInput('Danh mục không hợp lệ.');
    const input =
      request.body && typeof request.body === 'object' && !Array.isArray(request.body)
        ? (request.body as Record<string, unknown>)
        : {};
    if (input.targetParentId !== undefined && typeof input.targetParentId !== 'string')
      throw invalidCatalogInput('Danh mục cha không hợp lệ.');
    const result = await restoreCatalogRecord('CATEGORY', categoryId, String(request.authUser!._id), {
      ...(typeof input.targetParentId === 'string' ? { targetParentId: input.targetParentId } : {}),
    });
    response.status(200).json({ category: result.record, lifecycleEvent: result.lifecycleEvent });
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
    response.status(201).json({
      product: await createProduct(request.body, {
        autoAssignProductCode: true,
        requireParentCategory: true,
      }),
    });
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
    response
      .status(200)
      .json({ product: await updateProduct(productId, request.body, { requireParentCategory: true }) });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.post('/products/:productId/archive', requireCsrf, async (request, response) => {
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCatalogInput('Sản phẩm không hợp lệ.');
    const result = await archiveCatalogRecord('PRODUCT', productId, String(request.authUser!._id));
    response.status(200).json({ product: result.record, lifecycleEvent: result.lifecycleEvent });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.post('/products/:productId/restore', requireCsrf, async (request, response) => {
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCatalogInput('Sản phẩm không hợp lệ.');
    const result = await restoreCatalogRecord('PRODUCT', productId, String(request.authUser!._id));
    response.status(200).json({ product: result.record, lifecycleEvent: result.lifecycleEvent });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.get('/variants', async (request, response) => {
  try {
    response.status(200).json(await listAdminVariantPage(request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.post('/products/:productId/variants', requireCsrf, async (request, response) => {
  try {
    const productId = request.params.productId;
    if (typeof productId !== 'string') throw invalidCatalogInput('Sản phẩm không hợp lệ.');
    response
      .status(201)
      .json({ variant: await createVariant(productId, request.body, { autoAssignSku: true }) });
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

adminCatalogRouter.post('/variants/:variantId/archive', requireCsrf, async (request, response) => {
  try {
    const variantId = request.params.variantId;
    if (typeof variantId !== 'string') throw invalidCatalogInput('SKU không hợp lệ.');
    const result = await archiveCatalogRecord('VARIANT', variantId, String(request.authUser!._id));
    response.status(200).json({ variant: result.record, lifecycleEvent: result.lifecycleEvent });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminCatalogRouter.post('/variants/:variantId/restore', requireCsrf, async (request, response) => {
  try {
    const variantId = request.params.variantId;
    if (typeof variantId !== 'string') throw invalidCatalogInput('SKU không hợp lệ.');
    const result = await restoreCatalogRecord('VARIANT', variantId, String(request.authUser!._id));
    response.status(200).json({ variant: result.record, lifecycleEvent: result.lifecycleEvent });
  } catch (error) {
    sendCatalogError(response, error);
  }
});

export default adminCatalogRouter;
