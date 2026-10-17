import type { NextFunction, Request, Response } from 'express';
import { isSessionReady } from './session.js';
import User from '../models/User.js';
import { config } from '../config.js';

let authIndexesReady = false;
let indexInitialization: Promise<boolean> | undefined;

export function initializeAuthIndexes(): Promise<boolean> {
  if (authIndexesReady) return Promise.resolve(true);
  if (indexInitialization) return indexInitialization;

  indexInitialization = User.init().then(
    () => {
      authIndexesReady = true;
      return true;
    },
    () => {
      // Keep auth writes closed if the database cannot enforce the schema indexes.
      authIndexesReady = false;
      indexInitialization = undefined;
      return false;
    },
  );

  return indexInitialization;
}

export function areAuthIndexesReady(): boolean {
  return authIndexesReady;
}

export function requireAuthIndexes(
  _request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (!authIndexesReady) {
    response.status(503).json({
      error: {
        code: 'AUTH_UNAVAILABLE',
        message: 'Dịch vụ tài khoản hiện chưa sẵn sàng. Vui lòng thử lại sau.',
      },
    });
    return;
  }

  if (!isSessionReady()) {
    const configurationMissing = !config.sessionConfigurationReady;
    response.status(503).json({
      error: {
        code: configurationMissing ? 'AUTH_CONFIGURATION_REQUIRED' : 'AUTH_UNAVAILABLE',
        message: configurationMissing
          ? 'Backend chưa có hai session secret độc lập. Chạy npm run setup:auth --workspace=server rồi khởi động lại backend.'
          : 'Kho session hiện chưa sẵn sàng. Kiểm tra kết nối MongoDB rồi thử lại.',
      },
    });
    return;
  }

  next();
}
