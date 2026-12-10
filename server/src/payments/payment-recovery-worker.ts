import { randomUUID } from 'node:crypto';
import PaymentEvent from '../models/PaymentEvent.js';
import {
  claimPaymentEvent,
  finalizePaymentEvent,
  processPaymentEvent,
  type PaymentEventProcessor,
} from './payment-event-service.js';

export interface PaymentLeaseSnapshot {
  owner: string | null;
  expiresAt: Date | null;
}

export interface RecoveryBatchInput {
  workerId: string;
  now: Date;
  batchSize?: number;
  leaseMilliseconds?: number;
  processor: PaymentEventProcessor;
}

export interface RecoveryBatchResult {
  claimed: number;
  processed: number;
  retrying: number;
  rejected: number;
  lostLease: number;
}

export function canClaimPaymentLease(lease: PaymentLeaseSnapshot, now: Date): boolean {
  if (!Number.isFinite(now.getTime())) return false;
  if (lease.expiresAt === null) return true;
  return lease.expiresAt.getTime() <= now.getTime();
}

export function canRetryPaymentRecovery(attemptCount: number, maxAttempts: number): boolean {
  return (
    Number.isSafeInteger(attemptCount) &&
    Number.isSafeInteger(maxAttempts) &&
    attemptCount >= 0 &&
    maxAttempts > 0 &&
    attemptCount < maxAttempts
  );
}

export function canFinalizePaymentLease(lease: PaymentLeaseSnapshot, workerId: string, now: Date): boolean {
  return (
    Boolean(workerId.trim()) &&
    Number.isFinite(now.getTime()) &&
    lease.owner === workerId &&
    lease.expiresAt !== null &&
    Number.isFinite(lease.expiresAt.getTime()) &&
    lease.expiresAt.getTime() > now.getTime()
  );
}

export function isUnknownAttemptDueForRecovery(
  status: string,
  nextStatusCheckAt: Date | null,
  now: Date,
): boolean {
  return (
    status === 'UNKNOWN' &&
    nextStatusCheckAt !== null &&
    Number.isFinite(nextStatusCheckAt.getTime()) &&
    Number.isFinite(now.getTime()) &&
    nextStatusCheckAt.getTime() <= now.getTime()
  );
}

/**
 * Claims durable event records with a database CAS, then runs the supplied domain handler outside a
 * MongoDB transaction. Handler effects must be idempotent because a process can stop after its effect
 * commits but before the lease is finalized.
 */
export async function runPaymentRecoveryBatch(input: RecoveryBatchInput): Promise<RecoveryBatchResult> {
  const batchSize = input.batchSize ?? 50;
  const leaseMilliseconds = input.leaseMilliseconds ?? 30_000;
  if (
    !input.workerId.trim() ||
    !Number.isSafeInteger(batchSize) ||
    batchSize < 1 ||
    !Number.isSafeInteger(leaseMilliseconds) ||
    leaseMilliseconds < 1 ||
    !Number.isFinite(input.now.getTime())
  ) {
    throw new TypeError('Invalid payment recovery batch options.');
  }

  const availableAt = input.now;
  const candidates = await PaymentEvent.find({
    $or: [
      {
        processingStatus: 'PENDING',
        $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: availableAt } }],
      },
      { processingStatus: 'RETRY', nextAttemptAt: { $lte: availableAt } },
      {
        processingStatus: 'PROCESSING',
        $or: [{ processingLeaseUntil: null }, { processingLeaseUntil: { $lte: availableAt } }],
      },
    ],
  })
    .select('_id')
    .sort({ createdAt: 1, _id: 1 })
    .limit(batchSize)
    .lean()
    .exec();

  const result: RecoveryBatchResult = { claimed: 0, processed: 0, retrying: 0, rejected: 0, lostLease: 0 };
  for (const candidate of candidates) {
    const eventId = String(candidate._id);
    const claim = await claimPaymentEvent({
      eventId,
      workerId: input.workerId,
      now: input.now,
      leaseUntil: new Date(input.now.getTime() + leaseMilliseconds),
    });
    if (claim.status !== 'CLAIMED') continue;
    result.claimed += 1;

    let outcome: 'PROCESSED' | 'RETRY' | 'REJECTED' = 'RETRY';
    let retryAt = new Date(input.now.getTime() + retryDelayMilliseconds(await readAttemptCount(eventId)));
    let errorCode: string | null = null;
    try {
      const processed = await processPaymentEvent({ eventId }, input.processor);
      if (processed.status === 'PROCESSED' || processed.status === 'REJECTED') {
        outcome = processed.status;
      } else if (processed.status === 'RETRY') {
        retryAt = processed.retryAt;
        errorCode = 'PAYMENT_EVENT_RETRY';
      } else {
        errorCode = 'PAYMENT_EVENT_HANDLER_UNAVAILABLE';
      }
    } catch {
      errorCode = 'PAYMENT_EVENT_PROCESSING_FAILED';
    }

    const finalized = await finalizePaymentEvent({
      eventId,
      workerId: input.workerId,
      now: new Date(),
      outcome,
      retryAt: outcome === 'RETRY' ? retryAt : undefined,
      lastErrorCode: errorCode,
    });
    if (finalized.status === 'STALE_LEASE') {
      result.lostLease += 1;
      continue;
    }
    if (outcome === 'PROCESSED') result.processed += 1;
    else if (outcome === 'REJECTED') result.rejected += 1;
    else result.retrying += 1;
  }
  return result;
}

