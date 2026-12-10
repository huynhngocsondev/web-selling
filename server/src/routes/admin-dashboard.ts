import { Router } from 'express';
import { denyForbidden, hasCurrentRole, requireAuth, requireRole } from '../auth/authorization.js';
import { sendInventoryError } from '../inventory/inventory-errors.js';
import { readAdminDashboard } from '../services/admin-dashboard-service.js';

const adminDashboardRouter = Router();
adminDashboardRouter.use(requireAuth, requireRole('ADMIN'));

adminDashboardRouter.get('/', async (request, response) => {
  try {
    const data = await readAdminDashboard(request.query as Record<string, unknown>);
    if (!(await hasCurrentRole(request, 'ADMIN'))) {
      denyForbidden(response);
      return;
    }
    response.status(200).json(data);
  } catch (error) {
    sendInventoryError(response, error);
  }
});

export default adminDashboardRouter;
