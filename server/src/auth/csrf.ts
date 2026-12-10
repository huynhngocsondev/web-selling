import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';

export function createCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}

export function ensureCsrfToken(request: Request): string {
  if (!request.session) {
    throw new Error('Session middleware is unavailable.');
  }

  request.session.csrfToken ??= createCsrfToken();
  return request.session.csrfToken;
}

export function isValidCsrfToken(expected: string | undefined, received: string | undefined): boolean {
  if (!expected || !received) return false;
  const expectedBytes = Buffer.from(expected, 'utf8');
  const receivedBytes = Buffer.from(received, 'utf8');
  return expectedBytes.length === receivedBytes.length && timingSafeEqual(expectedBytes, receivedBytes);
}

export function requireCsrf(request: Request, response: Response, next: NextFunction): void {
  const allowedOrigins =
    (response.locals.allowedClientOrigins as Set<string> | undefined) ?? new Set(config.clientOrigins);
  const origin = request.get('origin');
  if (!origin || !allowedOrigins.has(origin)) {
    response.status(403).json({
      error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Nguồn gọi API không được phép.' },
    });
    return;
  }

  if (!isValidCsrfToken(request.session?.csrfToken, request.get('X-CSRF-Token'))) {
    response.status(403).json({
      error: { code: 'CSRF_INVALID', message: 'Yêu cầu không hợp lệ. Vui lòng tải lại trang và thử lại.' },
    });
    return;
  }

  next();
}