export interface StartPaymentRecoveryWorkerInput {
  workerId?: string;
  intervalMs?: number;
  batchSize?: number;
  leaseMilliseconds?: number;
  processor: PaymentEventProcessor;
  runBatch?: (input: RecoveryBatchInput) => Promise<RecoveryBatchResult>;
  onError?: (error: Error) => void;
}

interface ActivePaymentRecoveryWorker {
  interval: NodeJS.Timeout | null;
  batch: Promise<void> | null;
  stopping: boolean;
}

const DEFAULT_WORKER_INTERVAL_MS = 15_000;
let activeWorker: ActivePaymentRecoveryWorker | null = null;

/**
 * Start bounded polling for durable payment events. Provider calls remain in the injected processor,
 * outside transactions; the runtime can inject only provider-neutral/deferred handling while gates are closed.
 */
export function startPaymentRecoveryWorker(input: StartPaymentRecoveryWorkerInput): () => Promise<void> {
  if (activeWorker) return stopPaymentRecoveryWorker;

  const intervalMs = input.intervalMs ?? DEFAULT_WORKER_INTERVAL_MS;
  const batchSize = input.batchSize ?? 50;
  const leaseMilliseconds = input.leaseMilliseconds ?? 30_000;
  if (
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 1_000 ||
    !Number.isSafeInteger(batchSize) ||
    batchSize < 1 ||
    !Number.isSafeInteger(leaseMilliseconds) ||
    leaseMilliseconds < 1 ||
    !input.processor
  ) {
    throw new TypeError('Invalid payment recovery worker options.');
  }

  const workerId = input.workerId?.trim() || `payment-recovery-${randomUUID()}`;
  const runBatch = input.runBatch ?? runPaymentRecoveryBatch;
  const state: ActivePaymentRecoveryWorker = { interval: null, batch: null, stopping: false };
  activeWorker = state;

  const run = async () => {
    if (state.stopping || state.batch) return;
    const batch = (async () => {
      try {
        await runBatch({
          workerId,
          now: new Date(),
          batchSize,
          leaseMilliseconds,
          processor: input.processor,
        });
      } catch (error) {
        const failure =
          error instanceof Error ? error : new Error('Unknown payment recovery worker failure.');
        if (input.onError) input.onError(failure);
        else
          console.error(
            `Payment recovery worker batch failed (${failure.name}); durable events remain eligible for a later retry.`,
          );
      }
    })();
    state.batch = batch;
    try {
      await batch;
    } finally {
      if (state.batch === batch) state.batch = null;
    }
  };

  state.interval = setInterval(() => {
    void run();
  }, intervalMs);
  state.interval.unref();
  void run();
  return stopPaymentRecoveryWorker;
}

export async function stopPaymentRecoveryWorker(): Promise<void> {
  const worker = activeWorker;
  if (!worker) return;
  worker.stopping = true;
  if (worker.interval) clearInterval(worker.interval);
  await worker.batch;
  if (activeWorker === worker) activeWorker = null;
}

export function isPaymentRecoveryWorkerRunning(): boolean {
  return activeWorker !== null && activeWorker.interval !== null && !activeWorker.stopping;
}

async function readAttemptCount(eventId: string): Promise<number> {
  const event = await PaymentEvent.findById(eventId).select('attemptCount').lean().exec();
  return event?.attemptCount ?? 1;
}

function retryDelayMilliseconds(attemptCount: number): number {
  const exponent = Math.max(0, Math.min(10, attemptCount - 1));
  return Math.min(60 * 60_000, 30_000 * 2 ** exponent);
}
