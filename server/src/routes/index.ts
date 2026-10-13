import { Router } from 'express';
import demoRouter from './demo.js';
import healthRouter from './health.js';

export const apiRouter = Router();

apiRouter.use(healthRouter);
apiRouter.use(demoRouter);
