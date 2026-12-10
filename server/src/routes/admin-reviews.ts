import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendCatalogError } from '../catalog/errors.js';
import { listAdminReviews, moderateReview } from '../reviews/review-service.js';

const adminReviewsRouter = Router();

adminReviewsRouter.use(
  (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  },
  requireAuth,
  requireRole('ADMIN'),
);

adminReviewsRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listAdminReviews(request.query));
  } catch (error) {
    sendCatalogError(response, error);
  }
});

adminReviewsRouter.patch('/:reviewId/review', requireCsrf, async (request, response) => {
  try {
    const result = await moderateReview(String(request.authUser!._id), request.params.reviewId, request.body);
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) {
    sendCatalogError(response, error);
  }
});

export default adminReviewsRouter;
