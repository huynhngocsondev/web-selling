import { orderInvalid } from '../orders/order-errors.js';
import { clampPage, diacriticInsensitiveRegex, parseDateRange } from '../search-query.js';

const PAYMENT_STATUSES = new Set(['UNPAID', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED']);
const PAYMENT_METHODS = new Set(['BANK_TRANSFER', 'LOCAL_SIMULATOR', 'ADMIN_DEMO_FIXTURE', 'COD', 'VNPAY']);

export interface AdminPaymentSearch {
  page: number;
  limit: number;
  status?: string;
  method?: string;
  orderCodePattern?: RegExp;
  createdAt?: { $gte?: Date; $lt?: Date };
}

export interface AdminRefundSearch {
  page: number;
  limit: number;
  status?: string;
  reason?: string;
  orderCodePattern?: RegExp;
  createdAt?: { $gte?: Date; $lt?: Date };
}

export interface AdminRefundRecordSearch {
  page: number;
  limit: number;
  status?: string;
  kind?: 'CASE' | 'RETURN';
  orderCodePattern?: RegExp;
  createdAt?: { $gte?: Date; $lt?: Date };
}

function positive(value: unknown, fallback: number, maximum: number, label: string): number {
  if (value === undefined) return fallback;
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) throw orderInvalid(`${label} không hợp lệ.`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) throw orderInvalid(`${label} vượt giới hạn.`);
  return parsed;
}

export function parseAdminPaymentSearch(query: Record<string, unknown>): AdminPaymentSearch {
  const allowed = new Set(['page', 'limit', 'status', 'method', 'q', 'from', 'to']);
  if (Object.keys(query).some((key) => !allowed.has(key))) throw orderInvalid('Bộ lọc payment không hợp lệ.');
  const status = query.status === undefined || query.status === '' ? undefined : query.status;
  const method = query.method === undefined || query.method === '' ? undefined : query.method;
  const rawQuery = query.q === undefined || query.q === '' ? undefined : query.q;
  if (status !== undefined && (typeof status !== 'string' || !PAYMENT_STATUSES.has(status)))
    throw orderInvalid('Trạng thái payment không hợp lệ.');
  if (method !== undefined && (typeof method !== 'string' || !PAYMENT_METHODS.has(method)))
    throw orderInvalid('Phương thức payment không hợp lệ.');
  if (rawQuery !== undefined && (typeof rawQuery !== 'string' || rawQuery.trim().length > 80))
    throw orderInvalid('Từ khóa payment không hợp lệ.');
  const dateRange = parseDateRange(query.from, query.to, orderInvalid);
  return {
    page: positive(query.page, 1, 1_000_000, 'Trang'),
    limit: positive(query.limit, 20, 100, 'Số dòng'),
    ...(status === undefined ? {} : { status: status as string }),
    ...(method === undefined ? {} : { method: method as string }),
    ...(rawQuery === undefined ? {} : { orderCodePattern: diacriticInsensitiveRegex(rawQuery.trim()) }),
    ...(dateRange === undefined ? {} : { createdAt: dateRange }),
  };
}

export function parseAdminRefundSearch(query: Record<string, unknown>): AdminRefundSearch {
  const allowed = new Set(['page', 'limit', 'status', 'reason', 'q', 'from', 'to']);
  if (Object.keys(query).some((key) => !allowed.has(key)))
    throw orderInvalid('Bộ lọc hồ sơ hoàn không hợp lệ.');
  const status = query.status === undefined || query.status === '' ? undefined : query.status;
  const reason = query.reason === undefined || query.reason === '' ? undefined : query.reason;
  const rawQuery = query.q === undefined || query.q === '' ? undefined : query.q;
  if (
    status !== undefined &&
    (typeof status !== 'string' || !['PENDING_REVIEW', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(status))
  ) {
    throw orderInvalid('Trạng thái hồ sơ hoàn không hợp lệ.');
  }
  if (
    reason !== undefined &&
    (typeof reason !== 'string' ||
      ![
        'PAYMENT_AFTER_EXPIRY',
        'PAYMENT_AFTER_CANCELLATION',
        'PD05_SURPLUS',
        'VNPAY_CANCELLED_UNVERIFIED_TIME',
      ].includes(reason))
  ) {
    throw orderInvalid('Lý do hoàn tiền không hợp lệ.');
  }
  if (rawQuery !== undefined && (typeof rawQuery !== 'string' || rawQuery.trim().length > 80))
    throw orderInvalid('Từ khóa hồ sơ hoàn không hợp lệ.');
  const dateRange = parseDateRange(query.from, query.to, orderInvalid);
  return {
    page: positive(query.page, 1, 1_000_000, 'Trang'),
    limit: positive(query.limit, 20, 100, 'Số dòng'),
    ...(status === undefined ? {} : { status: status as string }),
    ...(reason === undefined ? {} : { reason: reason as string }),
    ...(rawQuery === undefined ? {} : { orderCodePattern: diacriticInsensitiveRegex(rawQuery.trim()) }),
    ...(dateRange === undefined ? {} : { createdAt: dateRange }),
  };
}

export function parseAdminRefundRecordSearch(query: Record<string, unknown>): AdminRefundRecordSearch {
  const allowed = new Set(['page', 'limit', 'status', 'kind', 'q', 'from', 'to']);
  if (Object.keys(query).some((key) => !allowed.has(key)))
    throw orderInvalid('Bộ lọc hồ sơ hoàn không hợp lệ.');
  const status = query.status === undefined || query.status === '' ? undefined : query.status;
  const kind = query.kind === undefined || query.kind === '' ? undefined : query.kind;
  const rawQuery = query.q === undefined || query.q === '' ? undefined : query.q;
  if (
    status !== undefined &&
    (typeof status !== 'string' ||
      !['PENDING_REVIEW', 'PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(status))
  ) {
    throw orderInvalid('Trạng thái hồ sơ hoàn không hợp lệ.');
  }
  if (kind !== undefined && kind !== 'CASE' && kind !== 'RETURN')
    throw orderInvalid('Loại hồ sơ hoàn không hợp lệ.');
  if (rawQuery !== undefined && (typeof rawQuery !== 'string' || rawQuery.trim().length > 80))
    throw orderInvalid('Từ khóa hồ sơ hoàn không hợp lệ.');
  const dateRange = parseDateRange(query.from, query.to, orderInvalid);
  return {
    page: positive(query.page, 1, 100_000, 'Trang'),
    limit: positive(query.limit, 10, 50, 'Số dòng'),
    ...(status === undefined ? {} : { status }),
    ...(kind === undefined ? {} : { kind }),
    ...(rawQuery === undefined ? {} : { orderCodePattern: diacriticInsensitiveRegex(rawQuery.trim()) }),
    ...(dateRange === undefined ? {} : { createdAt: dateRange }),
  };
}

export function clampAdminPaymentPage(page: number, totalItems: number, limit: number): number {
  return clampPage(page, totalItems, limit);
}
