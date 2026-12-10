import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Request, RequestHandler, Response } from 'express';

export const VOUCHER_ATTEMPT_LIMIT = 30;
export const VOUCHER_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

function hasVoucherCode(request: Request): boolean {
  const body = request.body as { voucherCode?: unknown } | undefined;
  return typeof body?.voucherCode === 'string' && body.voucherCode.trim().length > 0;
}

/**
 * FR-024/NFR-010: limit code guessing per customer, not per quote in general.
 * Both quote and order placement share one counter so retrying at placement
 * cannot reset the window. Requests without a voucher code are unaffected.
 */
export function createVoucherAttemptLimiter(
  limit = VOUCHER_ATTEMPT_LIMIT,
  windowMs = VOUCHER_ATTEMPT_WINDOW_MS,
): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (request) => !hasVoucherCode(request),
    keyGenerator: (request) => {
      const customerId = request.authUser?._id;
      return customerId
        ? `voucher-customer:${String(customerId)}`
        : `voucher-ip:${ipKeyGenerator(request.ip ?? 'unknown')}`;
    },
    handler: (_request: Request, response: Response) => {
      response.status(429).json({
        error: {
          code: 'VOUCHER_RATE_LIMITED',
          message: 'Bạn thử mã giảm giá quá nhiều lần. Vui lòng thử lại sau.',
        },
      });
    },
  });
}

export const voucherAttemptRateLimiter = createVoucherAttemptLimiter();
