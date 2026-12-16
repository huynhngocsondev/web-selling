import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  AuthApiError,
  getAdminPayment,
  getAdminRefund,
  getAdminRefundWorkspace,
  recordAdminRefundTransfer,
  refundEvidenceUrl,
  type AdminPaymentDto,
  type AdminRefundDto,
  type AdminRefundWorkspacePage,
} from '../api';
import AdminStatusBadge from '../components/AdminStatusBadge';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { ADMIN_PAGE_SIZE_OPTIONS, readAdminPageSize, readPositivePage } from '../lib/list-query';
import useListFilterDraft from '../lib/useListFilterDraft';
import {
  formatTimestamp,
  formatVnd,
  isDemoFinancialFixture,
  orderStatusLabel,
  orderStatusTone,
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
  refundReasonLabel,
  refundStatusLabel,
  refundStatusTone,
} from './admin-financial-utils';
import RefundAttemptPanel from './RefundAttemptPanel';
import AdminRefundEvidencePicker, { type RefundEvidenceDraft } from './AdminRefundEvidencePicker';
import RefundWorkflowSteps from './RefundWorkflowSteps';

function safeText(value: unknown): string {
  return typeof value === 'string' && value ? value : 'Chưa có thông tin';
}

function formatMaybeVnd(value: unknown): string {
  return typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value) ? formatVnd(value) : 'Chưa rõ số tiền';
}

function receiptAmountTotal(payment: AdminPaymentDto | null): bigint | null {
  if (!payment) return null;
  return payment.receipts.reduce((total, receipt) => {
    if (
      receipt.currency !== 'VND' ||
      typeof receipt.amountVnd !== 'string' ||
      !/^(0|[1-9]\d*)$/.test(receipt.amountVnd)
    )
      return total;
    return total + BigInt(receipt.amountVnd);
  }, 0n);
}

type RefundTab = 'refunds' | 'returns';
const requestStatusText: Record<string, string> = {
  SUBMITTED: 'Chờ duyệt',
  REVIEWING: 'Đang xét duyệt',
  WAITING_RETURN: 'Chờ nhận hàng',
  INSPECTING: 'Đang kiểm tra',
  REFUND_PENDING: 'Đã kiểm tra · chờ hoàn',
  COMPLETED: 'Đã xử lý',
  REJECTED: 'Đã từ chối',
};
const refundRecordStatusText: Record<string, string> = {
  PENDING_REVIEW: 'Chờ xử lý',
  PENDING: 'Chờ hoàn tiền',
  PARTIALLY_REFUNDED: 'Hoàn một phần',
  REFUNDED: 'Đã hoàn đủ',
};
const pageKeys = (tab: RefundTab) =>
  tab === 'returns'
    ? {
        q: 'returns_q',
        status: 'returns_status',
        reason: 'returns_reason',
        from: 'returns_from',
        to: 'returns_to',
        page: 'returns_page',
        limit: 'returns_limit',
      }
    : {
        q: 'refunds_q',
        status: 'refunds_status',
        reason: 'refunds_kind',
        from: 'refunds_from',
        to: 'refunds_to',
        page: 'refunds_page',
        limit: 'refunds_limit',
      };

