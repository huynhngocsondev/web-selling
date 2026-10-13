import { Router } from 'express';
import { checkDatabaseReadiness } from '../database.js';

const healthRouter = Router();

healthRouter.get('/health', (_request, response) => {
  response.status(200).json({
    service: 'api',
    status: 'ok',
    checkedAt: new Date().toISOString(),
  });
});

healthRouter.get('/health/database', async (_request, response) => {
  const readiness = await checkDatabaseReadiness();
  const statusCode = readiness.status === 'connected' ? 200 : 503;
  response.status(statusCode).json(readiness);
});

export default healthRouter;
