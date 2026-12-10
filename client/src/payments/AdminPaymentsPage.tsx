import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, CreditCard } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import {
  AuthApiError,
  createVnpayExceptionRefund,
  getAdminPayment,
  getAdminPayments,
  reconcileAdminPayment,
  type AdminPaymentDto,
  type AdminPaymentPage,
} from '../api';
import AdminFinancialMetrics from '../components/AdminFinancialMetrics';
import AdminStatusBadge from '../components/AdminStatusBadge';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import AdminTableActions from '../components/AdminTableActions';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import {
  ADMIN_PAGE_SIZE_OPTIONS,
  patchListQuery,
  readAdminPageSize,
  readPositivePage,
} from '../lib/list-query';
import useListFilterDraft from '../lib/useListFilterDraft';
import {
  formatTimestamp,
  formatVnd,
  isDemoFinancialFixture,
  isLocalSimulator,
  orderStatusLabel,
  orderStatusTone,
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
  receiptReasonLabel,
  refundStatusLabel,
  refundStatusTone,
} from './admin-financial-utils';
import { needsPaymentReconciliation } from './payment-review';

function safeText(value: unknown): string {
  return typeof value === 'string' && value ? value : 'Chưa có thông tin';
}

function isEligibleReceiptForOnTimeReconciliation(
  receipt: Record<string, unknown>,
  paymentDueAt: string | null,
  verificationEndsAt: string | null,
): boolean {
  if (!paymentDueAt || !verificationEndsAt) return false;
  if (
    receipt.claimState !== 'UNCLAIMED' ||
    receipt.currency !== 'VND' ||
    typeof receipt.amountVnd !== 'string' ||
    !/^[1-9]\d*$/.test(receipt.amountVnd) ||
    typeof receipt.receivedAt !== 'string' ||
    typeof receipt.verifiedAt !== 'string'
  )
    return false;
  const receivedAt = Date.parse(receipt.receivedAt);
  const verifiedAt = Date.parse(receipt.verifiedAt);
  return (
    Number.isFinite(receivedAt) &&
    Number.isFinite(verifiedAt) &&
    receivedAt < Date.parse(paymentDueAt) &&
    verifiedAt < Date.parse(verificationEndsAt)
  );
}

function reconciliationStatusLabel(status: unknown): string {
  if (typeof status !== 'string') return 'Cần kiểm tra';
  return (
    (
      {
        OPEN: 'Chờ quyết định',
        CONFIRMED_PAID: 'Đã xác nhận thanh toán',
        SURPLUS_REFUND_REQUIRED: 'Có khoản dư cần hoàn',
        LATE_REFUND_REQUIRED: 'Tiền đến muộn — cần đối soát/hoàn',
        CLOSED_NO_MATCH: 'Đã đóng — không ghép được khoản nhận',
      } as Record<string, string>
    )[status] ?? 'Cần kiểm tra'
  );
}

function paymentAttentionReason(payment: AdminPaymentDto): string | null {
  const receipt = payment.receipts.find((item) => item.claimState === 'RECONCILIATION');
  if (receipt) return receiptReasonLabel(receipt.reasonCode);
  const reconciliation = payment.reconciliations.find(
    (item) =>
      item.status === 'LATE_REFUND_REQUIRED' ||
      item.status === 'SURPLUS_REFUND_REQUIRED' ||
      item.status === 'OPEN',
  );
  if (reconciliation) return reconciliationStatusLabel(reconciliation.status);
  if (
    payment.order.status === 'CANCELLED' &&
    payment.receipts.some((item) => item.claimState === 'UNCLAIMED')
  )
    return 'Đơn đã hủy — khoản nhận chưa gắn với đơn cần kiểm tra.';
  if (
    payment.refunds.some(
      (refund) => refund.status === 'PENDING_REVIEW' || refund.status === 'PARTIALLY_REFUNDED',
    )
  )
    return 'Có hồ sơ hoàn tiền đang chờ xử lý.';
  if (payment.status === 'PENDING') return 'Đang chờ kết quả xác minh.';
  if (payment.status === 'FAILED') {
    const failureCode = [...payment.attempts]
      .reverse()
      .find((attempt) => typeof attempt.failureCode === 'string')?.failureCode;
    return failureCode === 'SIMULATED_FAILURE'
      ? 'Lần thử mô phỏng đã thất bại.'
      : 'Lần thử thanh toán đã thất bại.';
  }
  if (payment.status === 'EXPIRED') return 'Đơn đã hết hạn thanh toán.';
  return null;
}

