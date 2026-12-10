import type { RecentlyViewedMergeResponseDto } from '../api';
import { acknowledgeGuestHistorySync, type PendingGuestHistorySync } from './guest-history.ts';

export interface RecentHistoryLoginGeneration {
  status: 'signed-in' | 'signed-out' | 'loading' | 'error';
  customerId: string | null;
  generation: number;
}

export function isCurrentGuestHistoryAcknowledgement(
  snapshot: PendingGuestHistorySync,
  response: RecentlyViewedMergeResponseDto,
  captured: RecentHistoryLoginGeneration,
  current: RecentHistoryLoginGeneration,
): boolean {
  return (
    response.syncAttemptId === snapshot.syncAttemptId &&
    response.targetCustomerId === snapshot.targetCustomerId &&
    captured.customerId === snapshot.targetCustomerId &&
    captured.status === 'signed-in' &&
    current.status === 'signed-in' &&
    current.customerId === snapshot.targetCustomerId &&
    current.generation === captured.generation
  );
}

export function acknowledgeGuestHistoryIfCurrent(
  storage: Storage,
  snapshot: PendingGuestHistorySync,
  response: RecentlyViewedMergeResponseDto,
  captured: RecentHistoryLoginGeneration,
  current: RecentHistoryLoginGeneration,
): boolean {
  if (!isCurrentGuestHistoryAcknowledgement(snapshot, response, captured, current)) return false;
  return acknowledgeGuestHistorySync(storage, snapshot.syncAttemptId, snapshot.targetCustomerId);
}
