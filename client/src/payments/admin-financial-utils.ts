import type { OrderStatus } from '../api';
import i18n from '../i18n';
import { formatDateTime, formatVnd as formatCurrency } from '../lib/format';

export type AdminBadgeTone = 'neutral' | 'positive' | 'attention' | 'negative';

export function formatVnd(value: string): string {
  return formatCurrency(value);
}

export function formatTimestamp(value: string | null | undefined): string {
  if (!value) return i18n.t('payment:shared.noTime');
  return formatDateTime(value) || i18n.t('payment:shared.invalidTime');
}

function knownLabel(
  group:
    | 'orderStatus'
    | 'paymentStatus'
    | 'refundStatus'
    | 'method'
    | 'refundReason'
    | 'receiptReason'
    | 'historyReason',
  code: string,
  fallback: string,
): string {
  const key = `payment:shared.${group}.${code}`;
  return i18n.exists(key) ? i18n.t(key as never) : i18n.t(`payment:shared.${fallback}` as never);
}

export function orderStatusLabel(status: OrderStatus | string): string {
  return knownLabel('orderStatus', status, 'reviewNeeded');
}

export function orderStatusTone(status: OrderStatus | string): AdminBadgeTone {
  if (status === 'COMPLETED') return 'positive';
  if (status === 'CANCELLED') return 'negative';
  if (status === 'SHIPPING') return 'attention';
  return 'neutral';
}

export function paymentStatusLabel(status: string): string {
  return knownLabel('paymentStatus', status, 'reviewNeeded');
}

export function paymentStatusTone(status: string): AdminBadgeTone {
  if (status === 'PAID') return 'positive';
  if (status === 'FAILED' || status === 'EXPIRED' || status === 'CANCELLED') return 'negative';
  if (status === 'PENDING') return 'attention';
  return 'neutral';
}

export function refundStatusLabel(status: string, demoOnly = false): string {
  const label = knownLabel('refundStatus', status, 'reviewNeeded');
  return demoOnly && status !== 'PENDING_REVIEW'
    ? `${label} (${i18n.t('payment:shared.simulatedSuffix')})`
    : label;
}

export function refundStatusTone(status: string): AdminBadgeTone {
  if (status === 'REFUNDED') return 'positive';
  if (status === 'PARTIALLY_REFUNDED') return 'attention';
  return 'neutral';
}

export function paymentMethodLabel(method: string): string {
  return knownLabel('method', method, 'unknownMethod');
}

export function isLocalSimulator(method?: string | null, providerId?: string | null): boolean {
  return method === 'LOCAL_SIMULATOR' || providerId === 'LOCAL_SIMULATOR';
}

export function isDemoFinancialFixture(
  demoOnly?: boolean,
  method?: string | null,
  providerId?: string | null,
): boolean {
  return demoOnly === true || method === 'ADMIN_DEMO_FIXTURE' || providerId === 'ADMIN_DEMO_FIXTURE';
}

export function refundReasonLabel(reason: string): string {
  return knownLabel('refundReason', reason, 'reasonMissing');
}

export function receiptReasonLabel(reason: unknown): string {
  if (typeof reason !== 'string' || !reason) return i18n.t('payment:shared.receiptReasonMissing');
  return knownLabel('receiptReason', reason, 'receiptReview');
}

export function orderHistoryReasonLabel(reason: string | null): string | null {
  if (!reason) return null;
  const key = `payment:shared.historyReason.${reason}`;
  return i18n.exists(key) ? i18n.t(key as never) : null;
}
