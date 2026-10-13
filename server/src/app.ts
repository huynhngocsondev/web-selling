import express, { type NextFunction, type Request, type Response } from 'express';
import { apiRouter } from './routes/index.js';

export function createApp(clientOrigin: string) {
  const app = express();

  app.use((request, response, next) => {
    const origin = request.get('origin');

    if (origin === clientOrigin) {
      response.setHeader('Access-Control-Allow-Origin', clientOrigin);
      response.setHeader('Vary', 'Origin');
      response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

  app.use(express.json({ limit: '32kb' }));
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
      _error: unknown,
      _request: Request,
      response: Response,
      _next: NextFunction,
    ) => {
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
