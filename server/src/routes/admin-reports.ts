import { Router } from 'express';
import { denyForbidden, hasCurrentRole, requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendInventoryError } from '../inventory/inventory-errors.js';
import { readBusinessReport, readMissingCostOrders } from '../reports/business-report-service.js';
import { classifyReportScope, readOrderReportScope } from '../reports/report-scope-service.js';
import { inventoryInvalid } from '../inventory/inventory-errors.js';
import { decideSaleDeduction, readSaleDeductionDecisions } from '../reports/sales-deduction-decision-service.js';

const adminReportsRouter = Router();
adminReportsRouter.use(requireAuth, requireRole('ADMIN'));
adminReportsRouter.get('/business', async (request, response) => {
  try {
    const data = await readBusinessReport(request.query);
    if (!(await hasCurrentRole(request, 'ADMIN'))) { denyForbidden(response); return; }
    response.status(200).json(data);
  } catch (error) { sendInventoryError(response, error); }
});
adminReportsRouter.get('/business/missing-cost', async (request, response) => {
  try {
    const data = await readMissingCostOrders(request.query);
    if (!(await hasCurrentRole(request, 'ADMIN'))) { denyForbidden(response); return; }
    response.status(200).json(data);
  } catch (error) { sendInventoryError(response, error); }
});
adminReportsRouter.get('/scope-classifications', async (request, response) => {
  try {
    if (typeof request.query.orderId !== 'string') throw inventoryInvalid('Chọn đơn cần đối chiếu nguồn.');
    const data = await readOrderReportScope(request.query.orderId);
    if (!(await hasCurrentRole(request, 'ADMIN'))) { denyForbidden(response); return; }
    response.status(200).json(data);
  } catch (error) { sendInventoryError(response, error); }
});
adminReportsRouter.post('/scope-classifications', requireCsrf, async (request, response) => {
  try {
    const result = await classifyReportScope(String(request.authUser!._id), request.body);
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) { sendInventoryError(response, error); }
});
adminReportsRouter.post('/deduction-decisions', requireCsrf, async (request, response) => {
  try {
    const result = await decideSaleDeduction(String(request.authUser!._id), request.body);
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) { sendInventoryError(response, error); }
});
adminReportsRouter.get('/deduction-decisions', async (request, response) => {
  try {
    const data = await readSaleDeductionDecisions(request.query.orderId);
    if (!(await hasCurrentRole(request, 'ADMIN'))) { denyForbidden(response); return; }
    response.status(200).json(data);
  } catch (error) { sendInventoryError(response, error); }
});
export default adminReportsRouter;
