import { createHash } from 'node:crypto';

/** Existing provider/account/event uniqueness is shared across both manual-refund ledgers. */
export const MANUAL_REFUND_REFERENCE_SCOPE = 'MANUAL_REFUND_REFERENCE_V1';
export function manualRefundReferenceEventId(reference: string): string {
  return `REFUND-${createHash('sha256').update(reference.trim(), 'utf8').digest('hex')}`;
}
