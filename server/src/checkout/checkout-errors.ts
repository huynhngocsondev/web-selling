import { OrderError } from '../orders/order-errors.js';

export class CheckoutError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'CheckoutError';
  }
}

export function checkoutInvalid(message: string, details?: unknown): CheckoutError {
  return new CheckoutError(400, 'CHECKOUT_INVALID_INPUT', message, details);
}

export function checkoutConflict(code: string, message: string, details?: unknown): CheckoutError {
  return new CheckoutError(409, code, message, details);
}

export function checkoutUnavailable(code: string, message: string): CheckoutError {
  return new CheckoutError(503, code, message);
}

export function sendCheckoutError(response: import('express').Response, error: unknown): void {
  if (error instanceof CheckoutError) {
    response.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    });
    return;
  }
  if (error instanceof OrderError) {
    response.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  response.status(503).json({
    error: {
      code: 'ORDERING_UNAVAILABLE',
      message: 'Báo giá hiện chưa sẵn sàng. Vui lòng thử lại sau.',
    },
  });
}
