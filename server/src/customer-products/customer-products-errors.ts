import type { Response } from 'express';
import { CatalogError, sendCatalogError } from '../catalog/errors.js';

export class CustomerProductsError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CustomerProductsError';
  }
}

export function invalidCustomerProductsInput(
  message = 'Thông tin sản phẩm đã lưu không hợp lệ.',
): CustomerProductsError {
  return new CustomerProductsError(400, 'INVALID_INPUT', message);
}

export function customerProductsUnavailable(): CustomerProductsError {
  return new CustomerProductsError(
    503,
    'CUSTOMER_PRODUCTS_UNAVAILABLE',
    'Danh sách sản phẩm hiện chưa sẵn sàng. Vui lòng thử lại sau.',
  );
}

export function sendCustomerProductsError(response: Response, error: unknown): void {
  if (error instanceof CatalogError) {
    sendCatalogError(response, error);
    return;
  }
  if (error instanceof CustomerProductsError) {
    response.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
    response.status(409).json({
      error: {
        code: 'CUSTOMER_PRODUCTS_CONFLICT',
        message: 'Danh sách vừa được cập nhật. Tải lại rồi thử lại.',
      },
    });
    return;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error.name === 'ValidationError' || error.name === 'CastError')
  ) {
    response
      .status(400)
      .json({ error: { code: 'INVALID_INPUT', message: 'Thông tin sản phẩm đã lưu không hợp lệ.' } });
    return;
  }
  response.status(503).json({
    error: {
      code: 'CUSTOMER_PRODUCTS_UNAVAILABLE',
      message: 'Danh sách sản phẩm hiện chưa sẵn sàng. Vui lòng thử lại sau.',
    },
  });
}
