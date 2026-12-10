import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { authenticateCustomer, registerCustomer } from '../auth/account-service.js';
import { toAccountDto } from '../auth/account-dto.js';
import { ensureCsrfToken, requireCsrf } from '../auth/csrf.js';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { sendAuthError } from '../auth/errors.js';
import { changeOwnPassword } from '../auth/change-password.js';
import {
  getCustomerDefaultShippingAddress,
  saveCustomerDefaultShippingAddress,
} from '../auth/customer-default-address.js';
import { loginRateLimiter, passwordChangeRateLimiter, registerRateLimiter } from '../auth/rate-limit.js';
import { requireAuthIndexes } from '../auth/readiness.js';
import { clearSessionCookie, destroySession, establishAuthenticatedSession } from '../auth/session.js';
import { mergeGuestCartIntoCustomer } from '../cart/cart-service.js';
import { sendCartError } from '../cart/cart-errors.js';
import { clearGuestCartCookie, readGuestCartToken } from '../cart/guest-cookie.js';

const authRouter = Router();

authRouter.use(requireAuthIndexes);

authRouter.get('/csrf', (request, response, next) => {
  const csrfToken = ensureCsrfToken(request);
  request.session.save((error) => {
    if (error) {
      next(error);
      return;
    }

    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json({ csrfToken });
  });
});

authRouter.post('/register', registerRateLimiter, requireCsrf, async (request, response) => {
  try {
    const user = await registerCustomer(request.body);
    response.status(201).json({ user: toAccountDto(user) });
  } catch (error) {
    sendAuthError(response, error);
  }
});

authRouter.post('/login', loginRateLimiter, requireCsrf, async (request, response) => {
  const beganWithAuthenticatedSession = Boolean(request.session?.userId);
  const guestToken = readGuestCartToken(request);
  try {
    const user = await authenticateCustomer(request.body);
    const csrfToken = randomBytes(32).toString('base64url');
    await establishAuthenticatedSession(request, String(user._id), user.authVersion, csrfToken);
    try {
      if (user.role === 'CUSTOMER' && !beganWithAuthenticatedSession) {
        await mergeGuestCartIntoCustomer(String(user._id), guestToken);
      }
      if (guestToken) clearGuestCartCookie(response);
    } catch (error) {
      await destroySession(request).catch(() => undefined);
      clearSessionCookie(response);
      sendCartError(response, error);
      return;
    }
    response.status(200).json({ user: toAccountDto(user), csrfToken });
  } catch (error) {
    sendAuthError(response, error);
  }
});

authRouter.get('/me', requireAuth, (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.status(200).json({ user: toAccountDto(request.authUser!) });
});

authRouter.post(
  '/change-password',
  requireAuth,
  requireCsrf,
  passwordChangeRateLimiter,
  async (request, response) => {
    try {
      const authUser = request.authUser!;
      const nextAuthVersion = await changeOwnPassword(authUser, request.body);
      request.session.authVersion = nextAuthVersion;
      request.session.save((error) => {
        response.setHeader('Cache-Control', 'no-store');
        if (error) {
          clearSessionCookie(response);
          response.status(503).json({
            error: {
              code: 'SESSION_REFRESH_FAILED',
              message: 'Mật khẩu đã đổi nhưng phiên hiện tại không thể tiếp tục. Vui lòng đăng nhập lại.',
            },
          });
          return;
        }

        response.status(200).json({ changed: true });
      });
    } catch (error) {
      sendAuthError(response, error);
    }
  },
);

authRouter.get(
  '/customer/default-shipping-address',
  requireAuth,
  requireRole('CUSTOMER'),
  (request, response) => {
    try {
      response.setHeader('Cache-Control', 'no-store');
      response.status(200).json({ address: getCustomerDefaultShippingAddress(request.authUser!) });
    } catch (error) {
      sendAuthError(response, error);
    }
  },
);

authRouter.put(
  '/customer/default-shipping-address',
  requireAuth,
  requireRole('CUSTOMER'),
  requireCsrf,
  async (request, response) => {
    try {
      const address = await saveCustomerDefaultShippingAddress(request.authUser!, request.body);
      response.setHeader('Cache-Control', 'no-store');
      response.status(200).json({ address });
    } catch (error) {
      sendAuthError(response, error);
    }
  },
);

authRouter.post('/logout', requireCsrf, async (request, response) => {
  try {
    await destroySession(request);
    clearSessionCookie(response);
    response.status(204).end();
  } catch (error) {
    sendAuthError(response, error);
  }
});

export default authRouter;
