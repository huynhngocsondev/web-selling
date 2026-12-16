import express, { type NextFunction, type Request, type Response } from 'express';
import { sessionMiddleware } from './auth/session.js';
import { CatalogError, sendCatalogError } from './catalog/errors.js';
import { config } from './config.js';
import { createRequestTimingMiddleware, startStage } from './observability/instrumentation.js';
import { ensureAuthServicesReady } from './runtime-readiness.js';
import { apiRouter } from './routes/index.js';

export function createApp(
  clientOrigin = config.clientOrigin,
  allowedOrigins: readonly string[] = config.clientOrigins,
) {
  const app = express();
  const origins = new Set(allowedOrigins);
  origins.add(clientOrigin);
  app.disable('x-powered-by');
  if (process.env.VERCEL === '1') app.set('trust proxy', 1);

  // Passive observer: không đổi thứ tự middleware hiện có. Khi flag tắt, đây là passthrough.
  app.use(createRequestTimingMiddleware());

  app.use((request, response, next) => {
    if (request.method === 'GET' && request.path === '/api/payments/vnpay/ipn') {
      response.locals.vnpayIpnReceivedAt = new Date();
    }
    const origin = request.get('origin');
    response.locals.allowedClientOrigins = origins;
    const allowedOrigin = origin && origins.has(origin) ? origin : null;
    response.setHeader('Vary', 'Origin');

    if (allowedOrigin) {
      response.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      response.setHeader('Access-Control-Allow-Credentials', 'true');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
    }

    if (request.method === 'OPTIONS') {
      if (!allowedOrigin) {
        response.status(403).json({
          error: {
            code: 'ORIGIN_NOT_ALLOWED',
            message: 'Nguồn gọi API không được phép.',
          },
        });
        return;
      }

      response.status(204).end();
      return;
    }

    next();
  });

  app.use(sessionMiddleware);
  app.use(express.json({ limit: '32kb' }));
  app.use('/api', (_request, _response, next) => {
    const endAuthReadiness = startStage('authReadiness');
    void ensureAuthServicesReady().then(
      () => {
        endAuthReadiness?.();
        next();
      },
      (error) => {
        endAuthReadiness?.();
        next(error);
      },
    );
  });
  app.use('/api', apiRouter);

  app.use((_request, response) => {
    response.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Không tìm thấy endpoint được yêu cầu.',
      },
    });
  });

  app.use((error: unknown, request: Request, response: Response, next: NextFunction) => {
    // Express identifies error middleware by its four arguments.
    void next;
    const apiPath = request.path;
    if (error instanceof CatalogError) {
      sendCatalogError(response, error);
      return;
    }

    if (apiPath.startsWith('/api/auth/')) {
      const parserError =
        typeof error === 'object' &&
        error !== null &&
        'type' in error &&
        error.type === 'entity.parse.failed';
      response.status(parserError ? 400 : 503).json({
        error: {
          code: parserError ? 'INVALID_INPUT' : 'AUTH_UNAVAILABLE',
          message: parserError
            ? 'Dữ liệu yêu cầu không hợp lệ.'
            : 'Dịch vụ tài khoản hiện chưa sẵn sàng. Vui lòng thử lại sau.',
        },
      });
      return;
    }

    if (apiPath === '/api/cart' || apiPath.startsWith('/api/cart/')) {
      const parserError =
        typeof error === 'object' &&
        error !== null &&
        'type' in error &&
        error.type === 'entity.parse.failed';
      response.status(parserError ? 400 : 503).json({
        error: {
          code: parserError ? 'CART_INVALID_INPUT' : 'CART_UNAVAILABLE',
          message: parserError
            ? 'Thông tin giỏ hàng không hợp lệ.'
            : 'Giỏ hàng hiện chưa sẵn sàng. Vui lòng thử lại sau.',
        },
      });
      return;
    }

    response.status(400).json({
      error: {
        code: 'REQUEST_INVALID',
        message: 'Yêu cầu không hợp lệ hoặc không thể xử lý.',
      },
    });
  });

  return app;
}

const app = createApp();
export default app;
