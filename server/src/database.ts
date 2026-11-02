import mongoose from 'mongoose';
import { config } from './config.js';

export type DatabaseStatus =
  | 'connected'
  | 'connecting'
  | 'not_configured'
  | 'configuration_invalid'
  | 'unavailable';

export type DatabaseErrorCode =
  | 'DATABASE_NOT_CONFIGURED'
  | 'DATABASE_CONFIGURATION_INVALID'
  | 'DATABASE_CONNECTING'
  | 'DATABASE_UNAVAILABLE';

export interface DatabaseReadiness {
  service: 'database';
  status: DatabaseStatus;
  checkedAt: string;
  error?: {
    code: DatabaseErrorCode;
    message: string;
  };
}

let status: DatabaseStatus = config.initialDatabaseState;
let initialConnectionStarted = false;
let initialConnectionPromise: Promise<boolean> | undefined;

mongoose.connection.on('connected', () => {
  status = 'connected';
});

mongoose.connection.on('reconnected', () => {
  status = 'connected';
});

mongoose.connection.on('disconnected', () => {
  if (status === 'connected' || status === 'connecting') {
    status = 'unavailable';
  }
});

mongoose.connection.on('error', () => {
  if (status === 'connecting' || status === 'connected') {
    status = 'unavailable';
  }
});

export function startDatabaseConnection(): Promise<boolean> {
  if (initialConnectionStarted || !config.mongoUri) {
    return initialConnectionPromise ?? Promise.resolve(status === 'connected');
  }

  initialConnectionStarted = true;
  status = 'connecting';

  initialConnectionPromise = mongoose.connect(config.mongoUri).then(
    () => {
      status = 'connected';
      return true;
    },
    () => {
      // Mongoose rejects the initial connect promise. Do not expose its details,
      // which can contain server or URI information, in API responses.
      status = 'unavailable';
      initialConnectionStarted = false;
      initialConnectionPromise = undefined;
      return false;
    },
  );

  return initialConnectionPromise;
}

function unavailableResponse(
  currentStatus: Exclude<DatabaseStatus, 'connected'>,
): DatabaseReadiness {
  const errors: Record<Exclude<DatabaseStatus, 'connected'>, DatabaseReadiness['error']> = {
    not_configured: {
      code: 'DATABASE_NOT_CONFIGURED',
      message: 'Chưa cấu hình MONGODB_URI ở backend.',
    },
    configuration_invalid: {
      code: 'DATABASE_CONFIGURATION_INVALID',
      message: 'MONGODB_URI sai cấu trúc; kiểm tra cấu hình server.',
    },
    connecting: {
      code: 'DATABASE_CONNECTING',
      message: 'Backend đang kiểm tra kết nối MongoDB.',
    },
    unavailable: {
      code: 'DATABASE_UNAVAILABLE',
      message: 'Không thể kết nối MongoDB. Kiểm tra dịch vụ và cấu hình backend.',
    },
  };

  return {
    service: 'database',
    status: currentStatus,
    checkedAt: new Date().toISOString(),
    error: errors[currentStatus],
  };
}

export async function checkDatabaseReadiness(): Promise<DatabaseReadiness> {
  if (status !== 'connected') {
    return unavailableResponse(status);
  }

  try {
    const database = mongoose.connection.db;
    if (!database) {
      status = 'unavailable';
      return unavailableResponse(status);
    }

    await database.admin().ping();
    status = 'connected';
    return {
      service: 'database',
      status,
      checkedAt: new Date().toISOString(),
    };
  } catch {
    status = 'unavailable';
    return unavailableResponse(status);
  }
}

export async function closeDatabaseConnection(): Promise<void> {
  try {
    // Application shutdown only disconnects. Destructive test cleanup must go
    // through the dedicated test helper, which validates the exact database
    // and live replica-set primary before dropping anything.
  } finally {
    await mongoose.disconnect();
    status = config.initialDatabaseState === 'configuration_invalid'
      ? 'configuration_invalid'
      : 'unavailable';
  }
}
