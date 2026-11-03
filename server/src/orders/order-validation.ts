import { timingSafeEqual } from 'node:crypto';
import { orderConflict, orderInvalid, OrderValidationError } from './order-errors.js';

export { OrderValidationError } from './order-errors.js';

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPING',
  'COMPLETED',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderTransitionActor = 'CUSTOMER' | 'ADMIN';

export interface OrderDeadlinesV1 {
  paymentDueAt: Date;
  verificationEndsAt: Date;
}

export interface OrderDeadlineRecord {
  deadlinePolicyVersion?: string | null;
  paymentExpiresAt?: Date | null;
  verificationEndsAt?: Date | null;
}

const MAX_INT64 = 9_223_372_036_854_775_807n;
const LEGACY_PAYMENT_WINDOW_MS = 5 * 60 * 1000;
const PAYMENT_DUE_WINDOW_MS = 15 * 60 * 1000;
const VERIFICATION_GRACE_MS = 5 * 60 * 1000;
const DECIMAL_INTEGER = /^(0|[1-9]\d*)$/;
const SHA256_HEX = /^[a-f0-9]{64}$/i;

export function assertOrderStatus(value: unknown): OrderStatus {
  if (typeof value !== 'string' || !ORDER_STATUSES.includes(value as OrderStatus)) {
    throw orderInvalid('Trạng thái đơn hàng không hợp lệ.');
  }
  return value as OrderStatus;
}

export function createPaymentExpiration(createdAt: Date): Date {
  if (!(createdAt instanceof Date) || !Number.isFinite(createdAt.getTime())) {
    throw orderInvalid('Thời điểm tạo đơn không hợp lệ.');
  }
  return new Date(createdAt.getTime() + LEGACY_PAYMENT_WINDOW_MS);
}

export function createOrderDeadlinesV1(createdAt: Date): OrderDeadlinesV1 {
  if (!(createdAt instanceof Date) || !Number.isFinite(createdAt.getTime())) {
    throw orderInvalid('Thời điểm tạo đơn không hợp lệ.');
  }
  const paymentDueAt = new Date(createdAt.getTime() + PAYMENT_DUE_WINDOW_MS);
  return {
    paymentDueAt,
    verificationEndsAt: new Date(paymentDueAt.getTime() + VERIFICATION_GRACE_MS),
  };
}

export function resolveOrderExpiryDeadline(order: OrderDeadlineRecord): Date {
  if (order.deadlinePolicyVersion === '008_V1') {
    if (!(order.verificationEndsAt instanceof Date) || !Number.isFinite(order.verificationEndsAt.getTime())) {
      throw orderInvalid('Deadline xác minh của order 008_V1 không hợp lệ.');
    }
    return order.verificationEndsAt;
  }
  if (order.deadlinePolicyVersion !== undefined && order.deadlinePolicyVersion !== null) {
    throw orderInvalid('Chính sách deadline của order không được hỗ trợ.');
  }
  if (!(order.paymentExpiresAt instanceof Date) || !Number.isFinite(order.paymentExpiresAt.getTime())) {
    throw orderInvalid('Deadline legacy 007 không hợp lệ.');
  }
  return order.paymentExpiresAt;
}

export function isPaymentExpired(paymentExpiresAt: Date, now: Date): boolean {
  if (!(paymentExpiresAt instanceof Date) || !Number.isFinite(paymentExpiresAt.getTime()) ||
      !(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw orderInvalid('Thời điểm kiểm tra hạn thanh toán không hợp lệ.');
  }
  return now.getTime() >= paymentExpiresAt.getTime();
}

function parseInt64(value: unknown, options: { allowZero: boolean; label: string }): bigint {
  if (typeof value !== 'string' || !DECIMAL_INTEGER.test(value)) {
    throw orderInvalid(`${options.label} phải là chuỗi số nguyên không âm.`);
  }
  const parsed = BigInt(value);
  if ((!options.allowZero && parsed === 0n) || parsed > MAX_INT64) {
    throw orderInvalid(`${options.label} nằm ngoài giới hạn cho phép.`);
  }
  return parsed;
}

export function parseOrderQuantity(value: unknown): bigint {
  return parseInt64(value, { allowZero: false, label: 'Số lượng' });
}

export function parseOrderAmount(value: unknown): bigint {
  return parseInt64(value, { allowZero: true, label: 'Số tiền' });
}

export function assertIdempotencyFingerprintMatches(storedFingerprint: string, requestFingerprint: string): void {
  if (!SHA256_HEX.test(storedFingerprint) || !SHA256_HEX.test(requestFingerprint)) {
    throw orderInvalid('Dấu vân tay yêu cầu không hợp lệ.');
  }
  const stored = Buffer.from(storedFingerprint, 'hex');
  const requested = Buffer.from(requestFingerprint, 'hex');
  if (!timingSafeEqual(stored, requested)) {
    throw orderConflict('IDEMPOTENCY_KEY_REUSED', 'Khóa yêu cầu đã được dùng cho nội dung khác.');
  }
}

export function assertOrderTransition(input: {
  actor: OrderTransitionActor;
  from: OrderStatus;
  to: OrderStatus;
  now: Date;
  deadlinePolicyVersion?: string | null;
  paymentExpiresAt?: Date;
  verificationEndsAt?: Date;
}): void {
  const { actor, from, to, now } = input;
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw orderInvalid('Thời điểm chuyển trạng thái không hợp lệ.');
  }

  if (actor === 'CUSTOMER') {
    if (from !== 'PENDING_PAYMENT' || to !== 'CANCELLED') {
      throw orderConflict();
    }
    if (isPaymentExpired(resolveOrderExpiryDeadline(input), now)) {
      throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã hết hạn thanh toán.');
    }
    return;
  }

  const allowedAdminTransitions: ReadonlyArray<readonly [OrderStatus, OrderStatus]> = [
    ['CONFIRMED', 'PROCESSING'],
    ['PROCESSING', 'SHIPPING'],
    ['SHIPPING', 'COMPLETED'],
  ];
  if (!allowedAdminTransitions.some(([allowedFrom, allowedTo]) => from === allowedFrom && to === allowedTo)) {
    throw orderConflict();
  }
}
