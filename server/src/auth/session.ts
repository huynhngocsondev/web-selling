import { createHash } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import MongoStore, { createWebCryptoAdapter } from 'connect-mongo';
import { config } from '../config.js';

const ABSOLUTE_SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
let sessionHandler: RequestHandler | undefined;
let sessionStore: MongoStore | undefined;
let initializing: Promise<boolean> | undefined;

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    authVersion?: number;
    csrfToken?: string;
    absoluteExpiresAt?: number;
  }
}

export function initializeSession(): Promise<boolean> {
  if (sessionHandler) return Promise.resolve(true);
  if (initializing) return initializing;
  if (
    !config.sessionConfigurationReady ||
    !config.sessionSecret ||
    !config.sessionStoreEncryptionKey ||
    mongoose.connection.readyState !== 1
  ) {
    return Promise.resolve(false);
  }

  initializing = (async () => {
    try {
      const store = MongoStore.create({
        client: mongoose.connection.getClient(),
        collectionName: 'sessions',
        ttl: ABSOLUTE_SESSION_LIFETIME_MS / 1000,
        autoRemove: 'native',
        transformId: (sessionId) => createHash('sha256').update(sessionId).digest('hex'),
        cryptoAdapter: createWebCryptoAdapter({
          secret: config.sessionStoreEncryptionKey!,
        }),
      });
      await store.collectionP;
      sessionStore = store;
      sessionHandler = session({
        name: config.sessionCookieName,
        secret: config.sessionSecret!,
        store,
        resave: false,
        saveUninitialized: false,
        rolling: false,
        cookie: {
          httpOnly: true,
          sameSite: 'strict',
          secure: config.sessionCookieSecure,
          path: '/',
          maxAge: ABSOLUTE_SESSION_LIFETIME_MS,
        },
      });
      return true;
    } catch {
      sessionHandler = undefined;
      sessionStore = undefined;
      return false;
    } finally {
      initializing = undefined;
    }
  })();

  return initializing;
}

export function isSessionReady(): boolean {
  return sessionHandler !== undefined;
}

export function establishAuthenticatedSession(
  request: Request,
  userId: string,
  authVersion: number,
  csrfToken: string,
  now = Date.now(),
): Promise<number> {
  const absoluteExpiresAt = now + ABSOLUTE_SESSION_LIFETIME_MS;

  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => {
      if (error) {
        reject(error);
        return;
      }

      request.session.userId = userId;
      request.session.authVersion = authVersion;
      request.session.csrfToken = csrfToken;
      request.session.absoluteExpiresAt = absoluteExpiresAt;
      request.session.cookie.expires = new Date(absoluteExpiresAt);
      request.session.save((saveError) => {
        if (saveError) reject(saveError);
        else resolve(absoluteExpiresAt);
      });
    });
  });
}

export function destroySession(request: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!request.session) {
      resolve();
      return;
    }

    request.session.destroy((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

export function clearSessionCookie(response: Response): void {
  response.clearCookie(config.sessionCookieName, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.sessionCookieSecure,
    path: '/',
  });
}

export const sessionMiddleware: RequestHandler = (request, response, next) => {
  if (!sessionHandler) {
    next();
    return;
  }

  sessionHandler(request, response, next);
};

export async function closeSessionStore(): Promise<void> {
  sessionHandler = undefined;
  sessionStore = undefined;
}

export const absoluteSessionLifetimeMs = ABSOLUTE_SESSION_LIFETIME_MS;
