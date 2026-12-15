import { Router } from 'express';
import { denyForbidden, hasCurrentRole, requireAuth, requireRole } from '../auth/authorization.js';
import { sendInventoryError } from '../inventory/inventory-errors.js';
import { readBusinessReport, readMissingCostOrders } from '../reports/business-report-service.js';

const adminReportsRouter = Router();
adminReportsRouter.use(requireAuth, requireRole('ADMIN'));
adminReportsRouter.get('/business', async (request, response) => {
  try {
    const data = await readBusinessReport(request.query);
    if (!(await hasCurrentRole(request, 'ADMIN'))) {
      denyForbidden(response);
      return;
    }
    response.status(200).json(data);
  } catch (error) {
    sendInventoryError(response, error);
  }
});
adminReportsRouter.get('/business/missing-cost', async (request, response) => {
  try {
    const data = await readMissingCostOrders(request.query);
    if (!(await hasCurrentRole(request, 'ADMIN'))) {
      denyForbidden(response);
      return;
    }
    response.status(200).json(data);
  } catch (error) {
    sendInventoryError(response, error);
  }
});
export default adminReportsRouter;
