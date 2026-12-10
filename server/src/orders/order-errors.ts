export class OrderError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'OrderError';
  }
}

export class OrderValidationError extends OrderError {
  constructor(message: string, code = 'ORDER_INVALID_INPUT', status = 400) {
    super(status, code, message);
    this.name = 'OrderValidationError';
  }
}

export function orderInvalid(message = 'Thông tin đơn hàng không hợp lệ.'): OrderValidationError {
  return new OrderValidationError(message);
}

export function orderConflict(
  code = 'ORDER_STATE_CHANGED',
  message = 'Trạng thái đơn hàng đã thay đổi. Hãy tải lại trước khi thử lại.',
): OrderValidationError {
  return new OrderValidationError(message, code, 409);
}

export function orderNotFound(): OrderError {
  return new OrderError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
}

export function orderUnavailable(
  message = 'Chức năng đơn hàng hiện chưa sẵn sàng. Vui lòng thử lại sau.',
): OrderError {
  return new OrderError(503, 'ORDERING_UNAVAILABLE', message);
}

export function transactionUnavailable(
  message = 'MongoDB chưa sẵn sàng cho giao dịch đơn hàng.',
): OrderError {
  return new OrderError(503, 'TRANSACTION_UNAVAILABLE', message);
}

export function sendOrderError(response: Response, error: unknown): void {
  if (error instanceof OrderError) {
    response.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  response.status(503).json({
    error: {
      code: 'ORDERING_UNAVAILABLE',
      message: 'Dịch vụ đơn hàng hiện chưa sẵn sàng. Vui lòng thử lại sau.',
    },
  });
}
import type { Response } from 'express';
