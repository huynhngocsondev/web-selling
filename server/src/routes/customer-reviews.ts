import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendCatalogError } from '../catalog/errors.js';
import { uploadProductImage } from '../catalog/product-image-service.js';
import {
  createCustomerReview,
  listCustomerHelpfulReviews,
  listCustomerReviewEligibility,
  listCustomerReviews,
  toggleReviewHelpful,
  updateCustomerReview,
} from '../reviews/review-service.js';

const customerReviewsRouter = Router();
const parseReviewImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
}).single('file');

customerReviewsRouter.use(
  (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  },
  requireAuth,
  requireRole('CUSTOMER'),
);

customerReviewsRouter.post('/images', requireCsrf, (request, response) => {
  parseReviewImage(request, response, async (error) => {
    if (error) {
      response
        .status(error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
        .json({
          error: { code: 'REVIEW_IMAGE_INVALID', message: 'Ảnh phải là JPEG, PNG hoặc WebP, tối đa 5 MiB.' },
        });
      return;
    }
    try {
      if (!request.file) {
        response.status(400).json({ error: { code: 'REVIEW_IMAGE_INVALID', message: 'Hãy chọn một ảnh.' } });
        return;
      }
      response.status(201).json(await uploadProductImage(request.file.buffer, request.file.mimetype));
    } catch (failure) {
      sendCatalogError(response, failure);
    }
  });
});

customerReviewsRouter.get('/helpful', async (request, response) => {
  try {
    response.status(200).json(await listCustomerHelpfulReviews(String(request.authUser!._id), request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

customerReviewsRouter.get('/eligibility', async (request, response) => {
  try {
    response
      .status(200)
      .json(await listCustomerReviewEligibility(String(request.authUser!._id), request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

customerReviewsRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listCustomerReviews(String(request.authUser!._id), request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

customerReviewsRouter.post('/:reviewId/helpful', requireCsrf, async (request, response) => {
  try {
    response
      .status(200)
      .json(await toggleReviewHelpful(String(request.authUser!._id), request.params.reviewId));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

customerReviewsRouter.post('/', requireCsrf, async (request, response) => {
  try {
    const result = await createCustomerReview(String(request.authUser!._id), request.body);
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) {
    sendCatalogError(response, error);
  }
});

customerReviewsRouter.patch('/:reviewId', requireCsrf, async (request, response) => {
  try {
    response
      .status(200)
      .json(await updateCustomerReview(String(request.authUser!._id), request.params.reviewId, request.body));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

export default customerReviewsRouter;
