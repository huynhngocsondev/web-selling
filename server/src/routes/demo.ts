import { Router } from 'express';

const demoRouter = Router();

demoRouter.get('/demo', (_request, response) => {
  response.status(200).json({
    message: 'Backend API sẵn sàng.',
    checkedAt: new Date().toISOString(),
  });
});

export default demoRouter;
