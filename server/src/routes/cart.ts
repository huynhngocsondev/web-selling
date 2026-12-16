import { Router, type RequestHandler } from 'express';
import { requireAuth } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { config } from '../config.js';
import { CartError, cartUnavailable, sendCartError } from '../cart/cart-errors.js';
import { cartWriteUnavailable, ensureCartReadiness } from '../cart/readiness.js';
import { clearGuestCartCookie, readGuestCartToken, setGuestCartCookie } from '../cart/guest-cookie.js';
import {
  assertCanIncreaseCartLine,
  deleteGuestCartItem,
  deleteCustomerCartItem,
  getCustomerCart,
  getGuestCart,
  putCustomerCartItems,
  putCustomerCartItem,
  putGuestCartItems,
  putGuestCartItem,
  validateBatchMutationBody,
  validateDeleteBody,
  validateMutationBody,
} from '../cart/cart-service.js';
import { parseCartQuantity, parseCartVariantId } from '../cart/cart-validation.js';

declare module 'express-serve-static-core' {
  interface Request {
    cartOwnerType?: 'GUEST' | 'CUSTOMER';
  }
}

export { guestCartCookieName } from '../cart/guest-cookie.js';

function hasSessionCookie(request: Parameters<RequestHandler>[0]): boolean {
  const encodedName = `${config.sessionCookieName}=`;
  return (request.get('cookie') ?? '').split(';').some((cookie) => cookie.trim().startsWith(encodedName));
}

const resolveCartOwner: RequestHandler = (request, response, next) => {
  const hasAuthCookie = hasSessionCookie(request);
  const hasAuthenticatedSession = Boolean(request.session?.userId);
  const hasUnresolvedSessionCookie = hasAuthCookie && !request.session?.csrfToken && !hasAuthenticatedSession;
  if (!hasAuthenticatedSession && !hasUnresolvedSessionCookie) {
    request.cartOwnerType = 'GUEST';
    next();
    return;
  }

  requireAuth(request, response, () => {
    if (request.authUser?.role !== 'CUSTOMER') {
      response
        .status(403)
        .json({ error: { code: 'FORBIDDEN', message: 'Giỏ hàng chỉ dành cho khách hàng.' } });
      return;
    }
    request.cartOwnerType = 'CUSTOMER';
    next();
  });
};

const requireCartReady: RequestHandler = (_request, response, next) => {
  void ensureCartReadiness().then(() => {
    if (cartWriteUnavailable(true)) {
      sendCartError(response, cartUnavailable());
      return;
    }
    next();
  }, next);
};

function sendGuestCartFailure(response: Parameters<RequestHandler>[1], error: unknown): void {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'GUEST_CART_CONTEXT_STALE'
  ) {
    clearGuestCartCookie(response);
  }
  sendCartError(response, error);
}

const cartRouter = Router();

cartRouter.use(resolveCartOwner, requireCartReady);

// Read-only preview. The write path always validates the actual cart and stock again.
cartRouter.get('/items/:variantId/can-add', async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const variantId = parseCartVariantId(request.params.variantId);
    const quantity = parseCartQuantity(request.query.quantity);
    await assertCanIncreaseCartLine(variantId, 0n, quantity);
    response.json({ allowed: true });
  } catch (error) {
    if (error instanceof CartError && error.status === 409) {
      response.json({ allowed: false });
      return;
    }
    sendCartError(response, error);
  }
});

cartRouter.get('/', async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const result =
      request.cartOwnerType === 'CUSTOMER'
        ? await getCustomerCart(String(request.authUser!._id))
        : await getGuestCart(readGuestCartToken(request));
    if (result.cookie) setGuestCartCookie(response, result.cookie.token, result.cookie.expiresAt);
    response.status(200).json(result.dto);
  } catch (error) {
    sendGuestCartFailure(response, error);
  }
});

cartRouter.put('/items', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const mutation = validateBatchMutationBody(request.body);
    const result =
      request.cartOwnerType === 'CUSTOMER'
        ? await putCustomerCartItems(String(request.authUser!._id), mutation)
        : await putGuestCartItems(readGuestCartToken(request), mutation);
    if (result.cookie) setGuestCartCookie(response, result.cookie.token, result.cookie.expiresAt);
    response.status(200).json(result.dto);
  } catch (error) {
    sendGuestCartFailure(response, error);
  }
});

cartRouter.put('/items/:variantId', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const variantId = parseCartVariantId(request.params.variantId);
    const mutation = validateMutationBody(request.body, variantId);
    const result =
      request.cartOwnerType === 'CUSTOMER'
        ? await putCustomerCartItem(String(request.authUser!._id), mutation)
        : await putGuestCartItem(readGuestCartToken(request), mutation);
    if (result.cookie) setGuestCartCookie(response, result.cookie.token, result.cookie.expiresAt);
    response.status(200).json(result.dto);
  } catch (error) {
    sendGuestCartFailure(response, error);
  }
});

cartRouter.delete('/items/:variantId', requireCsrf, async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const variantId = parseCartVariantId(request.params.variantId);
    const mutation = validateDeleteBody(request.body, variantId);
    const result =
      request.cartOwnerType === 'CUSTOMER'
        ? await deleteCustomerCartItem(String(request.authUser!._id), mutation)
        : await deleteGuestCartItem(readGuestCartToken(request), mutation);
    if (result.cookie) setGuestCartCookie(response, result.cookie.token, result.cookie.expiresAt);
    response.status(200).json(result.dto);
  } catch (error) {
    sendGuestCartFailure(response, error);
  }
});

export default cartRouter;
