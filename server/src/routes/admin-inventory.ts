import { Router } from 'express';
import { denyForbidden, hasCurrentRole, requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import {
  cancelOpeningBalance,
  cancelAdjustment,
  cancelIssue,
  cancelReceipt,
  createIssue,
  createReceipt,
  createOpeningBalance,
  createAdjustment,
  getAdjustment,
  getReceipt,
  getOpeningBalance,
  getIssue,
  listReceipts,
  listIssues,
  listInventoryBalances,
  listInventoryMovements,
  listOpeningBalances,
  listAdjustments,
  postOpeningBalance,
  postAdjustment,
  postReceipt,
  postIssue,
  updateReceipt,
  updateIssue,
  updateOpeningBalance,
  updateAdjustment,
  approveReceiptPrice,
} from '../inventory/inventory-service.js';
import { inventoryInvalid, sendInventoryError } from '../inventory/inventory-errors.js';
import { listReturnHandlingQueue, handleReturnedGoods } from '../inventory/return-handling-service.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import { costStockTransitionStaged } from '../inventory/cost-stock-transition.js';
import { listCostBalances, listCostValuations } from '../inventory/cost-read-service.js';
import { declareCurrentCost } from '../inventory/cost-valuation-service.js';
import { inventoryUnavailable } from '../inventory/inventory-errors.js';
import { listInTransitOrders, readOrderInTransit } from '../inventory/in-transit-read-service.js';

const adminInventoryRouter = Router();
adminInventoryRouter.use(requireAuth, requireRole('ADMIN'));

adminInventoryRouter.get('/cost-balances', async (request, response) => {
  try {
    const data = await listCostBalances(request.query);
    if (!(await hasCurrentRole(request, 'ADMIN'))) {
      denyForbidden(response);
      return;
    }
    response.status(200).json(data);
  } catch (error) {
    sendInventoryError(response, error);
  }
});
adminInventoryRouter.get('/cost-valuations', async (request, response) => {
  try {
    const data = await listCostValuations(request.query);
    if (!(await hasCurrentRole(request, 'ADMIN'))) {
      denyForbidden(response);
      return;
    }
    response.status(200).json(data);
  } catch (error) {
    sendInventoryError(response, error);
  }
});
adminInventoryRouter.post('/cost-valuations', requireCsrf, async (request, response) => {
  try {
    if (!costStockTransitionStaged())
      throw inventoryUnavailable('Khai báo giá vốn chưa được mở trên dữ liệu ứng dụng.');
    const result = await declareCurrentCost(String(request.authUser!._id), request.body);
    if (!(await hasCurrentRole(request, 'ADMIN'))) {
      denyForbidden(response);
      return;
    }
    response.status(result.idempotent ? 200 : 201).json(result);
  } catch (error) {
    sendInventoryError(response, error);
  }
});
adminInventoryRouter.get('/in-transit', async (request, response) => {
  try {
    const data =
      typeof request.query.orderId === 'string'
        ? await readOrderInTransit(String(request.authUser!._id), request.query.orderId)
        : await listInTransitOrders(String(request.authUser!._id), request.query);
    if (!(await hasCurrentRole(request, 'ADMIN'))) {
      denyForbidden(response);
      return;
    }
    response.status(200).json(data);
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/return-handling', async (_request, response) => {
  try {
    response.status(200).json(await listReturnHandlingQueue());
  } catch (error) {
    sendCheckoutError(response, error);
  }
});
adminInventoryRouter.post('/return-handling/:requestId', requireCsrf, async (request, response) => {
  try {
    const requestId = request.params.requestId;
    if (typeof requestId !== 'string') throw inventoryInvalid('Yêu cầu kho không hợp lệ.');
    response.status(200).json({
      handling: await handleReturnedGoods(
        { id: request.authUser!._id, role: request.authUser!.role },
        requestId,
        request.body,
      ),
    });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminInventoryRouter.get('/balances', async (request, response) => {
  try {
    response.status(200).json(await listInventoryBalances(request.query));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/movements', async (request, response) => {
  try {
    response.status(200).json(await listInventoryMovements(request.query));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/receipts', async (request, response) => {
  try {
    response
      .status(200)
      .json(await listReceipts(request.query, { id: request.authUser!._id, role: request.authUser!.role }));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/issues', async (request, response) => {
  try {
    response
      .status(200)
      .json(await listIssues(request.query, { id: request.authUser!._id, role: request.authUser!.role }));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/issues/:issueId', async (request, response) => {
  try {
    const issueId = request.params.issueId;
    if (typeof issueId !== 'string') throw inventoryInvalid('Phiếu xuất không hợp lệ.');
    response.status(200).json({
      voucher: await getIssue(issueId, { id: request.authUser!._id, role: request.authUser!.role }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/issues', requireCsrf, async (request, response) => {
  try {
    response.status(201).json({
      voucher: await createIssue(request.body, { id: request.authUser!._id, role: request.authUser!.role }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.patch('/issues/:issueId', requireCsrf, async (request, response) => {
  try {
    const issueId = request.params.issueId;
    if (typeof issueId !== 'string') throw inventoryInvalid('Phiếu xuất không hợp lệ.');
    response.status(200).json({
      voucher: await updateIssue(issueId, request.body, {
        id: request.authUser!._id,
        role: request.authUser!.role,
      }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/issues/:issueId/post', requireCsrf, async (request, response) => {
  try {
    const issueId = request.params.issueId;
    if (typeof issueId !== 'string') throw inventoryInvalid('Phiếu xuất không hợp lệ.');
    response.status(200).json({
      voucher: await postIssue(issueId, { id: request.authUser!._id, role: request.authUser!.role }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/issues/:issueId/cancel', requireCsrf, async (request, response) => {
  try {
    const issueId = request.params.issueId;
    if (typeof issueId !== 'string') throw inventoryInvalid('Phiếu xuất không hợp lệ.');
    const payload = request.body as Record<string, unknown> | undefined;
    response.status(200).json({
      voucher: await cancelIssue(
        issueId,
        { id: request.authUser!._id, role: request.authUser!.role },
        payload?.reason,
        payload?.version,
      ),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/receipts/:receiptId', async (request, response) => {
  try {
    const receiptId = request.params.receiptId;
    if (typeof receiptId !== 'string') throw inventoryInvalid('Phiếu nhập không hợp lệ.');
    response.status(200).json({
      voucher: await getReceipt(receiptId, { id: request.authUser!._id, role: request.authUser!.role }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/receipts', requireCsrf, async (request, response) => {
  try {
    response.status(201).json({
      voucher: await createReceipt(request.body, {
        id: request.authUser!._id,
        role: request.authUser!.role,
      }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.patch('/receipts/:receiptId', requireCsrf, async (request, response) => {
  try {
    const receiptId = request.params.receiptId;
    if (typeof receiptId !== 'string') throw inventoryInvalid('Phiếu nhập không hợp lệ.');
    response.status(200).json({
      voucher: await updateReceipt(receiptId, request.body, {
        id: request.authUser!._id,
        role: request.authUser!.role,
      }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/receipts/:receiptId/approve-price', requireCsrf, async (request, response) => {
  try {
    const receiptId = request.params.receiptId;
    if (typeof receiptId !== 'string') throw inventoryInvalid('Phiếu mua không hợp lệ.');
    response.status(200).json({
      voucher: await approveReceiptPrice(receiptId, request.body, {
        id: request.authUser!._id,
        role: request.authUser!.role,
      }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/receipts/:receiptId/post', requireCsrf, async (request, response) => {
  try {
    const receiptId = request.params.receiptId;
    if (typeof receiptId !== 'string') throw inventoryInvalid('Phiếu nhập không hợp lệ.');
    response.status(200).json({
      voucher: await postReceipt(receiptId, { id: request.authUser!._id, role: request.authUser!.role }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/receipts/:receiptId/cancel', requireCsrf, async (request, response) => {
  try {
    const receiptId = request.params.receiptId;
    if (typeof receiptId !== 'string') throw inventoryInvalid('Phiếu nhập không hợp lệ.');
    const payload = request.body as Record<string, unknown> | undefined;
    response.status(200).json({
      voucher: await cancelReceipt(
        receiptId,
        { id: request.authUser!._id, role: request.authUser!.role },
        payload?.reason,
        payload?.version,
      ),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/opening-balances', async (request, response) => {
  try {
    response.status(200).json(await listOpeningBalances(request.query));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/opening-balances/:voucherId', async (request, response) => {
  try {
    const voucherId = request.params.voucherId;
    if (typeof voucherId !== 'string') throw inventoryInvalid('Phiếu tồn đầu kỳ không hợp lệ.');
    response.status(200).json({ voucher: await getOpeningBalance(voucherId) });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/opening-balances', requireCsrf, async (request, response) => {
  try {
    const user = request.authUser!;
    response
      .status(201)
      .json({ voucher: await createOpeningBalance(request.body, { id: user._id, role: user.role }) });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.patch('/opening-balances/:voucherId', requireCsrf, async (request, response) => {
  try {
    const voucherId = request.params.voucherId;
    if (typeof voucherId !== 'string') throw inventoryInvalid('Phiếu tồn đầu kỳ không hợp lệ.');
    const user = request.authUser!;
    response.status(200).json({
      voucher: await updateOpeningBalance(voucherId, request.body, { id: user._id, role: user.role }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/opening-balances/:voucherId/post', requireCsrf, async (request, response) => {
  try {
    const voucherId = request.params.voucherId;
    if (typeof voucherId !== 'string') throw inventoryInvalid('Phiếu tồn đầu kỳ không hợp lệ.');
    const user = request.authUser!;
    response
      .status(200)
      .json({ voucher: await postOpeningBalance(voucherId, { id: user._id, role: user.role }) });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/opening-balances/:voucherId/cancel', requireCsrf, async (request, response) => {
  try {
    const voucherId = request.params.voucherId;
    if (typeof voucherId !== 'string') throw inventoryInvalid('Phiếu tồn đầu kỳ không hợp lệ.');
    const user = request.authUser!;
    const payload = request.body as Record<string, unknown> | undefined;
    response.status(200).json({
      voucher: await cancelOpeningBalance(
        voucherId,
        { id: user._id, role: user.role },
        payload?.reason,
        payload?.version,
      ),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/adjustments', async (request, response) => {
  try {
    response.status(200).json(await listAdjustments(request.query));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.get('/adjustments/:adjustmentId', async (request, response) => {
  try {
    const adjustmentId = request.params.adjustmentId;
    if (typeof adjustmentId !== 'string') throw inventoryInvalid('Phiếu điều chỉnh không hợp lệ.');
    response.status(200).json({ adjustment: await getAdjustment(adjustmentId) });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/adjustments', requireCsrf, async (request, response) => {
  try {
    const user = request.authUser!;
    response
      .status(201)
      .json({ adjustment: await createAdjustment(request.body, { id: user._id, role: user.role }) });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.patch('/adjustments/:adjustmentId', requireCsrf, async (request, response) => {
  try {
    const adjustmentId = request.params.adjustmentId;
    if (typeof adjustmentId !== 'string') throw inventoryInvalid('Phiếu điều chỉnh không hợp lệ.');
    const user = request.authUser!;
    response.status(200).json({
      adjustment: await updateAdjustment(adjustmentId, request.body, { id: user._id, role: user.role }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/adjustments/:adjustmentId/post', requireCsrf, async (request, response) => {
  try {
    const adjustmentId = request.params.adjustmentId;
    if (typeof adjustmentId !== 'string') throw inventoryInvalid('Phiếu điều chỉnh không hợp lệ.');
    const user = request.authUser!;
    response
      .status(200)
      .json({ adjustment: await postAdjustment(adjustmentId, { id: user._id, role: user.role }) });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

adminInventoryRouter.post('/adjustments/:adjustmentId/cancel', requireCsrf, async (request, response) => {
  try {
    const adjustmentId = request.params.adjustmentId;
    if (typeof adjustmentId !== 'string') throw inventoryInvalid('Phiếu điều chỉnh không hợp lệ.');
    const user = request.authUser!;
    const payload = request.body as Record<string, unknown> | undefined;
    response.status(200).json({
      adjustment: await cancelAdjustment(
        adjustmentId,
        { id: user._id, role: user.role },
        payload?.reason,
        payload?.version,
      ),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

export default adminInventoryRouter;
