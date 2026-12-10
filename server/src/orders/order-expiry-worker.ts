import { runOrderExpiryBatch } from './order-expiry-service.js';
import { getOrderReadiness, orderWriteUnavailable } from './readiness.js';

const DEFAULT_POLL_INTERVAL_MS = 15_000;
let intervalHandle: NodeJS.Timeout | undefined;
let batchRunning = false;

export function startOrderExpiryWorker(intervalMs = DEFAULT_POLL_INTERVAL_MS): () => void {
  if (intervalHandle) return stopOrderExpiryWorker;
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1_000) {
    throw new Error('Order expiry worker interval must be at least one second.');
  }
  if (orderWriteUnavailable(true)) {
    throw new Error(
      `Order expiry worker cannot start before transaction readiness (${getOrderReadiness().replicaSetName ?? 'unavailable'}).`,
    );
  }

  const run = async () => {
    if (batchRunning || orderWriteUnavailable(true)) return;
    batchRunning = true;
    try {
      await runOrderExpiryBatch();
    } catch (error) {
      const errorName = error instanceof Error ? error.name : 'UNKNOWN';
      console.error(
        `Order expiry worker batch failed (${errorName}); overdue orders remain eligible for the next run.`,
      );
    } finally {
      batchRunning = false;
    }
  };

  void run();
  intervalHandle = setInterval(() => {
    void run();
  }, intervalMs);
  intervalHandle.unref();
  return stopOrderExpiryWorker;
}

export function stopOrderExpiryWorker(): void {
  if (intervalHandle) clearInterval(intervalHandle);
  intervalHandle = undefined;
  batchRunning = false;
}

export function isOrderExpiryWorkerRunning(): boolean {
  return intervalHandle !== undefined;
}
