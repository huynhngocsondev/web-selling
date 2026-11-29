import express, { type NextFunction, type Request, type Response } from 'express';
import { sessionMiddleware } from './auth/session.js';
import { CatalogError, sendCatalogError } from './catalog/errors.js';
import { config } from './config.js';
import { ensureAuthServicesReady } from './runtime-readiness.js';
import { apiRouter } from './routes/index.js';

export function createApp(clientOrigin = config.clientOrigin) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.VERCEL) {
    app.set('trust proxy', 1);
  }

  app.use((request, response, next) => {
    if (request.method === 'POST' && request.path === '/api/payments/momo/ipn') {
      response.locals.momoIpnReceivedAt = new Date();
    }
    const origin = request.get('origin');

    if (origin === clientOrigin) {
      response.setHeader('Access-Control-Allow-Origin', clientOrigin);
      response.setHeader('Vary', 'Origin');
      response.setHeader('Access-Control-Allow-Credentials', 'true');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
    }

    if (request.method === 'OPTIONS') {
      if (origin !== clientOrigin) {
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
  app.use('/api', (request, response, next) => {
    void ensureAuthServicesReady().then(() => next(), next);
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

  app.use(
    (
      error: unknown,
      request: Request,
      response: Response,
      _next: NextFunction,
    ) => {
      const apiPath = request.path;
      if (error instanceof CatalogError) {
        sendCatalogError(response, error);
        return;
      }

      if (apiPath.startsWith('/api/auth/')) {
        const parserError = typeof error === 'object' && error !== null &&
          'type' in error && error.type === 'entity.parse.failed';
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
        const parserError = typeof error === 'object' && error !== null &&
          'type' in error && error.type === 'entity.parse.failed';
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
    },
  );

  return app;
}

const app = createApp();
export default app;
