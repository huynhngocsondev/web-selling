import { checkoutInvalid } from '../checkout/checkout-errors.js';
import { parseCheckoutQuoteRequest, type CheckoutQuoteRequest } from '../checkout/checkout-validation.js';

const PLACEMENT_KEYS = new Set([
  'expectedCartId',
  'expectedCartVersion',
  'recipientName',
  'phone',
  'streetAddress',
  'localityId',
  'wardCode',
  'quoteFingerprint',
  'method',
  'idempotencyKey',
  'voucherCode',
]);
const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

export interface OrderPlacementRequest {
  quoteRequest: CheckoutQuoteRequest;
  quoteFingerprint: string;
  method: 'COD' | 'VNPAY';
  idempotencyKey: string;
}

export function parseOrderPlacementRequest(value: unknown): OrderPlacementRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw checkoutInvalid('Thông tin đặt hàng không hợp lệ.');
  }
  const input = value as Record<string, unknown>;
  const extra = Object.keys(input).filter((key) => !PLACEMENT_KEYS.has(key));
  if (extra.length > 0)
    throw checkoutInvalid('Chỉ gửi báo giá đã xác nhận, phương thức thanh toán và mã yêu cầu.', {
      fields: extra,
    });

  const quoteRequest = parseCheckoutQuoteRequest({
    expectedCartId: input.expectedCartId,
    expectedCartVersion: input.expectedCartVersion,
    recipientName: input.recipientName,
    phone: input.phone,
    streetAddress: input.streetAddress,
    localityId: input.localityId,
    wardCode: input.wardCode,
    voucherCode: input.voucherCode,
  });
  if (typeof input.quoteFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(input.quoteFingerprint)) {
    throw checkoutInvalid('Báo giá cần được xác nhận lại trước khi tiếp tục.');
  }
  if (input.method !== 'COD' && input.method !== 'VNPAY') {
    throw checkoutInvalid('Phương thức thanh toán không hợp lệ.');
  }
  if (typeof input.idempotencyKey !== 'string' || !IDEMPOTENCY_KEY.test(input.idempotencyKey)) {
    throw checkoutInvalid('Mã xác nhận đơn hàng không hợp lệ.');
  }
  return {
    quoteRequest,
    quoteFingerprint: input.quoteFingerprint,
    method: input.method,
    idempotencyKey: input.idempotencyKey,
  };
}

export function parseRetryPaymentAttemptRequest(value: unknown): { idempotencyKey: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw checkoutInvalid('Thông tin thử thanh toán lại không hợp lệ.');
  }
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => key !== 'idempotencyKey') ||
    typeof input.idempotencyKey !== 'string' ||
    !IDEMPOTENCY_KEY.test(input.idempotencyKey)
  ) {
    throw checkoutInvalid('Chỉ gửi mã yêu cầu thử lại; phương thức không thể thay đổi.');
  }
  return { idempotencyKey: input.idempotencyKey };
}

export function parseAdminReconciliationRequest(value: unknown): {
  receiptEventIds: string[];
  expectedOrderVersion: number;
  expectedPaymentVersion: number;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw checkoutInvalid('Thông tin đối soát không hợp lệ.');
  }
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) => !['receiptEventIds', 'expectedOrderVersion', 'expectedPaymentVersion'].includes(key),
    )
  ) {
    throw checkoutInvalid('Chỉ gửi danh sách receipt và phiên bản payment/đơn cần đối soát.');
  }
  if (
    !Array.isArray(input.receiptEventIds) ||
    input.receiptEventIds.length === 0 ||
    input.receiptEventIds.length > 100 ||
    input.receiptEventIds.some((id) => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) ||
    new Set(input.receiptEventIds).size !== input.receiptEventIds.length ||
    typeof input.expectedOrderVersion !== 'number' ||
    !Number.isSafeInteger(input.expectedOrderVersion) ||
    input.expectedOrderVersion < 0 ||
    typeof input.expectedPaymentVersion !== 'number' ||
    !Number.isSafeInteger(input.expectedPaymentVersion) ||
    input.expectedPaymentVersion < 0
  ) {
    throw checkoutInvalid('Danh sách receipt hoặc phiên bản đối soát không hợp lệ.');
  }
  return {
    receiptEventIds: input.receiptEventIds as string[],
    expectedOrderVersion: input.expectedOrderVersion,
    expectedPaymentVersion: input.expectedPaymentVersion,
  };
}

export function parseAdminRefundTransferRequest(value: unknown): {
  amountVnd: string;
  refundMethod: 'BANK_TRANSFER' | 'CASH';
  transferReference?: string;
  evidenceIds: string[];
  refundNote?: string;
  actualTransferConfirmed: true;
  idempotencyKey: string;
  expectedVersion: number;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw checkoutInvalid('Thông tin xác nhận hoàn tiền không hợp lệ.');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) =>
        ![
          'amountVnd',
          'refundMethod',
          'transferReference',
          'evidenceIds',
          'refundNote',
          'actualTransferConfirmed',
          'idempotencyKey',
          'expectedVersion',
        ].includes(key),
    ) ||
    typeof input.amountVnd !== 'string' ||
    !/^[1-9]\d*$/.test(input.amountVnd) ||
    (input.refundMethod !== 'BANK_TRANSFER' && input.refundMethod !== 'CASH') ||
    (input.refundMethod === 'BANK_TRANSFER' &&
      (typeof input.transferReference !== 'string' ||
        !input.transferReference.trim() ||
        input.transferReference.length > 120)) ||
    (input.refundMethod === 'CASH' && input.transferReference !== undefined) ||
    !Array.isArray(input.evidenceIds) ||
    input.evidenceIds.length < 1 ||
    input.evidenceIds.length > 5 ||
    input.evidenceIds.some((id) => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) ||
    new Set(input.evidenceIds).size !== input.evidenceIds.length ||
    (input.refundNote !== undefined &&
      (typeof input.refundNote !== 'string' || input.refundNote.trim().length > 1000)) ||
    input.actualTransferConfirmed !== true ||
    typeof input.idempotencyKey !== 'string' ||
    !IDEMPOTENCY_KEY.test(input.idempotencyKey) ||
    typeof input.expectedVersion !== 'number' ||
    !Number.isSafeInteger(input.expectedVersion) ||
    input.expectedVersion < 0
  ) {
    throw checkoutInvalid(
      'Phương thức, số tiền, mã giao dịch, ảnh chứng từ hoặc phiên bản hồ sơ không hợp lệ.',
    );
  }
  return {
    amountVnd: input.amountVnd,
    refundMethod: input.refundMethod,
    ...(typeof input.transferReference === 'string'
      ? { transferReference: input.transferReference.trim() }
      : {}),
    evidenceIds: input.evidenceIds as string[],
    ...(typeof input.refundNote === 'string' && input.refundNote.trim()
      ? { refundNote: input.refundNote.trim() }
      : {}),
    actualTransferConfirmed: true,
    idempotencyKey: input.idempotencyKey,
    expectedVersion: input.expectedVersion,
  };
}
