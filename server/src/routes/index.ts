import { Router } from 'express';
import adminUsersRouter from './admin-users.js';
import authRouter from './auth.js';
import demoRouter from './demo.js';
import healthRouter from './health.js';

export const apiRouter = Router();

apiRouter.use(healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/auth/admin', adminUsersRouter);
apiRouter.use(demoRouter);
