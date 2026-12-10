import { Router } from 'express';
import {
  createStaffAccount,
  listManagedAccounts,
  setManagedAccountStatus,
} from '../auth/admin-account-service.js';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { toAccountDto } from '../auth/account-dto.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendAuthError } from '../auth/errors.js';
import { requireAuthIndexes } from '../auth/readiness.js';

const adminUsersRouter = Router();

adminUsersRouter.use(requireAuthIndexes, requireAuth, requireRole('ADMIN'));

adminUsersRouter.post('/staff', requireCsrf, async (request, response) => {
  try {
    const staff = await createStaffAccount(request.body);
    response.status(201).json({ user: toAccountDto(staff) });
  } catch (error) {
    sendAuthError(response, error);
  }
});

adminUsersRouter.get('/accounts', async (request, response) => {
  try {
    const result = await listManagedAccounts({
      role: request.query.role,
      isActive: request.query.isActive,
      q: request.query.q,
      page: request.query.page,
      limit: request.query.limit,
    });
    response.status(200).json({
      accounts: result.accounts.map((account) => toAccountDto(account, { includeStatus: true })),
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    });
  } catch (error) {
    sendAuthError(response, error);
  }
});

adminUsersRouter.patch('/accounts/:userId/status', requireCsrf, async (request, response) => {
  try {
    const userId = request.params.userId;
    if (typeof userId !== 'string') {
      response.status(404).json({
        error: { code: 'ACCOUNT_NOT_FOUND', message: 'Không tìm thấy tài khoản.' },
      });
      return;
    }
    const account = await setManagedAccountStatus(userId, request.body);
    response.status(200).json({
      account: toAccountDto(account, { includeStatus: true }),
    });
  } catch (error) {
    sendAuthError(response, error);
  }
});

export default adminUsersRouter;
