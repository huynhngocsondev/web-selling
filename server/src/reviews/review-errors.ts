import { CatalogError } from '../catalog/errors.js';

export function reviewInvalid(message = 'Đánh giá không hợp lệ.'): CatalogError {
  return new CatalogError(400, 'INVALID_INPUT', message);
}

export function reviewNotFound(): CatalogError {
  return new CatalogError(404, 'PRODUCT_REVIEW_NOT_FOUND', 'Không tìm thấy đánh giá.');
}

export function reviewConflict(message: string, code = 'PRODUCT_REVIEW_CONFLICT'): CatalogError {
  return new CatalogError(409, code, message);
}

export function reviewUnavailable(): CatalogError {
  return new CatalogError(
    503,
    'PRODUCT_REVIEW_UNAVAILABLE',
    'Đánh giá hiện chưa sẵn sàng. Vui lòng thử lại sau.',
  );
}
