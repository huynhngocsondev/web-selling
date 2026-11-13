import type { OrderStatus } from '../api';

export type AdminBadgeTone = 'neutral' | 'positive' | 'attention' | 'negative';

export function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

export function formatTimestamp(value: string | null | undefined): string {
  if (!value) return 'Chưa có thời điểm';
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? 'Thời điểm không hợp lệ' : timestamp.toLocaleString('vi-VN');
}

export function orderStatusLabel(status: OrderStatus | string): string {
  return ({
    PENDING_PAYMENT: 'Chờ thanh toán', CONFIRMED: 'Đã xác nhận', PROCESSING: 'Đang chuẩn bị',
    SHIPPING: 'Đang giao', COMPLETED: 'Đã hoàn tất', CANCELLED: 'Đã hủy',
  } as Record<string, string>)[status] ?? 'Cần kiểm tra';
}

export function orderStatusTone(status: OrderStatus | string): AdminBadgeTone {
  if (status === 'COMPLETED') return 'positive';
  if (status === 'CANCELLED') return 'negative';
  if (status === 'SHIPPING') return 'attention';
  return 'neutral';
}

export function paymentStatusLabel(status: string): string {
  return ({
    UNPAID: 'Chưa thanh toán', PENDING: 'Chờ xác minh', PAID: 'Đã xác nhận',
    FAILED: 'Thất bại', EXPIRED: 'Hết hạn', CANCELLED: 'Đã hủy',
  } as Record<string, string>)[status] ?? 'Cần kiểm tra';
}

export function paymentStatusTone(status: string): AdminBadgeTone {
  if (status === 'PAID') return 'positive';
  if (status === 'FAILED' || status === 'EXPIRED' || status === 'CANCELLED') return 'negative';
  if (status === 'PENDING') return 'attention';
  return 'neutral';
}

export function refundStatusLabel(status: string, demoOnly = false): string {
  const label = ({ PENDING_REVIEW: 'Chờ xử lý', PARTIALLY_REFUNDED: 'Hoàn một phần', REFUNDED: 'Đã hoàn đủ' } as Record<string, string>)[status] ?? 'Cần kiểm tra';
  return demoOnly && status !== 'PENDING_REVIEW' ? `${label} (mô phỏng)` : label;
}

export function refundStatusTone(status: string): AdminBadgeTone {
  if (status === 'REFUNDED') return 'positive';
  if (status === 'PARTIALLY_REFUNDED') return 'attention';
  return 'neutral';
}

export function paymentMethodLabel(method: string): string {
  return ({ MOMO: 'MoMo Sandbox', BANK_TRANSFER: 'Chuyển khoản', LOCAL_SIMULATOR: 'Thanh toán mô phỏng', ADMIN_DEMO_FIXTURE: 'Thanh toán mô phỏng — dữ liệu mẫu', COD: 'Tiền mặt khi nhận hàng', VNPAY: 'VNPAY (lịch sử)' } as Record<string, string>)[method] ?? 'Chưa rõ phương thức';
}

export function isLocalSimulator(method?: string | null, providerId?: string | null): boolean {
  return method === 'LOCAL_SIMULATOR' || providerId === 'LOCAL_SIMULATOR';
}

export function isDemoFinancialFixture(demoOnly?: boolean, method?: string | null, providerId?: string | null): boolean {
  return demoOnly === true || method === 'ADMIN_DEMO_FIXTURE' || providerId === 'ADMIN_DEMO_FIXTURE';
}

export function refundReasonLabel(reason: string): string {
  return ({
    PAYMENT_AFTER_EXPIRY: 'Tiền đến sau hạn thanh toán',
    PAYMENT_AFTER_CANCELLATION: 'Tiền đến sau khi đơn đã hủy',
    PD05_SURPLUS: 'Hoàn phần tiền thanh toán dư',
    VNPAY_CANCELLED_UNVERIFIED_TIME: 'Đơn đã hủy — khoản VNPAY chưa xác minh thời điểm',
  } as Record<string, string>)[reason] ?? 'Lý do chưa có trong dữ liệu';
}

export function receiptReasonLabel(reason: unknown): string {
  if (typeof reason !== 'string' || !reason) return 'Chưa có lý do đối soát trong dữ liệu.';
  return ({
    ORDER_TERMINAL: 'Đơn đã kết thúc; khoản nhận cần đối soát riêng.',
    ORDER_MEMO_MISSING: 'Khoản nhận thiếu nội dung chuyển khoản.',
    ORDER_MEMO_MISMATCH: 'Nội dung chuyển khoản không khớp mã đơn.',
    ORDER_REFERENCE_UNMATCHED: 'Chưa ghép được khoản nhận với đơn hàng.',
    RECEIPT_AMOUNT_INVALID: 'Số tiền nhận chưa hợp lệ.',
    AMOUNT_SHORT: 'Số tiền nhận thấp hơn số phải thu.',
    AMOUNT_EXCESS: 'Số tiền nhận cao hơn số phải thu.',
    RECEIPT_LATE: 'Tiền nhận từ hạn thanh toán trở đi; không cộng vào tiền xác nhận đơn.',
    VERIFICATION_LATE: 'Khoản nhận được xác minh sau thời hạn.',
    RECEIPT_ALREADY_CLAIMED: 'Khoản nhận đã được gắn với hồ sơ khác.',
    SIMULATOR_EVENT_IDENTITY_MISMATCH: 'Kết quả mô phỏng không khớp giao dịch mô phỏng này.',
    VNPAY_PAID_TIME_UNVERIFIED: 'VNPAY báo khoản nhận; thời điểm thanh toán chưa có nguồn đáng tin, cần đối soát.',
    VNPAY_AMOUNT_MISMATCH: 'Số tiền VNPAY báo không khớp đơn, cần đối soát.',
    VNPAY_MANUAL_REFUND_REQUIRED: 'Khoản VNPAY đã được gắn với hồ sơ hoàn thủ công.',
  } as Record<string, string>)[reason] ?? 'Khoản nhận đang chờ ADMIN kiểm tra.';
}

export function orderHistoryReasonLabel(reason: string | null): string | null {
  if (!reason) return null;
  return ({
    ORDER_ISSUE_POSTED: 'Đã ghi sổ phiếu xuất toàn đơn.',
    CUSTOMER_REQUEST: 'Khách hàng yêu cầu hủy đơn.',
    EXPIRED: 'Đơn hết thời hạn thanh toán.',
    ADMIN_PAYMENT_RECONCILIATION: 'ADMIN đã xác nhận qua đối soát.',
    PAYMENT_SETTLED: 'Thanh toán đã được xác minh.',
    COD_COLLECTED: 'Đã giao thành công và xác nhận thu đủ tiền.',
    DELIVERY_FAILED: 'Giao hàng không thành công.',
    PAID_CANCEL_APPROVED: 'Yêu cầu hủy đơn đã thanh toán được duyệt.',
  } as Record<string, string>)[reason] ?? null;
}
