import type { Response } from 'express';

export interface SafeAuthError {
  status: number;
  code: string;
  message: string;
}

export class AuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export function mapAuthError(error: unknown): SafeAuthError {
  if (error instanceof AuthError) {
    return { status: error.status, code: error.code, message: error.message };
  }

  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  ) {
    return {
      status: 409,
      code: 'EMAIL_ALREADY_EXISTS',
      message: 'Email này đã được đăng ký.',
    };
  }

  if (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'ValidationError'
  ) {
    return {
      status: 400,
      code: 'INVALID_INPUT',
      message: 'Thông tin gửi lên không hợp lệ.',
    };
  }

  return {
    status: 503,
    code: 'AUTH_UNAVAILABLE',
    message: 'Dịch vụ tài khoản hiện chưa sẵn sàng. Vui lòng thử lại sau.',
  };
}

export function sendAuthError(response: Response, error: unknown): void {
  const safeError = mapAuthError(error);
  response.status(safeError.status).json({
    error: {
      code: safeError.code,
      message: safeError.message,
    },
  });
}
