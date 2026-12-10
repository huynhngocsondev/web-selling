import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import {
  cancelIssue,
  cancelReceipt,
  createIssue,
  createReceipt,
  getIssue,
  getReceipt,
  listInventoryBalances,
  listInventoryMovements,
  listIssues,
  listReceipts,
  postIssue,
  postReceipt,
  updateIssue,
  updateReceipt,
} from '../inventory/inventory-service.js';
import { inventoryInvalid, sendInventoryError } from '../inventory/inventory-errors.js';
import { listReturnHandlingQueue, handleReturnedGoods } from '../inventory/return-handling-service.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';

const staffInventoryRouter = Router();
staffInventoryRouter.use(requireAuth, requireRole('STAFF'));

staffInventoryRouter.get('/return-handling', async (_request, response) => {
  try {
    response.status(200).json(await listReturnHandlingQueue());
  } catch (error) {
    sendCheckoutError(response, error);
  }
});
staffInventoryRouter.post('/return-handling/:requestId', requireCsrf, async (request, response) => {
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

staffInventoryRouter.get('/balances', async (request, response) => {
  try {
    response.status(200).json(await listInventoryBalances(request.query));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

staffInventoryRouter.get('/movements', async (request, response) => {
  try {
    response.status(200).json(await listInventoryMovements(request.query));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

staffInventoryRouter.get('/receipts', async (request, response) => {
  try {
    response
      .status(200)
      .json(await listReceipts(request.query, { id: request.authUser!._id, role: request.authUser!.role }));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

staffInventoryRouter.get('/issues', async (request, response) => {
  try {
    response
      .status(200)
      .json(await listIssues(request.query, { id: request.authUser!._id, role: request.authUser!.role }));
  } catch (error) {
    sendInventoryError(response, error);
  }
});

staffInventoryRouter.get('/issues/:issueId', async (request, response) => {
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

staffInventoryRouter.post('/issues', requireCsrf, async (request, response) => {
  try {
    response.status(201).json({
      voucher: await createIssue(request.body, { id: request.authUser!._id, role: request.authUser!.role }),
    });
  } catch (error) {
    sendInventoryError(response, error);
  }
});

staffInventoryRouter.patch('/issues/:issueId', requireCsrf, async (request, response) => {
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

staffInventoryRouter.post('/issues/:issueId/post', requireCsrf, async (request, response) => {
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

staffInventoryRouter.post('/issues/:issueId/cancel', requireCsrf, async (request, response) => {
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

staffInventoryRouter.get('/receipts/:receiptId', async (request, response) => {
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

staffInventoryRouter.post('/receipts', requireCsrf, async (request, response) => {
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

staffInventoryRouter.patch('/receipts/:receiptId', requireCsrf, async (request, response) => {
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

staffInventoryRouter.post('/receipts/:receiptId/post', requireCsrf, async (request, response) => {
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

staffInventoryRouter.post('/receipts/:receiptId/cancel', requireCsrf, async (request, response) => {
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

export default staffInventoryRouter;
