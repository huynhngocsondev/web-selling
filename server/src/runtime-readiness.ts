import { config } from './config.js';
import { connectWithRetry } from './database-retry.js';
import { startDatabaseConnection } from './database.js';
import { initializeAuthIndexes } from './auth/readiness.js';
import { initializeSession } from './auth/session.js';

let initializing: Promise<void> | undefined;

export function ensureAuthServicesReady(): Promise<void> {
  if (initializing) return initializing;
  initializing = (async () => {
    if (!config.mongoUri) return;
    const connected = await startDatabaseConnection();
    if (!connected) return;
    const indexesReady = await initializeAuthIndexes();
    if (indexesReady) await initializeSession();
  })().finally(() => {
    initializing = undefined;
  });
  return initializing;
}
