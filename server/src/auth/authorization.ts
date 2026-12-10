import type { RequestHandler } from 'express';
import { config } from '../config.js';
import User, { type UserDocument, type UserRole } from '../models/User.js';
import { clearSessionCookie, destroySession } from './session.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: UserDocument;
    }
  }
}

function authenticationRequired(
  response: Parameters<RequestHandler>[1],
  code = 'AUTHENTICATION_REQUIRED',
  message = 'Vui lòng đăng nhập để tiếp tục.',
): void {
  response.status(401).json({
    error: {
      code,
      message,
    },
  });
}

export function isSessionExpired(absoluteExpiresAt: number | undefined, now = Date.now()): boolean {
  return (
    typeof absoluteExpiresAt !== 'number' || !Number.isFinite(absoluteExpiresAt) || now >= absoluteExpiresAt
  );
}

async function rejectStaleSession(
  request: Parameters<RequestHandler>[0],
  response: Parameters<RequestHandler>[1],
  expiredOrUnavailable = false,
): Promise<void> {
  await destroySession(request).catch(() => undefined);
  clearSessionCookie(response);
  authenticationRequired(
    response,
    expiredOrUnavailable ? 'ACCOUNT_UNAVAILABLE' : 'AUTHENTICATION_REQUIRED',
    expiredOrUnavailable
      ? 'Phiên đã hết hạn hoặc tài khoản không còn hoạt động. Vui lòng đăng nhập lại.'
      : 'Vui lòng đăng nhập để tiếp tục.',
  );
}

export const requireAuth: RequestHandler = async (request, response, next) => {
  const sessionData = request.session;
  if (!sessionData?.userId || typeof sessionData.authVersion !== 'number') {
    await rejectStaleSession(request, response);
    return;
  }

  if (isSessionExpired(sessionData.absoluteExpiresAt)) {
    await rejectStaleSession(request, response, true);
    return;
  }

  try {
    const user = await User.findById(sessionData.userId).select('+authVersion');
    if (!user || !user.isActive || user.authVersion !== sessionData.authVersion) {
      await rejectStaleSession(request, response, true);
      return;
    }

    request.authUser = user;
    next();
  } catch {
    response.status(503).json({
      error: {
        code: 'AUTH_UNAVAILABLE',
        message: 'Dịch vụ tài khoản hiện chưa sẵn sàng. Vui lòng thử lại sau.',
      },
    });
  }
};

/**
 * Re-check the persisted role after an async read. `requireRole` only sees the
 * user loaded at request start; a role change or deactivation during a database
 * call must not let the response serialize ADMIN-only cost fields.
 */
export async function hasCurrentRole(
  request: Parameters<RequestHandler>[0],
  ...allowedRoles: UserRole[]
): Promise<boolean> {
  const cached = request.authUser;
  if (!cached) return false;
  const current = await User.findById(cached._id).select('role isActive authVersion').exec();
  return Boolean(
    current &&
    current.isActive &&
    allowedRoles.includes(current.role) &&
    current.authVersion === request.session?.authVersion,
  );
}

export function denyForbidden(response: Parameters<RequestHandler>[1]): void {
  response.status(403).json({
    error: {
      code: 'FORBIDDEN',
      message: 'Bạn không có quyền thực hiện thao tác này.',
    },
  });
}

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (request, response, next) => {
    if (!request.authUser) {
      authenticationRequired(response);
      return;
    }

    if (!allowedRoles.includes(request.authUser.role)) {
      response.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Bạn không có quyền thực hiện thao tác này.',
        },
      });
      return;
    }

    next();
  };
}

export function getSessionCookieName(): string {
  return config.sessionCookieName;
}
