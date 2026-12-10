import type { Response } from 'express';

export class CartError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, string | null>,
  ) {
    super(message);
    this.name = 'CartError';
  }
}

export function cartStockLimit(details: {
  variantId: string;
  currentAvailableQuantity: string;
  quantityInCart: string;
  requestedAdditionalQuantity: string;
  maximumAdditionalQuantity: string;
}): CartError {
  return new CartError(
    409,
    'CART_STOCK_LIMIT',
    'Số lượng muốn thêm vượt lượng có thể bán hiện tại.',
    details,
  );
}

export function cartStockUnavailable(details: {
  variantId: string;
  currentAvailableQuantity: null;
  quantityInCart: string;
  requestedAdditionalQuantity: string;
  maximumAdditionalQuantity: null;
}): CartError {
  return new CartError(
    409,
    'CART_STOCK_UNAVAILABLE',
    'Chưa xác nhận tồn kho cho biến thể này. Chưa thể thêm hoặc tăng số lượng.',
    details,
  );
}

export function cartItemNotSellable(
  message: string,
  details: {
    variantId: string;
    currentAvailableQuantity: string | null;
    quantityInCart: string;
    requestedAdditionalQuantity: string;
    maximumAdditionalQuantity: string | null;
  },
): CartError {
  return new CartError(409, 'CART_ITEM_NOT_SELLABLE', message, details);
}

export function cartInvalid(message = 'Thông tin giỏ hàng không hợp lệ.'): CartError {
  return new CartError(400, 'CART_INVALID_INPUT', message);
}

export function cartConflict(
  code = 'CART_CHANGED',
  message = 'Giỏ hàng vừa được cập nhật. Tải lại rồi thử lại.',
): CartError {
  return new CartError(409, code, message);
}

export function cartContextChanged(): CartError {
  return new CartError(
    409,
    'CART_CONTEXT_CHANGED',
    'Tài khoản hoặc giỏ hàng đã thay đổi. Tải lại giỏ hàng rồi thử lại.',
  );
}

export function guestCartContextStale(): CartError {
  return new CartError(
    410,
    'GUEST_CART_CONTEXT_STALE',
    'Giỏ khách đã hết hạn hoặc được chuyển vào tài khoản. Tải lại giỏ hàng trước khi thử lại.',
  );
}

export function cartNotFound(message = 'Không tìm thấy dòng hàng trong giỏ.'): CartError {
  return new CartError(404, 'CART_ITEM_NOT_FOUND', message);
}

export function cartItemLimit(): CartError {
  return new CartError(400, 'CART_ITEM_LIMIT', 'Giỏ hàng không thể có quá 100 biến thể khác nhau.');
}

export function cartUnavailable(message = 'Giỏ hàng hiện chưa sẵn sàng. Vui lòng thử lại sau.'): CartError {
  return new CartError(503, 'CART_UNAVAILABLE', message);
}

function hasMongoErrorLabel(error: unknown, label: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'hasErrorLabel' in error &&
    typeof error.hasErrorLabel === 'function' &&
    error.hasErrorLabel(label)
  );
}

export function sendCartError(response: Response, error: unknown): void {
  if (error instanceof CartError) {
    response.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }

  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (code === 11000) {
      response.status(409).json({
        error: { code: 'CART_CONFLICT', message: 'Giỏ hàng vừa được cập nhật. Tải lại rồi thử lại.' },
      });
      return;
    }
    if (code === 112 || code === 251 || hasMongoErrorLabel(error, 'TransientTransactionError')) {
      response.status(409).json({
        error: { code: 'CART_CHANGED', message: 'Giỏ hàng vừa được cập nhật. Tải lại rồi thử lại.' },
      });
      return;
    }
    if ('name' in error && (error.name === 'ValidationError' || error.name === 'CastError')) {
      response.status(400).json({
        error: { code: 'CART_INVALID_INPUT', message: 'Thông tin giỏ hàng không hợp lệ.' },
      });
      return;
    }
  }

  response.status(503).json({
    error: { code: 'CART_UNAVAILABLE', message: 'Giỏ hàng hiện chưa sẵn sàng. Vui lòng thử lại sau.' },
  });
}
