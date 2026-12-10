import type { Request, Response } from 'express';
import { config } from '../config.js';

export const guestCartCookieName = config.sessionCookieSecure ? '__Host-cart.guest' : 'cart.guest';

export function readGuestCartToken(request: Request): string | undefined {
  const prefix = `${guestCartCookieName}=`;
  const value = (request.get('cookie') ?? '')
    .split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(prefix))
    ?.slice(prefix.length);
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export function setGuestCartCookie(response: Response, token: string, expiresAt: Date): void {
  const maxAgeSeconds = config.guestCartInactivityDays * 86_400;
  const secure = config.sessionCookieSecure ? '; Secure' : '';
  response.append(
    'Set-Cookie',
    `${guestCartCookieName}=${encodeURIComponent(token)}; Path=/; Expires=${expiresAt.toUTCString()}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Strict${secure}`,
  );
}

export function clearGuestCartCookie(response: Response): void {
  response.clearCookie(guestCartCookieName, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.sessionCookieSecure,
    path: '/',
  });
}
