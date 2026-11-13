import { rateLimit } from 'express-rate-limit';
import type { Request, Response } from 'express';

function authLimit(limit: number, windowMs: number) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_request: Request, response: Response) => {
      response.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Bạn thao tác quá nhiều. Vui lòng thử lại sau.',
        },
      });
    },
  });
}

export const registerRateLimiter = authLimit(5, 15 * 60 * 1000);
export const loginRateLimiter = authLimit(10, 15 * 60 * 1000);
export const passwordChangeRateLimiter = authLimit(5, 15 * 60 * 1000);