function receivedAmount(payment: AdminPaymentDto): string {
  if (payment.receipts.length === 0) return payment.verifiedReceivedAmountVnd;
  return payment.receipts
    .reduce((total, receipt) => {
      if (
        receipt.currency !== 'VND' ||
        typeof receipt.amountVnd !== 'string' ||
        !/^(0|[1-9]\d*)$/.test(receipt.amountVnd)
      )
        return total;
      return total + BigInt(receipt.amountVnd);
    }, 0n)
    .toString();
}

function paymentRowStatus(payment: AdminPaymentDto): {
  label: string;
  tone: 'neutral' | 'positive' | 'attention' | 'negative';
} {
  if (
    needsPaymentReconciliation({
      orderStatus: payment.order.status,
      receipts: payment.receipts,
      reconciliations: payment.reconciliations,
    })
  ) {
    return { label: 'Cần đối soát', tone: 'attention' };
  }
  return { label: paymentStatusLabel(payment.status), tone: paymentStatusTone(payment.status) };
}

export default function AdminPaymentsPage() {
  const toast = useToast();
  const { paymentId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const q = searchParams.get('q') ?? '';
  const statusQuery = searchParams.get('status') ?? 'all';
  const methodQuery = searchParams.get('method') ?? 'all';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const pageSize = readAdminPageSize(searchParams.get('limit'));
  const [draft, setDraft] = useListFilterDraft({ q, status: statusQuery, method: methodQuery, from, to });
  const [list, setList] = useState<AdminPaymentPage | null>(null);
  const [detail, setDetail] = useState<AdminPaymentDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<string[]>([]);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const requestVersion = useRef(0);
  const exceptionKeys = useRef<Record<string, string>>({});

  useEffect(
    () => setDraft({ q, status: statusQuery, method: methodQuery, from, to }),
    [q, statusQuery, methodQuery, from, to, setDraft],
  );

  const load = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setLoading(true);
    setError('');
    try {
      if (paymentId) {
        const result = await getAdminPayment(paymentId);
        if (requestId !== requestVersion.current) return;
        setDetail(result);
        setList(null);
      } else {
        const result = await getAdminPayments({
          page,
          limit: pageSize,
          q: q || undefined,
          status: statusQuery === 'all' ? undefined : statusQuery,
          method: methodQuery === 'all' ? undefined : methodQuery,
          from: from || undefined,
          to: to || undefined,
        });
        if (requestId !== requestVersion.current) return;
        setList(result);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
        setDetail(null);
      }
    } catch (reason) {
      if (requestId !== requestVersion.current) return;
      setList(null);
      setDetail(null);
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được dữ liệu thanh toán.');
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, [paymentId, page, pageSize, q, statusQuery, methodQuery, from, to, setSearchParams]);

  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load, reloadKey]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...draft, q: draft.q.trim() };
    setDraft(next);
    patchListQuery(setSearchParams, {
      q: next.q || undefined,
      status: next.status === 'all' ? undefined : next.status,
      method: next.method === 'all' ? undefined : next.method,
      from: next.from || undefined,
      to: next.to || undefined,
    });
  }

  function clearFilters() {
    setDraft({ q: '', status: 'all', method: 'all', from: '', to: '' });
    patchListQuery(setSearchParams, {
      q: undefined,
      status: undefined,
      method: undefined,
      from: undefined,
      to: undefined,
    });
  }

  async function createExceptionRefund(eventId: string) {
    if (!detail || working) return;
    setWorking(true);
    setError('');
    exceptionKeys.current[eventId] ??= `vnpay-exception-${crypto.randomUUID()}`;
    try {
      const result = await createVnpayExceptionRefund(detail.id, {
        eventId,
        expectedOrderVersion: detail.order.version,
        expectedPaymentVersion: detail.version,
        idempotencyKey: exceptionKeys.current[eventId]!,
      });
      toast.success({ title: 'Đã cập nhật đối soát', message: 'Đã tạo hồ sơ hoàn tiền.' });
      setNotice(`Đã tạo hồ sơ hoàn ${result.refundCaseId}. Tiền chưa được ghi nhận là đã hoàn.`);
      delete exceptionKeys.current[eventId];
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa tạo được hồ sơ hoàn.');
    } finally {
      setWorking(false);
    }
  }

  async function reconcile() {
    if (!detail || selectedReceiptIds.length === 0 || working) return;
    setWorking(true);
    setError('');
    try {
      const result = await reconcileAdminPayment(detail.id, {
        receiptEventIds: selectedReceiptIds,
        expectedOrderVersion: detail.order.version,
        expectedPaymentVersion: detail.version,
      });
      toast.success({ title: 'Đã cập nhật đối soát', message: 'Đã ghi nhận quyết định đối soát.' });
      setNotice(
        `Đã ghi nhận quyết định đối soát. Tổng khoản nhận được dùng: ${formatVnd(result.eligibleTotalVnd)}.`,
      );
      setSelectedReceiptIds([]);
      await load();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Chưa đối soát được giao dịch.';
      await load();
      setError(message);
    } finally {
      setWorking(false);
    }
  }

  const attentionReason = detail ? paymentAttentionReason(detail) : null;
  const selectedReceipts =
    detail?.receipts.filter(
      (receipt) =>
        selectedReceiptIds.includes(safeText(receipt.id)) &&
        isEligibleReceiptForOnTimeReconciliation(receipt, detail.paymentDueAt, detail.verificationEndsAt),
    ) ?? [];
  const selectedTotal = selectedReceipts.reduce(
    (sum, receipt) => sum + BigInt(String(receipt.amountVnd)),
    0n,
  );
  const due = detail ? BigInt(detail.amountDueVnd) : 0n;
  const difference = selectedTotal - due;
  const recordedReceipts = detail ? BigInt(receivedAmount(detail)) : 0n;
  const allocatedToOrder = detail ? BigInt(detail.verifiedReceivedAmountVnd) : 0n;
  const unallocatedReceipts = recordedReceipts > allocatedToOrder ? recordedReceipts - allocatedToOrder : 0n;
  const detailIsSample = Boolean(
    detail && isDemoFinancialFixture(detail.demoOnly, detail.method, detail.providerId),
  );
  const detailNeedsReconciliation = Boolean(
    detail &&
    needsPaymentReconciliation({
      orderStatus: detail.order.status,
      receipts: detail.receipts,
      reconciliations: detail.reconciliations,
    }),
  );
  const title = paymentId ? `Thanh toán ${detail?.order.orderCode ?? ''}`.trim() : 'Thanh toán và đối soát';

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeading
          icon={<CreditCard className="size-4" />}
          title={title}
          titleId="admin-payments-heading"
          description="Tra cứu số tiền, trạng thái và các khoản cần đối soát."
          level="h1"
          className="mb-0"
        />
        {paymentId && detail ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="min-h-11">
              <Link
                to={`/admin/orders/${encodeURIComponent(detail.order.id)}?q=${encodeURIComponent(detail.order.orderCode)}`}
              >
                Xem đơn hàng
              </Link>
            </Button>
            <Link
              to={`/admin/payments${location.search}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-sm px-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              Hàng đợi thanh toán
            </Link>
          </div>
        ) : paymentId ? (
          <Link
            to={`/admin/payments${location.search}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            Hàng đợi thanh toán
          </Link>
        ) : null}
      </div>
      {paymentId && error && (
        <FormMessage
          title="Chưa tải hoặc cập nhật được thanh toán"
          message={error}
          action={
            <Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
              Tải lại
            </Button>
          }
        />
      )}
      {detailIsSample && (
        <FormMessage
          title="Dữ liệu mẫu — mô phỏng"
          message="Các khoản tiền trong hồ sơ này chỉ để kiểm tra giao diện. Không có giao dịch thật và không thể đối soát như tiền ngân hàng."
          variant="info"
        />
      )}
      {notice && <FormMessage variant="info" title="Đã cập nhật đối soát" message={notice} />}
      {paymentId && loading && <LoadingStatus>Đang tải dữ liệu thanh toán…</LoadingStatus>}

      {!paymentId && (
        <>
          <ListSearchForm
            id="admin-payment-search"
            label="Tìm theo mã đơn"
            value={draft.q}
            maxLength={80}
            placeholder="Nhập mã đơn"
            onChange={(value) => setDraft((current) => ({ ...current, q: value }))}
            onSubmit={applyFilters}
            onClear={clearFilters}
            className="border border-line bg-surface p-4"
            fieldsClassName="sm:grid-cols-2 xl:grid-cols-5"
          >
            <FormField id="admin-payment-status" label="Trạng thái thanh toán">
              <Select
                value={draft.status}
                onValueChange={(status) => setDraft((current) => ({ ...current, status }))}
              >
                <SelectTrigger id="admin-payment-status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả</SelectItem>
                  {['UNPAID', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED'].map((item) => (
                    <SelectItem key={item} value={item}>
                      {paymentStatusLabel(item)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="admin-payment-method" label="Phương thức">
              <Select
                value={draft.method}
                onValueChange={(method) => setDraft((current) => ({ ...current, method }))}
              >
                <SelectTrigger id="admin-payment-method" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả</SelectItem>
                  <SelectItem value="COD">Thanh toán khi nhận hàng</SelectItem>
                  <SelectItem value="VNPAY">VNPAY</SelectItem>
                  <SelectItem value="BANK_TRANSFER">Chuyển khoản</SelectItem>
                  <SelectItem value="LOCAL_SIMULATOR">Thanh toán mô phỏng</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="admin-payment-from" label="Tạo từ ngày">
              <Input
                id="admin-payment-from"
                type="date"
                value={draft.from}
                onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))}
              />
            </FormField>
            <FormField id="admin-payment-to" label="Tạo đến ngày">
              <Input
                id="admin-payment-to"
                type="date"
                value={draft.to}
                onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))}
              />
            </FormField>
          </ListSearchForm>
          <div className="min-w-0 border border-line bg-surface p-4 sm:p-6">
            <div className="w-full overflow-x-auto border-y border-line">
              <table className="w-full min-w-[58rem] table-fixed border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-secondary-text">
                  <tr>
                    <th scope="col" className="w-[18%] px-2 py-3 font-medium">
                      Mã đơn
                    </th>
                    <th scope="col" className="w-[14%] px-2 py-3 font-medium">
                      Phương thức
                    </th>
                    <th scope="col" className="w-[12%] px-2 py-3 font-medium">
                      Phải thu
                    </th>
                    <th scope="col" className="w-[12%] px-2 py-3 font-medium">
                      Đã nhận
                    </th>
                    <th scope="col" className="w-[14%] px-2 py-3 font-medium">
                      Trạng thái
                    </th>
                    <th scope="col" className="w-[15%] px-2 py-3 font-medium">
                      Cần xử lý
                    </th>
                    <th scope="col" className="w-[15%] px-2 py-3 text-right font-medium">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="p-4">
                        <LoadingStatus>Đang tải dữ liệu thanh toán…</LoadingStatus>
                      </td>
                    </tr>
                  ) : error ? (
                    <tr>
                      <td colSpan={7} className="p-4">
                        <FormMessage
                          title="Chưa tải được thanh toán"
                          message={error}
                          action={
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setReloadKey((value) => value + 1)}
                            >
                              Tải lại
                            </Button>
                          }
                        />
                      </td>
                    </tr>
                  ) : list?.payments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-4 text-secondary-text">
                        Chưa có khoản thanh toán phù hợp.
                      </td>
                    </tr>
                  ) : (
                    list?.payments.map((item) => {
                      const status = paymentRowStatus(item);
                      const local = isLocalSimulator(item.method, item.providerId);
                      const sample = isDemoFinancialFixture(item.demoOnly, item.method, item.providerId);
                      return (
                        <tr key={item.id}>
                          <td className="break-all px-2 py-4">
                            <Link
                              to={`/admin/orders/${encodeURIComponent(item.order.id)}?q=${encodeURIComponent(item.order.orderCode)}`}
                              className="font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            >
                              {item.order.orderCode}
                            </Link>
                            <span className="mt-1 block text-xs text-secondary-text">
                              Đơn: {orderStatusLabel(item.order.status)}
                            </span>
                            {sample && (
                              <span className="mt-2 block">
                                <AdminStatusBadge>Dữ liệu mẫu — mô phỏng</AdminStatusBadge>
                              </span>
                            )}
                            {local && !sample && (
                              <span className="mt-2 block">
                                <AdminStatusBadge>Thanh toán mô phỏng</AdminStatusBadge>
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-4 text-ink">
                            {paymentMethodLabel(item.method)}
                            {sample && (
                              <span className="mt-1 block text-xs text-secondary-text">
                                Không phải giao dịch thật
                              </span>
                            )}
                            {local && !sample && (
                              <span className="mt-1 block text-xs text-secondary-text">
                                Không dùng tiền thật
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-4 font-medium tabular-nums text-ink">
                            {formatVnd(item.amountDueVnd)}
                          </td>
                          <td className="px-2 py-4 font-medium tabular-nums text-ink">
                            {formatVnd(receivedAmount(item))}
                          </td>
                          <td className="px-2 py-4">
                            <AdminStatusBadge tone={status.tone}>{status.label}</AdminStatusBadge>
                          </td>
                          <td className="px-2 py-4 text-sm leading-5 text-secondary-text">
                            {paymentAttentionReason(item) ?? 'Không có việc cần xử lý.'}
                          </td>
                          <td className="px-2 py-3 text-right">
                            <AdminTableActions
                              recordLabel={`Thanh toán đơn ${item.order.orderCode}`}
                              primary={
                                <Button asChild variant="outline">
                                  <Link
                                    to={`/admin/payments/${encodeURIComponent(item.id)}${location.search}`}
                                  >
                                    Chi tiết
                                  </Link>
                                </Button>
                              }
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {!loading && !error && list && (
              <ListPagination
                page={list.page}
                pageSize={list.limit}
                totalItems={list.totalItems}
                label="khoản thanh toán"
                alwaysShowControls
                pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
                onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit }, 'page')}
                onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
              />
            )}
          </div>
        </>
      )}

      {paymentId && !loading && detail && (
        <>
          <section className="grid gap-4 border border-line bg-surface p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-sm text-secondary-text">Đơn hàng</p>
                <Link
                  to={`/admin/orders/${encodeURIComponent(detail.order.id)}?q=${encodeURIComponent(detail.order.orderCode)}`}
                  className="mt-1 inline-flex min-h-11 items-center font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Xem đơn hàng {detail.order.orderCode}
                </Link>
                <p className="mt-1 text-sm text-secondary-text">
                  Trạng thái đơn:{' '}
                  <AdminStatusBadge tone={orderStatusTone(detail.order.status)}>
                    {orderStatusLabel(detail.order.status)}
                  </AdminStatusBadge>
                </p>
              </div>
              <div>
                <p className="text-sm text-secondary-text">Trạng thái thanh toán</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <AdminStatusBadge tone={paymentStatusTone(detail.status)}>
                    {paymentStatusLabel(detail.status)}
                  </AdminStatusBadge>
                  {detailNeedsReconciliation && (
                    <AdminStatusBadge tone="attention">Cần đối soát</AdminStatusBadge>
                  )}
                  {detailIsSample && <AdminStatusBadge>Dữ liệu mẫu — mô phỏng</AdminStatusBadge>}
                </div>
                <p className="mt-2 text-sm text-ink">{paymentMethodLabel(detail.method)}</p>
              </div>
            </div>
            <div className="grid gap-3">
              <h2 className="text-base font-semibold text-ink">Tóm tắt thanh toán</h2>
              <AdminFinancialMetrics
                columns="four"
                label="Tóm tắt thanh toán"
                items={[
                  { label: 'Phải thu', value: formatVnd(detail.amountDueVnd) },
                  { label: 'Khoản nhận đã xác minh', value: formatVnd(receivedAmount(detail)) },
                  { label: 'Đã phân bổ cho đơn', value: formatVnd(detail.verifiedReceivedAmountVnd) },
                  {
                    label: 'Chưa phân bổ',
                    value: formatVnd(unallocatedReceipts.toString()),
                    description:
                      unallocatedReceipts > 0n
                        ? 'Khoản nhận này chưa được tính vào tiền đã phân bổ.'
                        : undefined,
                    emphasis: unallocatedReceipts > 0n,
                  },
                ]}
              />
            </div>
            {detail.method !== 'COD' && (
              <dl className="grid gap-3 border-t border-line pt-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-secondary-text">Hạn thanh toán · 15 phút</dt>
                  <dd className="mt-1 text-ink">{formatTimestamp(detail.paymentDueAt)}</dd>
                </div>
                <div>
                  <dt className="text-secondary-text">Kết thúc xác minh · thêm 5 phút</dt>
                  <dd className="mt-1 text-ink">{formatTimestamp(detail.verificationEndsAt)}</dd>
                </div>
              </dl>
            )}
            {(attentionReason || unallocatedReceipts > 0n) && (
              <div>
                <p className="text-sm text-secondary-text">Lý do cần xử lý</p>
                <p className="mt-1 text-sm leading-6 text-ink">
                  {attentionReason ??
                    'Có khoản nhận chưa phân bổ; ADMIN cần xem receipt và đối soát theo điều kiện của đơn.'}
                </p>
              </div>
            )}
            {detail.order.status === 'CANCELLED' && detail.receipts.length > 0 && (
              <p
                role="status"
                className="border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink"
              >
                Đơn đã hủy. Khoản đã thu vẫn được lưu để tra cứu; xem{' '}
                <Link
                  to={`/admin/refunds?refunds_q=${encodeURIComponent(detail.order.orderCode)}`}
                  className="text-forest underline underline-offset-4"
                >
                  Hoàn tiền
                </Link>{' '}
                để kiểm tra khoản đã hoàn và còn phải hoàn. Đơn không được mở lại.
              </p>
            )}
          </section>

          {detail.refunds.length > 0 && (
            <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
              <h2 className="text-lg font-semibold text-ink">Hồ sơ hoàn liên quan</h2>
              <ul className="grid gap-3 p-0">
                {detail.refunds.map((refund) => (
                  <li
                    key={String(refund.id)}
                    className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <AdminStatusBadge tone={refundStatusTone(String(refund.status))}>
                        {refundStatusLabel(String(refund.status), refund.demoOnly === true)}
                      </AdminStatusBadge>
                      {(detailIsSample || refund.demoOnly === true) && (
                        <AdminStatusBadge>Hoàn mô phỏng</AdminStatusBadge>
                      )}
                      <span className="text-sm tabular-nums text-ink">
                        Còn {formatVnd(String(refund.remainingAmountVnd))}
                      </span>
                    </div>
                    <Button asChild variant="outline" className="min-h-11">
                      <Link
                        to={`/admin/refunds/${encodeURIComponent(String(refund.id))}?q=${encodeURIComponent(detail.order.orderCode)}`}
                      >
                        Mở hồ sơ hoàn
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
            <div>
              <h2 className="text-lg font-semibold text-ink">Lần thử thanh toán</h2>
              <p className="mt-1 text-sm text-secondary-text">
                Các yêu cầu thanh toán được theo dõi riêng với khoản tiền đã nhận.
              </p>
            </div>
            {detail.attempts.length === 0 && (
              <p className="text-sm text-secondary-text">Chưa có lần thử thanh toán.</p>
            )}
            {detail.attempts.map((attempt, index) => (
              <article key={safeText(attempt.id)} className="border-t border-line pt-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="m-0 font-medium text-ink">Lần thử {index + 1}</h3>
                  <AdminStatusBadge
                    tone={
                      attempt.status === 'SUCCEEDED_VERIFIED'
                        ? 'positive'
                        : attempt.status === 'FAILED_CONFIRMED' || attempt.status === 'EXPIRED'
                          ? 'negative'
                          : 'attention'
                    }
                  >
                    {safeText(attempt.status) === 'PENDING'
                      ? 'Chờ xác minh'
                      : safeText(attempt.status) === 'UNKNOWN'
                        ? 'Chưa rõ kết quả'
                        : safeText(attempt.status) === 'FAILED_CONFIRMED'
                          ? 'Thất bại đã xác minh'
                          : safeText(attempt.status) === 'SUCCEEDED_VERIFIED'
                            ? 'Đã xác minh'
                            : safeText(attempt.status)}
                  </AdminStatusBadge>
                </div>
                <dl className="mt-2 grid gap-2 text-secondary-text sm:grid-cols-2">
                  <div>
                    <dt className="text-xs">Mã lần thử</dt>
                    <dd className="mt-1 break-all text-ink">{safeText(attempt.attemptId)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs">Mã giao dịch nhà cung cấp</dt>
                    <dd className="mt-1 break-all text-ink">
                      {safeText(attempt.providerTransactionId ?? attempt.providerRequestReference)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs">Bắt đầu</dt>
                    <dd className="mt-1 text-ink">
                      {formatTimestamp(
                        typeof attempt.submittedAt === 'string'
                          ? attempt.submittedAt
                          : typeof attempt.createdAt === 'string'
                            ? attempt.createdAt
                            : null,
                      )}
                    </dd>
                  </div>
                  {typeof attempt.failureCode === 'string' && (
                    <div>
                      <dt className="text-xs">Kết quả</dt>
                      <dd className="mt-1 text-ink">
                        {attempt.failureCode === 'SIMULATED_FAILURE'
                          ? 'Lần thử mô phỏng thất bại'
                          : attempt.failureCode === 'SIMULATED_UNKNOWN'
                            ? 'Chưa rõ kết quả mô phỏng'
                            : 'Có mã lỗi được ghi nhận'}
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            ))}
          </section>

          <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
            <div>
              <h2 className="text-lg font-semibold text-ink">Khoản tiền đã nhận</h2>
              <p className="mt-1 text-sm text-secondary-text">
                Thời điểm nhận và thời điểm xác minh là hai mốc riêng.
              </p>
            </div>
            {detail.receipts.length === 0 && (
              <p className="text-sm text-secondary-text">Chưa có khoản tiền nhận được ghi nhận.</p>
            )}
            {detail.receipts.map((receipt, index) => {
              const receivedLate =
                typeof receipt.receivedAt === 'string' &&
                !!detail.paymentDueAt &&
                Date.parse(receipt.receivedAt) >= Date.parse(detail.paymentDueAt);
              const needsReconciliation = receipt.claimState === 'RECONCILIATION';
              return (
                <article key={safeText(receipt.id)} className="border-t border-line pt-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="m-0 font-medium text-ink">Khoản nhận {index + 1}</h3>
                    <AdminStatusBadge
                      tone={
                        needsReconciliation
                          ? 'attention'
                          : receipt.claimState === 'CLAIMED'
                            ? 'positive'
                            : 'neutral'
                      }
                    >
                      {needsReconciliation
                        ? 'Cần đối soát'
                        : receipt.claimState === 'CLAIMED'
                          ? 'Đã gắn với đơn'
                          : 'Chưa gắn với đơn'}
                    </AdminStatusBadge>
                    {receivedLate && <AdminStatusBadge tone="attention">Tiền về muộn</AdminStatusBadge>}
                  </div>
                  <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-secondary-text">Số tiền</dt>
                      <dd className="mt-1 font-medium tabular-nums text-ink">
                        {typeof receipt.amountVnd === 'string'
                          ? formatVnd(receipt.amountVnd)
                          : 'Chưa có số tiền'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-secondary-text">Mã tham chiếu / nội dung</dt>
                      <dd className="mt-1 break-all text-ink">
                        {safeText(
                          receipt.bankReference ?? receipt.providerTransactionId ?? receipt.orderMemo,
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-secondary-text">Tiền nhận lúc</dt>
                      <dd className="mt-1 text-ink">
                        {formatTimestamp(typeof receipt.receivedAt === 'string' ? receipt.receivedAt : null)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-secondary-text">Thông báo đến lúc</dt>
                      <dd className="mt-1 text-ink">
                        {formatTimestamp(
                          typeof receipt.notificationReceivedAt === 'string'
                            ? receipt.notificationReceivedAt
                            : null,
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-secondary-text">Xác minh lúc</dt>
                      <dd className="mt-1 text-ink">
                        {formatTimestamp(typeof receipt.verifiedAt === 'string' ? receipt.verifiedAt : null)}
                      </dd>
                    </div>
                  </dl>
                  {receipt.provider === 'VNPAY' && (
                    <p className="mt-3 text-sm text-secondary-text">
                      Thời điểm VNPAY gửi: {safeText(receipt.rawProviderPaidAt)} — chưa được xác minh nguồn
                      thời gian.
                    </p>
                  )}
                  {(needsReconciliation || receivedLate || typeof receipt.reasonCode === 'string') && (
                    <p className="mt-3 border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink">
                      {receiptReasonLabel(receipt.reasonCode)}
                    </p>
                  )}
                  {detail.method === 'VNPAY' &&
                    detail.order.status === 'CANCELLED' &&
                    needsReconciliation &&
                    typeof receipt.id === 'string' && (
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-3"
                        disabled={working}
                        onClick={() => void createExceptionRefund(String(receipt.id))}
                      >
                        {working ? 'Đang xử lý…' : 'Tạo hồ sơ hoàn thủ công'}
                      </Button>
                    )}
                </article>
              );
            })}
          </section>

          {(detail.method === 'BANK_TRANSFER' ||
            detail.reconciliations.length > 0 ||
            detailNeedsReconciliation) && (
            <section className="grid gap-4 border border-line bg-surface p-5 sm:p-6">
              <div>
                <h2 className="text-lg font-semibold text-ink">Đối soát</h2>
                <p className="mt-1 text-sm text-secondary-text">
                  {detail.method === 'BANK_TRANSFER'
                    ? 'Chọn khoản nhận cần kiểm tra trước khi xác nhận thanh toán.'
                    : detail.order.status === 'CANCELLED'
                      ? 'Khoản nhận bất thường cần kiểm tra riêng; không mở lại đơn đã hủy.'
                      : 'Lịch sử và khoản nhận bất thường cần kiểm tra riêng.'}
                </p>
              </div>
              {detail.reconciliations.length > 0 && (
                <ul className="grid gap-3 p-0">
                  {detail.reconciliations.map((item) => {
                    const total = BigInt(String(item.verifiedReceiptTotalVnd));
                    const amountDue = BigInt(String(item.amountDueVnd));
                    return (
                      <li key={safeText(item.id)} className="list-none border-t border-line pt-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <AdminStatusBadge
                            tone={
                              item.status === 'CONFIRMED_PAID'
                                ? 'positive'
                                : item.status === 'OPEN'
                                  ? 'attention'
                                  : 'neutral'
                            }
                          >
                            {reconciliationStatusLabel(item.status)}
                          </AdminStatusBadge>
                          {typeof item.resolution === 'string' && (
                            <span className="text-sm text-secondary-text">
                              {reconciliationStatusLabel(item.resolution)}
                            </span>
                          )}
                        </div>
                        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                          <div>
                            <dt className="text-xs text-secondary-text">Đã phân bổ cho đơn</dt>
                            <dd className="mt-1 font-medium tabular-nums text-ink">
                              {formatVnd(String(item.verifiedReceiptTotalVnd))}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-secondary-text">Số phải thu</dt>
                            <dd className="mt-1 tabular-nums text-ink">
                              {formatVnd(String(item.amountDueVnd))}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-secondary-text">Phần dư</dt>
                            <dd className="mt-1 tabular-nums text-ink">
                              {formatVnd(String(item.surplusVnd))}
                            </dd>
                          </div>
                        </dl>
                        <p className="mt-2 text-sm text-secondary-text">
                          {typeof item.reason === 'string'
                            ? item.reason === 'PD05_SURPLUS'
                              ? 'Có khoản thu vượt số phải trả.'
                              : 'Có khoản nhận được ADMIN xem xét.'
                            : `Còn thiếu ${formatVnd((amountDue > total ? amountDue - total : 0n).toString())}.`}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
              {detail.method !== 'BANK_TRANSFER' && (
                <p role="status" className="border-t border-line pt-3 text-sm leading-6 text-secondary-text">
                  Chỉ chuyển khoản trực tiếp được ghép khoản nhận thủ công. Khoản VNPAY cần kiểm tra được xử
                  lý riêng, không xác nhận lại đơn đã hủy.
                </p>
              )}
              {detail.method === 'BANK_TRANSFER' && detail.receipts.length > 0 && (
                <fieldset className="grid gap-2 border-t border-line pt-4">
                  <legend className="font-medium text-ink">Chọn khoản nhận cần đối soát</legend>
                  {detail.receipts.map((receipt) => {
                    const id = safeText(receipt.id);
                    const eligible = isEligibleReceiptForOnTimeReconciliation(
                      receipt,
                      detail.paymentDueAt,
                      detail.verificationEndsAt,
                    );
                    const receivedLate =
                      typeof receipt.receivedAt === 'string' &&
                      !!detail.paymentDueAt &&
                      Date.parse(receipt.receivedAt) >= Date.parse(detail.paymentDueAt);
                    const receiptAmount =
                      typeof receipt.amountVnd === 'string' && /^[1-9]\d*$/.test(receipt.amountVnd)
                        ? formatVnd(receipt.amountVnd)
                        : 'Chưa rõ số tiền';
                    return (
                      <label
                        key={id}
                        className={`flex min-h-11 items-start gap-3 border p-3 text-sm ${eligible ? 'border-line bg-surface text-ink' : 'border-line bg-surface-muted text-secondary-text'}`}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Chọn khoản nhận ${id}`}
                          disabled={!eligible || working}
                          checked={selectedReceiptIds.includes(id)}
                          onChange={(event) =>
                            setSelectedReceiptIds((current) =>
                              event.target.checked ? [...current, id] : current.filter((item) => item !== id),
                            )
                          }
                        />
                        <span className="min-w-0">
                          {safeText(receipt.orderMemo)} · {receiptAmount}
                          {receivedLate && (
                            <span className="mt-1 block">
                              Tiền nhận từ hạn thanh toán trở đi — không được cộng vào số xác nhận đơn.
                            </span>
                          )}
                          {!eligible && !receivedLate && (
                            <span className="mt-1 block">Khoản nhận này chưa đủ điều kiện để phân bổ.</span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              )}
              {selectedReceiptIds.length > 0 && (
                <dl aria-live="polite" className="grid gap-2 border-t border-line pt-3 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-secondary-text">Tổng khoản nhận được chọn</dt>
                    <dd className="m-0 font-medium tabular-nums text-ink">
                      {formatVnd(selectedTotal.toString())}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-secondary-text">Số phải thu</dt>
                    <dd className="m-0 font-medium tabular-nums text-ink">
                      {formatVnd(detail.amountDueVnd)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-secondary-text">Phần dư</dt>
                    <dd className="m-0 font-medium tabular-nums text-ink">
                      {formatVnd((difference > 0n ? difference : 0n).toString())}
                    </dd>
                  </div>
                  <p className="text-xs leading-5 text-secondary-text">
                    Tổng hiển thị để ADMIN rà soát; quyết định cuối cùng theo khoản nhận và thời hạn đã lưu.
                  </p>
                </dl>
              )}
              {detail.method === 'BANK_TRANSFER' && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={working || selectedReceiptIds.length === 0 || detail.order.status === 'CANCELLED'}
                  onClick={() => void reconcile()}
                >
                  {working ? 'Đang đối soát…' : 'Gửi quyết định đối soát'}
                </Button>
              )}
              {detail.order.status === 'CANCELLED' && (
                <p role="status" className="text-sm leading-6 text-secondary-text">
                  Đơn đã hủy; hồ sơ này không thể mở lại đơn hoặc giữ hàng.
                </p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