export default function AdminRefundsPage() {
  const toast = useToast();
  const { refundCaseId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: RefundTab = 'refunds';
  const refundKeys = pageKeys('refunds');
  const currentKeys = pageKeys(tab);
  const q = searchParams.get(currentKeys.q) ?? '';
  const statusQuery = searchParams.get(currentKeys.status) ?? 'all';
  const reasonQuery = searchParams.get(currentKeys.reason) ?? 'all';
  const from = searchParams.get(currentKeys.from) ?? '';
  const to = searchParams.get(currentKeys.to) ?? '';
  const page = readPositivePage(searchParams.get(currentKeys.page));
  const pageSize = readAdminPageSize(searchParams.get(currentKeys.limit));
  const [refundDraft, setRefundDraft] = useListFilterDraft({
    q: searchParams.get(refundKeys.q) ?? '',
    status: searchParams.get(refundKeys.status) ?? 'all',
    reason: searchParams.get(refundKeys.reason) ?? 'all',
    from: searchParams.get(refundKeys.from) ?? '',
    to: searchParams.get(refundKeys.to) ?? '',
  });
  const [list, setList] = useState<AdminRefundWorkspacePage | null>(null);
  const [detail, setDetail] = useState<AdminRefundDto | null>(null);
  const [sourcePayment, setSourcePayment] = useState<AdminPaymentDto | null>(null);
  const [sourcePaymentError, setSourcePaymentError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [amountVnd, setAmountVnd] = useState('');
  const [refundMethod, setRefundMethod] = useState<'' | 'BANK_TRANSFER' | 'CASH'>('');
  const [transferReference, setTransferReference] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [refundEvidence, setRefundEvidence] = useState<RefundEvidenceDraft[]>([]);
  const [refundConfirmed, setRefundConfirmed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const transferKey = useRef<string | null>(null);
  const [providerBlocked, setProviderBlocked] = useState(true);
  const triggerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const requestVersion = useRef(0);

  useEffect(() => {
    const normalized = new URLSearchParams(searchParams);
    let changed = false;
    for (const field of ['q', 'status', 'kind', 'from', 'to', 'page', 'limit']) {
      const legacyKey = `returns_${field}`;
      const currentKey = `refunds_${field}`;
      if (normalized.has(legacyKey)) {
        if (!normalized.has(currentKey)) normalized.set(currentKey, normalized.get(legacyKey) ?? '');
        normalized.delete(legacyKey);
        changed = true;
      }
    }
    if (normalized.has('tab')) {
      normalized.delete('tab');
      changed = true;
    }
    if (changed) {
      setSearchParams(normalized, { replace: true });
      return;
    }
    setRefundDraft({
      q: searchParams.get(refundKeys.q) ?? '',
      status: searchParams.get(refundKeys.status) ?? 'all',
      reason: searchParams.get(refundKeys.reason) ?? 'all',
      from: searchParams.get(refundKeys.from) ?? '',
      to: searchParams.get(refundKeys.to) ?? '',
    });
  }, [
    setSearchParams,
    searchParams,
    refundKeys.from,
    refundKeys.q,
    refundKeys.reason,
    refundKeys.status,
    refundKeys.to,
    setRefundDraft,
  ]);
  useEffect(() => {
    setAmountVnd('');
    setRefundMethod('');
    setTransferReference('');
    setRefundNote('');
    setRefundEvidence([]);
    setRefundConfirmed(false);
    setConfirmOpen(false);
  }, [refundCaseId]);

  const load = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setLoading(true);
    setError('');
    setSourcePaymentError('');
    try {
      if (refundCaseId) {
        const refund = await getAdminRefund(refundCaseId);
        if (requestId !== requestVersion.current) return;
        setDetail(refund);
        setList(null);
        try {
          const payment = await getAdminPayment(refund.payment.id);
          if (requestId !== requestVersion.current) return;
          setSourcePayment(payment);
        } catch {
          if (requestId !== requestVersion.current) return;
          setSourcePayment(null);
          setSourcePaymentError(
            'Chưa tải được chi tiết giao dịch nguồn. Mã giao dịch thanh toán vẫn được giữ để tra cứu.',
          );
        }
      } else {
        const result = await getAdminRefundWorkspace({
          page,
          limit: pageSize,
          q: q || undefined,
          status: statusQuery === 'all' ? undefined : statusQuery,
          kind: reasonQuery === 'all' ? undefined : (reasonQuery as 'CASE' | 'RETURN'),
          from: from || undefined,
          to: to || undefined,
        });
        if (requestId !== requestVersion.current) return;
        setList(result);
        if (result.page !== page)
          setSearchParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.set(refundKeys.page, String(result.page));
              return next;
            },
            { replace: true },
          );
        setDetail(null);
        setSourcePayment(null);
      }
    } catch (reason) {
      if (requestId !== requestVersion.current) return;
      setList(null);
      setDetail(null);
      setSourcePayment(null);
      setError(
        reason instanceof AuthApiError ? reason.message : 'Chưa tải được danh sách trả hàng và hoàn tiền.',
      );
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, [refundCaseId, page, pageSize, q, statusQuery, reasonQuery, from, to, refundKeys.page, setSearchParams]);

  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load, reloadKey]);

  function updateListQuery(
    tabName: RefundTab,
    patch: Record<string, string | number | undefined>,
    pageKey: string,
  ) {
    const keys = pageKeys(tabName);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(patch)) {
          const actualKey =
            key === 'q'
              ? keys.q
              : key === 'status'
                ? keys.status
                : key === 'reason'
                  ? keys.reason
                  : key === 'from'
                    ? keys.from
                    : key === 'to'
                      ? keys.to
                      : key === 'limit'
                        ? keys.limit
                        : keys.page;
          if (value === undefined || value === '') next.delete(actualKey);
          else next.set(actualKey, String(value));
        }
        if (!Object.hasOwn(patch, 'page')) next.delete(keys.page);
        if (pageKey) next.set(keys.page, pageKey);
        return next;
      },
      { replace: false },
    );
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...refundDraft, q: refundDraft.q.trim() };
    setRefundDraft(next);
    updateListQuery(
      'refunds',
      {
        q: next.q || undefined,
        status: next.status === 'all' ? undefined : next.status,
        reason: next.reason === 'all' ? undefined : next.reason,
        from: next.from || undefined,
        to: next.to || undefined,
      },
      '',
    );
  }

  function clearFilters() {
    setRefundDraft({ q: '', status: 'all', reason: 'all', from: '', to: '' });
    updateListQuery(
      'refunds',
      { q: undefined, status: undefined, reason: undefined, from: undefined, to: undefined },
      '',
    );
  }

  async function confirmTransfer() {
    if (
      !detail ||
      saving ||
      transferAmount === null ||
      transferAmount > BigInt(detail.remainingAmountVnd) ||
      !refundMethod ||
      (refundMethod === 'BANK_TRANSFER' && !transferReference.trim()) ||
      refundEvidence.length < 1 ||
      !refundConfirmed ||
      localDemo ||
      (detail.payment.method === 'VNPAY' && providerBlocked)
    )
      return;
    setSaving(true);
    setError('');
    try {
      const result = await recordAdminRefundTransfer(detail.id, {
        amountVnd,
        refundMethod,
        ...(refundMethod === 'BANK_TRANSFER' ? { transferReference: transferReference.trim() } : {}),
        evidenceIds: refundEvidence.map((item) => item.id),
        ...(refundNote.trim() ? { refundNote: refundNote.trim() } : {}),
        actualTransferConfirmed: true,
        idempotencyKey: (transferKey.current ??= `refund-${crypto.randomUUID()}`),
        expectedVersion: detail.version,
      });
      transferKey.current = null;
      toast.success({ title: 'Đã cập nhật hồ sơ hoàn', message: 'Đã ghi nhận hoàn tiền.' });
      setNotice(
        result.refundCase.status === 'REFUNDED'
          ? 'Đã xác nhận hoàn đủ số tiền mục tiêu. Trạng thái hồ sơ hiện là Đã hoàn đủ.'
          : 'Đã ghi nhận lần hoàn thực tế. Trạng thái hồ sơ vẫn cần theo dõi cho đến khi hoàn đủ.',
      );
      setConfirmOpen(false);
      setAmountVnd('');
      setRefundMethod('');
      setTransferReference('');
      setRefundNote('');
      setRefundEvidence([]);
      setRefundConfirmed(false);
      await load();
    } catch (reason) {
      setConfirmOpen(false);
      const message = reason instanceof Error ? reason.message : 'Chưa ghi nhận được khoản hoàn.';
      await load();
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  const title = refundCaseId ? `Hồ sơ hoàn ${detail?.order.orderCode ?? ''}`.trim() : 'Trả hàng và hoàn tiền';
  const localDemo = Boolean(
    detail &&
    isDemoFinancialFixture(
      detail.demoOnly || detail.payment.demoOnly,
      detail.payment.method,
      detail.payment.providerId,
    ),
  );
  const localDemoForDetail = localDemo;
  const receiptTotal = receiptAmountTotal(sourcePayment);
  const transferAmount = /^[1-9]\d*$/.test(amountVnd) ? BigInt(amountVnd) : null;
  const remainingBefore = detail ? BigInt(detail.remainingAmountVnd) : 0n;
  const transferAllowed =
    transferAmount !== null &&
    transferAmount <= remainingBefore &&
    Boolean(refundMethod) &&
    (refundMethod !== 'BANK_TRANSFER' || Boolean(transferReference.trim())) &&
    refundEvidence.length >= 1 &&
    refundConfirmed &&
    !localDemoForDetail &&
    !saving &&
    !(detail?.payment.method === 'VNPAY' && providerBlocked);
  const remainingAfter =
    transferAmount !== null && transferAmount <= remainingBefore ? remainingBefore - transferAmount : null;
  const refundListParams = new URLSearchParams(searchParams);
  if (!refundListParams.has(refundKeys.q) && refundListParams.has('q'))
    refundListParams.set(refundKeys.q, refundListParams.get('q') ?? '');
  for (const legacyKey of ['q', 'status', 'reason', 'from', 'to', 'page', 'limit'])
    refundListParams.delete(legacyKey);
  const refundListUrl = `/admin/refunds?${refundListParams.toString()}`;

  return (
    <div className="grid gap-6">
      <div
        ref={headingRef}
        tabIndex={-1}
        className="flex flex-wrap items-end justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <SectionHeading
          icon={<RefreshCw className="size-4" />}
          title={title}
          titleId="admin-refunds-heading"
          description="Theo dõi số cần hoàn, đã hoàn và còn lại."
          level="h1"
          className="mb-0"
        />
        {refundCaseId && detail ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="min-h-11">
              <Link
                to={`/admin/orders/${encodeURIComponent(detail.order.id)}?q=${encodeURIComponent(detail.order.orderCode)}`}
              >
                Xem đơn hàng
              </Link>
            </Button>
            <Link
              to={refundListUrl}
              className="inline-flex min-h-11 items-center gap-2 rounded-sm px-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              Danh sách hoàn tiền
            </Link>
          </div>
        ) : refundCaseId ? (
          <Link
            to={refundListUrl}
            className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            Danh sách hoàn tiền
          </Link>
        ) : null}
      </div>
      {refundCaseId && error && (
        <FormMessage
          title="Chưa tải hoặc cập nhật được hồ sơ hoàn"
          message={error}
          action={
            <Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
              Tải lại
            </Button>
          }
        />
      )}
      {localDemo && (
        <FormMessage
          title="Hồ sơ thanh toán mô phỏng — không dùng tiền thật"
          message="Không có khoản tiền thật được nhận hoặc chuyển hoàn; thao tác ghi nhận chuyển tiền được khóa cho hồ sơ này."
          variant="info"
        />
      )}
      {notice && <FormMessage variant="info" title="Đã ghi nhận hoàn tiền" message={notice} />}
      {refundCaseId && loading && <LoadingStatus>Đang tải hồ sơ hoàn tiền…</LoadingStatus>}

      {!refundCaseId && (
        <>
          <section className="grid min-w-0 gap-4" aria-label="Danh sách trả hàng và hoàn tiền">
            <ListSearchForm
              id="admin-refund-search"
              label="Mã hồ sơ, mã đơn hoặc khách hàng"
              value={refundDraft.q}
              maxLength={80}
              placeholder="Nhập mã hồ sơ, mã đơn hoặc tên khách"
              onChange={(value) => setRefundDraft((current) => ({ ...current, q: value }))}
              onSubmit={applyFilters}
              onClear={clearFilters}
              className="border border-line bg-surface p-4"
              fieldsClassName="sm:grid-cols-2 xl:grid-cols-4"
            >
              <FormField id="admin-refund-status" label="Trạng thái">
                <Select
                  value={refundDraft.status}
                  onValueChange={(status) => setRefundDraft((current) => ({ ...current, status }))}
                >
                  <SelectTrigger id="admin-refund-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tất cả</SelectItem>
                    {Object.entries({ ...requestStatusText, ...refundRecordStatusText }).map(
                      ([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="admin-refund-kind" label="Loại hồ sơ">
                <Select
                  value={refundDraft.reason}
                  onValueChange={(kind) => setRefundDraft((current) => ({ ...current, reason: kind }))}
                >
                  <SelectTrigger id="admin-refund-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tất cả</SelectItem>
                    <SelectItem value="CASE">Đối soát thanh toán</SelectItem>
                    <SelectItem value="RETURN">Trả hàng / hủy đơn</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="admin-refund-from" label="Tạo từ ngày">
                <Input
                  id="admin-refund-from"
                  type="date"
                  value={refundDraft.from}
                  onChange={(event) =>
                    setRefundDraft((current) => ({ ...current, from: event.target.value }))
                  }
                />
              </FormField>
              <FormField id="admin-refund-to" label="Tạo đến ngày">
                <Input
                  id="admin-refund-to"
                  type="date"
                  value={refundDraft.to}
                  onChange={(event) => setRefundDraft((current) => ({ ...current, to: event.target.value }))}
                />
              </FormField>
            </ListSearchForm>
            <div className="min-w-0 border border-line bg-surface p-4 sm:p-6">
              {loading ? (
                <LoadingStatus>Đang tải hồ sơ…</LoadingStatus>
              ) : error ? (
                <FormMessage
                  title="Chưa tải được danh sách hồ sơ"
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
              ) : list?.records.length === 0 ? (
                <p className="py-4 text-secondary-text">Chưa có hồ sơ phù hợp.</p>
              ) : (
                <div className="overflow-x-auto border-y border-line">
                  <table className="w-full min-w-[76rem] table-fixed border-collapse text-left text-sm">
                    <thead className="bg-surface-muted text-secondary-text">
                      <tr>
                        <th className="w-[20%] px-3 py-3 font-medium">Hồ sơ / đơn</th>
                        <th className="w-[15%] px-3 py-3 font-medium">Khách hàng</th>
                        <th className="w-[19%] px-3 py-3 font-medium">Lý do</th>
                        <th className="w-[12%] px-3 py-3 font-medium">Trạng thái</th>
                        <th className="w-[12%] px-3 py-3 font-medium">Cần hoàn</th>
                        <th className="w-[12%] px-3 py-3 font-medium">Đã hoàn</th>
                        <th className="w-[12%] px-3 py-3 font-medium">Còn lại</th>
                        <th className="w-[8%] px-3 py-3 text-right font-medium">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {list?.records.map((record) => {
                        const detailHref =
                          record.kind === 'CASE'
                            ? '/admin/refunds/' +
                              encodeURIComponent(record.id) +
                              '?' +
                              refundListParams.toString()
                            : record.requestId
                              ? '/admin/refunds/returns/' +
                                encodeURIComponent(record.requestId) +
                                '?' +
                                searchParams.toString()
                              : '/admin/refunds/orphan-obligations/' +
                                encodeURIComponent(record.obligationId ?? record.id) +
                                '?' +
                                searchParams.toString();
                        const label =
                          record.kind === 'CASE'
                            ? 'Đối soát thanh toán'
                            : record.kind === 'RETURN'
                              ? 'Trả hàng / hủy đơn'
                              : 'Nghĩa vụ hoàn thiếu liên kết';
                        const statusLabel =
                          requestStatusText[record.status] ??
                          refundRecordStatusText[record.status] ??
                          record.status;
                        return (
                          <tr key={record.kind + '-' + record.id}>
                            <td className="px-3 py-4">
                              <span className="block text-xs text-secondary-text">{label}</span>
                              <span className="mt-1 block break-all font-medium text-ink">{record.id}</span>
                              {record.order ? (
                                <Link
                                  to={
                                    '/admin/orders/' +
                                    encodeURIComponent(record.order.id) +
                                    '?q=' +
                                    encodeURIComponent(record.order.orderCode)
                                  }
                                  className="mt-1 block break-all font-semibold text-forest underline decoration-line-accent underline-offset-4"
                                >
                                  {record.order.orderCode}
                                </Link>
                              ) : (
                                <span className="mt-1 block text-sm text-secondary-text">
                                  Chưa có dữ liệu đơn
                                </span>
                              )}
                              {record.demoOnly && (
                                <span className="mt-1 block">
                                  <AdminStatusBadge>Dữ liệu mô phỏng</AdminStatusBadge>
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-4 break-words text-ink">
                              {record.customerName || 'Chưa có dữ liệu'}
                            </td>
                            <td className="px-3 py-4 break-words text-ink">
                              {record.kind === 'CASE' ? refundReasonLabel(record.reason) : record.reason}
                            </td>
                            <td className="px-3 py-4">
                              <AdminStatusBadge
                                tone={
                                  record.status === 'REJECTED'
                                    ? 'negative'
                                    : ['COMPLETED', 'REFUNDED'].includes(record.status)
                                      ? 'positive'
                                      : 'neutral'
                                }
                              >
                                {statusLabel}
                              </AdminStatusBadge>
                            </td>
                            <td className="px-3 py-4 whitespace-nowrap tabular-nums text-ink">
                              {record.targetAmountVnd === null
                                ? 'Chưa có dữ liệu'
                                : formatVnd(record.targetAmountVnd)}
                            </td>
                            <td className="px-3 py-4 whitespace-nowrap tabular-nums text-ink">
                              {record.amountRefundedVnd === null
                                ? 'Chưa có dữ liệu'
                                : formatVnd(record.amountRefundedVnd)}
                            </td>
                            <td className="px-3 py-4 whitespace-nowrap tabular-nums text-ink">
                              {record.remainingAmountVnd === null
                                ? 'Chưa có dữ liệu'
                                : formatVnd(record.remainingAmountVnd)}
                            </td>
                            <td className="px-3 py-4 text-right">
                              <Button asChild variant="outline">
                                <Link to={detailHref}>Mở hồ sơ</Link>
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {!loading && !error && list && (
                <ListPagination
                  page={list.page}
                  pageSize={list.limit}
                  totalItems={list.totalItems}
                  label="hồ sơ"
                  alwaysShowControls
                  pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
                  onPageSizeChange={(limit) => updateListQuery('refunds', { limit }, '')}
                  onPageChange={(nextPage) => updateListQuery('refunds', { page: nextPage }, '')}
                />
              )}
            </div>
          </section>
        </>
      )}

      {refundCaseId && !loading && detail && (
        <>
          <RefundWorkflowSteps
            steps={[
              { title: 'Xét duyệt', state: detail.workflowStages[0]?.state ?? 'missing' },
              { title: 'Nhận và kiểm tra', state: detail.workflowStages[1]?.state ?? 'missing' },
              { title: 'Xác nhận nghĩa vụ', state: detail.workflowStages[2]?.state ?? 'missing' },
              { title: 'Ghi nhận hoàn tiền', state: detail.workflowStages[3]?.state ?? 'missing' },
            ]}
          />
          <section
            className="grid gap-4 border border-line bg-surface p-5 sm:p-6"
            aria-labelledby="admin-refund-record-heading"
          >
            <h2 id="admin-refund-record-heading" className="text-lg font-semibold text-ink">
              Thông tin hồ sơ
            </h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-secondary-text">Mã hồ sơ</dt>
                <dd className="mt-1 break-all font-medium text-ink">{detail.id}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">Mã đơn</dt>
                <dd className="mt-1">
                  <Link
                    to={`/admin/orders/${encodeURIComponent(detail.order.id)}?q=${encodeURIComponent(detail.order.orderCode)}`}
                    className="break-all font-semibold text-forest underline decoration-line-accent underline-offset-4"
                  >
                    {detail.order.orderCode}
                  </Link>
                  <span className="mt-1 block">
                    <AdminStatusBadge tone={orderStatusTone(detail.order.status)}>
                      {orderStatusLabel(detail.order.status)}
                    </AdminStatusBadge>
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">Khách hàng</dt>
                <dd className="mt-1 text-ink">{detail.customerName || 'Chưa có dữ liệu'}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">Ngày tạo</dt>
                <dd className="mt-1 tabular-nums text-ink">{formatTimestamp(detail.createdAt ?? null)}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">Lý do</dt>
                <dd className="mt-1 text-ink">{refundReasonLabel(detail.reason)}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">Trạng thái hoàn</dt>
                <dd className="mt-1">
                  <AdminStatusBadge tone={refundStatusTone(detail.status)}>
                    {refundStatusLabel(detail.status, detail.demoOnly)}
                  </AdminStatusBadge>
                </dd>
              </div>
            </dl>
            {detail.order.status === 'CANCELLED' && (
              <p
                role="status"
                className="border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink"
              >
                Đơn đã hủy. Trạng thái này không đồng nghĩa tiền chưa nhận hoặc đã hoàn; theo dõi riêng số đã
                nhận, đối soát và các lần hoàn.
              </p>
            )}
          </section>

          <section
            className="grid gap-3 border border-line bg-surface p-5 sm:p-6"
            aria-labelledby="admin-refund-amount-heading"
          >
            <h2 id="admin-refund-amount-heading" className="text-lg font-semibold text-ink">
              Số tiền hoàn
            </h2>
            <dl className="grid divide-y divide-line text-sm">
              <div className="flex items-start justify-between gap-3 py-3">
                <dt className="text-secondary-text">Tổng cần hoàn</dt>
                <dd className="m-0 whitespace-nowrap text-right font-semibold tabular-nums text-ink">
                  {formatVnd(detail.targetAmountVnd)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-3">
                <dt className="text-secondary-text">Đã hoàn</dt>
                <dd className="m-0 whitespace-nowrap text-right font-medium tabular-nums text-ink">
                  {formatVnd(detail.amountRefundedVnd)}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 py-3 last:pb-0">
                <dt className="font-medium text-ink">Còn phải hoàn</dt>
                <dd className="m-0 whitespace-nowrap text-right font-semibold tabular-nums text-forest">
                  {formatVnd(detail.remainingAmountVnd)}
                </dd>
              </div>
            </dl>
            <details className="border-t border-line pt-3">
              <summary className="min-h-11 cursor-pointer py-2 font-medium text-forest underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                Thông tin thanh toán liên quan
              </summary>
              <div className="grid gap-3 pt-2 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-secondary-text">Phương thức thanh toán</p>
                  <p className="mt-1 text-ink">{paymentMethodLabel(detail.payment.method)}</p>
                </div>
                <div>
                  <p className="text-secondary-text">Trạng thái thanh toán</p>
                  <p className="mt-1">
                    <AdminStatusBadge
                      tone={paymentStatusTone(sourcePayment?.status ?? detail.payment.status)}
                    >
                      {paymentStatusLabel(sourcePayment?.status ?? detail.payment.status)}
                    </AdminStatusBadge>
                  </p>
                </div>
                {receiptTotal !== null ? (
                  <div>
                    <p className="text-secondary-text">Khoản nhận đã xác minh</p>
                    <p className="mt-1 whitespace-nowrap font-medium tabular-nums text-ink">
                      {formatVnd(receiptTotal.toString())}
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-secondary-text">Khoản nhận đã xác minh</p>
                    <p className="mt-1 text-ink">
                      {sourcePaymentError ? 'Chưa tải được dữ liệu' : 'Chưa có dữ liệu'}
                    </p>
                  </div>
                )}
                {sourcePayment && (
                  <div>
                    <p className="text-secondary-text">Đã phân bổ cho đơn</p>
                    <p className="mt-1 whitespace-nowrap font-medium tabular-nums text-ink">
                      {formatVnd(sourcePayment.verifiedReceivedAmountVnd)}
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                  <Button asChild variant="outline">
                    <Link
                      to={`/admin/payments/${encodeURIComponent(detail.payment.id)}?q=${encodeURIComponent(detail.order.orderCode)}`}
                    >
                      Mở chi tiết thanh toán
                    </Link>
                  </Button>
                  {sourcePaymentError && (
                    <span role="status" className="text-secondary-text">
                      {sourcePaymentError}
                    </span>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <p className="text-secondary-text">Mã khoản nhận liên quan</p>
                  {detail.receiptEventIds.length ? (
                    <ul className="mt-1 grid gap-1 p-0">
                      {detail.receiptEventIds.map((receiptId) => (
                        <li key={receiptId} className="list-none break-all text-ink">
                          {receiptId}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-ink">Chưa có dữ liệu</p>
                  )}
                </div>
              </div>
            </details>
          </section>

          <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
            <div>
              <h2 className="text-lg font-semibold text-ink">Lịch sử từng lần hoàn</h2>
              <p className="mt-1 text-sm text-secondary-text">
                {localDemoForDetail
                  ? 'Các dòng mô phỏng dưới đây không xác nhận có tiền thật được chuyển.'
                  : 'Chỉ các khoản đã chuyển thực tế mới xuất hiện ở đây.'}
              </p>
            </div>
            {detail.transfers.length === 0 && (
              <p className="text-sm text-secondary-text">Chưa ghi nhận lần hoàn thực tế nào.</p>
            )}
            <ol className="grid gap-3 p-0">
              {detail.transfers.map((transfer) => {
                const simulatedTransfer = localDemoForDetail || transfer.demoOnly === true;
                return (
                  <li key={safeText(transfer.id)} className="list-none border-t border-line pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="m-0 whitespace-nowrap font-semibold tabular-nums text-ink">
                        {formatMaybeVnd(transfer.amountVnd)}
                      </p>
                      <AdminStatusBadge tone={simulatedTransfer ? 'neutral' : 'positive'}>
                        {simulatedTransfer ? 'Khoản hoàn mô phỏng' : 'Đã ghi nhận đã chuyển'}
                      </AdminStatusBadge>
                    </div>
                    <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs text-secondary-text">Ngày ghi nhận</dt>
                        <dd className="mt-1 text-ink">
                          {formatTimestamp(
                            typeof transfer.verifiedAt === 'string' ? transfer.verifiedAt : null,
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Phương thức hoàn</dt>
                        <dd className="mt-1 text-ink">
                          {transfer.refundMethod === 'BANK_TRANSFER'
                            ? 'Chuyển khoản'
                            : transfer.refundMethod === 'CASH'
                              ? 'Tiền mặt'
                              : 'Chưa có dữ liệu'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">
                          {transfer.refundMethod === 'CASH' ? 'Mã phiếu' : 'Mã giao dịch ngân hàng'}
                        </dt>
                        <dd className="mt-1 break-all text-ink">
                          {safeText(
                            transfer.refundMethod === 'CASH'
                              ? transfer.cashVoucherCode
                              : transfer.bankReference,
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-secondary-text">Người ghi nhận</dt>
                        <dd className="mt-1 break-all text-ink">{safeText(transfer.actorId)}</dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-xs text-secondary-text">Ghi chú</dt>
                        <dd className="mt-1 whitespace-pre-wrap break-words text-ink">
                          {safeText(transfer.refundNote)}
                        </dd>
                      </div>
                    </dl>
                    {Array.isArray(transfer.refundEvidenceIds) && transfer.refundEvidenceIds.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-3">
                        {transfer.refundEvidenceIds.map(
                          (id) =>
                            typeof id === 'string' && (
                              <a
                                key={id}
                                href={refundEvidenceUrl(id)}
                                target="_blank"
                                rel="noreferrer"
                                className="text-sm font-medium text-forest underline underline-offset-4"
                              >
                                Xem chứng từ
                              </a>
                            ),
                        )}
                      </div>
                    )}
                    {typeof transfer.refundSuccessEvidence === 'string' && transfer.refundSuccessEvidence && (
                      <p className="mt-2 break-words text-sm text-secondary-text">
                        Thông tin lịch sử: {safeText(transfer.refundSuccessEvidence)}
                      </p>
                    )}
                    {simulatedTransfer && (
                      <p className="mt-2 text-xs leading-5 text-secondary-text">
                        Đây là dữ liệu mô phỏng; không có khoản tiền thật được chuyển.
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>

          {detail.payment.method === 'VNPAY' && !localDemoForDetail && (
            <RefundAttemptPanel
              key={detail.id}
              kind="CASE"
              targetId={detail.id}
              onBlocked={setProviderBlocked}
            />
          )}
          {detail.status !== 'REFUNDED' && BigInt(detail.remainingAmountVnd) > 0n && !localDemoForDetail && (
            <section className="grid gap-4 border border-line bg-surface p-5 sm:p-6">
              <div>
                <h2 className="text-lg font-semibold text-ink">Ghi nhận khoản hoàn</h2>
                <p className="mt-1 text-sm leading-6 text-secondary-text">
                  Chỉ lưu lại khoản đã thực tế hoàn bên ngoài hệ thống. Thao tác này không tự chuyển tiền.
                </p>
              </div>
              <form
                className="grid gap-4 sm:max-w-xl"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (transferAllowed) {
                    const button = event.currentTarget.querySelector('button[type=submit]');
                    if (button instanceof HTMLButtonElement) {
                      triggerRef.current = button;
                      setConfirmOpen(true);
                    }
                  }
                }}
              >
                <FormField id="admin-refund-method" label="Phương thức hoàn">
                  <Select
                    value={refundMethod}
                    onValueChange={(value) => {
                      setRefundMethod(value as 'BANK_TRANSFER' | 'CASH');
                      setTransferReference('');
                      transferKey.current = null;
                    }}
                  >
                    <SelectTrigger id="admin-refund-method" className="w-full">
                      <SelectValue placeholder="Chọn phương thức hoàn" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="BANK_TRANSFER">Chuyển khoản</SelectItem>
                      <SelectItem value="CASH">Tiền mặt</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField
                  id="admin-refund-amount"
                  label={`Số tiền đã hoàn (còn phải hoàn ${formatVnd(detail.remainingAmountVnd)})`}
                >
                  <Input
                    id="admin-refund-amount"
                    inputMode="numeric"
                    value={amountVnd}
                    disabled={saving}
                    onChange={(event) => {
                      setAmountVnd(event.target.value);
                      transferKey.current = null;
                    }}
                    aria-describedby="admin-refund-amount-preview"
                  />
                </FormField>
                {refundMethod === 'BANK_TRANSFER' && (
                  <FormField id="admin-refund-reference" label="Mã giao dịch ngân hàng">
                    <Input
                      id="admin-refund-reference"
                      value={transferReference}
                      maxLength={120}
                      disabled={saving}
                      onChange={(event) => {
                        setTransferReference(event.target.value);
                        transferKey.current = null;
                      }}
                    />
                  </FormField>
                )}
                {refundMethod === 'CASH' && (
                  <p className="text-sm text-secondary-text">
                    Mã phiếu chi/biên nhận sẽ được hệ thống tạo khi ghi nhận.
                  </p>
                )}
                <AdminRefundEvidencePicker
                  kind="CASE"
                  targetId={detail.id}
                  value={refundEvidence}
                  onChange={(items) => {
                    setRefundEvidence(items);
                    transferKey.current = null;
                  }}
                  disabled={saving}
                />
                <FormField id="admin-refund-note" label="Ghi chú (không bắt buộc)">
                  <textarea
                    id="admin-refund-note"
                    rows={3}
                    maxLength={1000}
                    value={refundNote}
                    disabled={saving}
                    onChange={(event) => {
                      setRefundNote(event.target.value);
                      transferKey.current = null;
                    }}
                    className="w-full rounded-sm border border-line bg-surface px-3 py-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  />
                </FormField>
                <label className="flex min-h-11 items-start gap-3 text-sm leading-6 text-ink">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 accent-forest"
                    checked={refundConfirmed}
                    disabled={saving}
                    onChange={(event) => setRefundConfirmed(event.target.checked)}
                  />{' '}
                  Tôi xác nhận đã thực tế hoàn tiền cho khách.
                </label>
                <div
                  id="admin-refund-amount-preview"
                  aria-live="polite"
                  className="border border-line bg-surface-muted p-3 text-sm"
                >
                  <p className="font-medium text-ink">
                    Còn lại hiện tại: {formatVnd(detail.remainingAmountVnd)}
                  </p>
                  {remainingAfter !== null ? (
                    <p className="mt-1 text-secondary-text">
                      Sau lần hoàn này còn: {formatVnd(remainingAfter.toString())}
                    </p>
                  ) : amountVnd ? (
                    <p className="mt-1 text-error">Nhập số nguyên dương không vượt phần còn lại.</p>
                  ) : (
                    <p className="mt-1 text-secondary-text">
                      Nhập số tiền đã chuyển để xem phần còn lại sau lần hoàn.
                    </p>
                  )}
                </div>
                <Button
                  type="submit"
                  variant="outline"
                  className="min-h-11 sm:w-fit"
                  disabled={!transferAllowed}
                >
                  {saving ? 'Đang ghi nhận…' : 'Ghi nhận khoản hoàn'}
                </Button>
              </form>
            </section>
          )}
          <ConfirmActionDialog
            open={confirmOpen}
            title="Xác nhận đã hoàn tiền?"
            description="Thao tác chỉ ghi nhận khoản đã hoàn bên ngoài hệ thống, không tự chuyển tiền."
            subject={<span>{detail.order.orderCode}</span>}
            impact={`${refundMethod === 'CASH' ? 'Tiền mặt · mã phiếu sẽ được tạo' : `Chuyển khoản · mã giao dịch: ${transferReference.trim() || 'Chưa nhập'}`}. Có ${refundEvidence.length} ảnh chứng từ. Số tiền ghi nhận: ${transferAmount === null ? 'Chưa nhập' : formatVnd(transferAmount.toString())}. Còn lại sau lần hoàn: ${remainingAfter === null ? 'Chưa xác định' : formatVnd(remainingAfter.toString())}. Đơn hàng và tồn kho không thay đổi.`}
            confirmLabel="Ghi nhận khoản đã hoàn"
            destructive={false}
            pending={saving}
            triggerRef={triggerRef}
            fallbackFocusRef={headingRef}
            onOpenChange={setConfirmOpen}
            onConfirm={() => void confirmTransfer()}
          />
        </>
      )}
    </div>
  );
}
