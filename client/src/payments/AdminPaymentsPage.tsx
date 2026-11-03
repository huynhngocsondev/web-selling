import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CreditCard } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import {
  AuthApiError,
  getAdminPayment,
  getAdminPayments,
  reconcileAdminPayment,
  type AdminPaymentDto,
  type AdminPaymentPage,
} from '../api';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { patchListQuery, readPositivePage } from '../lib/list-query';
import useListFilterDraft from '../lib/useListFilterDraft';

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

function paymentStatus(status: string): string {
  return ({ UNPAID: 'Chưa thanh toán', PENDING: 'Đang xác minh', PAID: 'Đã xác nhận', FAILED: 'Thất bại', EXPIRED: 'Hết hạn', CANCELLED: 'Đã hủy' } as Record<string, string>)[status] ?? 'Cần kiểm tra';
}

function attemptStatus(status: string): string {
  return ({ READY_TO_SUBMIT: 'Chưa gửi', SUBMITTING: 'Đang gửi', PENDING: 'Đang chờ xác minh', UNKNOWN: 'Chưa rõ kết quả', FAILED_CONFIRMED: 'Thất bại đã xác minh', SUCCEEDED_VERIFIED: 'Đã xác minh', CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn' } as Record<string, string>)[status] ?? 'Cần kiểm tra';
}

function safeText(value: unknown): string {
  return typeof value === 'string' && value ? value : 'Chưa có thông tin';
}

function isEligibleReceiptForOnTimeReconciliation(receipt: Record<string, unknown>, paymentDueAt: string, verificationEndsAt: string): boolean {
  if (receipt.claimState !== 'UNCLAIMED' || receipt.currency !== 'VND' || typeof receipt.amountVnd !== 'string' ||
      !/^[1-9]\d*$/.test(receipt.amountVnd) || typeof receipt.receivedAt !== 'string' || typeof receipt.verifiedAt !== 'string') return false;
  const receivedAt = Date.parse(receipt.receivedAt);
  const verifiedAt = Date.parse(receipt.verifiedAt);
  return Number.isFinite(receivedAt) && Number.isFinite(verifiedAt) &&
    receivedAt < Date.parse(paymentDueAt) && verifiedAt < Date.parse(verificationEndsAt);
}

export default function AdminPaymentsPage() {
  const { paymentId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const q = searchParams.get('q') ?? '';
  const statusQuery = searchParams.get('status') ?? 'all';
  const methodQuery = searchParams.get('method') ?? 'all';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const [draft, setDraft] = useListFilterDraft({ q, status: statusQuery, method: methodQuery, from, to });
  const [list, setList] = useState<AdminPaymentPage | null>(null);
  const [detail, setDetail] = useState<AdminPaymentDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedReceiptIds, setSelectedReceiptIds] = useState<string[]>([]);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => setDraft({ q, status: statusQuery, method: methodQuery, from, to }), [q, statusQuery, methodQuery, from, to, setDraft]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (paymentId) {
        setDetail(await getAdminPayment(paymentId));
        setList(null);
      } else {
        setList(await getAdminPayments({
          page, limit: 20, q: q || undefined,
          status: statusQuery === 'all' ? undefined : statusQuery,
          method: methodQuery === 'all' ? undefined : methodQuery,
          from: from || undefined, to: to || undefined,
        }));
        setDetail(null);
      }
    } catch (reason) {
      setList(null);
      setDetail(null);
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được danh sách thanh toán.');
    } finally {
      setLoading(false);
    }
  }, [paymentId, page, q, statusQuery, methodQuery, from, to]);

  useEffect(() => { void load(); }, [load, reloadKey]);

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
    patchListQuery(setSearchParams, { q: undefined, status: undefined, method: undefined, from: undefined, to: undefined });
  }

  async function reconcile() {
    if (!detail || selectedReceiptIds.length === 0 || working) return;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      const result = await reconcileAdminPayment(detail.id, {
        receiptEventIds: selectedReceiptIds,
        expectedOrderVersion: detail.order.version,
        expectedPaymentVersion: detail.version,
      });
      setNotice(`Đã ghi nhận quyết định đối soát. Tổng receipt đủ điều kiện: ${formatVnd(result.eligibleTotalVnd)}.`);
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

  const title = paymentId ? 'Chi tiết thanh toán' : 'Thanh toán và đối soát';
  const selectedReceipts = detail?.receipts.filter((receipt) => selectedReceiptIds.includes(safeText(receipt.id)) &&
    isEligibleReceiptForOnTimeReconciliation(receipt, detail.paymentDueAt, detail.verificationEndsAt)) ?? [];
  const selectedTotal = selectedReceipts.reduce((sum, receipt) => sum + BigInt(String(receipt.amountVnd)), 0n);
  const due = detail ? BigInt(detail.amountDueVnd) : 0n;
  const difference = selectedTotal - due;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeading icon={<CreditCard className="size-4" />} title={title} titleId="admin-payments-heading" description="Theo dõi riêng khoản phải trả, tiền đã nhận và các quyết định đối soát." level="h1" className="mb-0" />
        <Link to={`/admin/payments${location.search}`} className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Hàng đợi thanh toán</Link>
      </div>
      {notice && <FormMessage title="Đã cập nhật đối soát" message={notice} variant="success" />}
      {error && <FormMessage title="Chưa tải hoặc cập nhật được thanh toán" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>Tải lại</Button>} />}
      {loading && <LoadingStatus>Đang tải dữ liệu thanh toán…</LoadingStatus>}

      {!paymentId && <>
        <ListSearchForm id="admin-payment-search" label="Tìm theo mã đơn" value={draft.q} maxLength={80} placeholder="Nhập mã đơn" onChange={(value) => setDraft((current) => ({ ...current, q: value }))} onSubmit={applyFilters} onClear={clearFilters} className="border border-line bg-surface p-4" fieldsClassName="sm:grid-cols-2 xl:grid-cols-5">
          <FormField id="admin-payment-status" label="Trạng thái thanh toán"><Select value={draft.status} onValueChange={(status) => setDraft((current) => ({ ...current, status }))}><SelectTrigger id="admin-payment-status" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem>{['UNPAID', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED'].map((item) => <SelectItem key={item} value={item}>{paymentStatus(item)}</SelectItem>)}</SelectContent></Select></FormField>
          <FormField id="admin-payment-method" label="Phương thức"><Select value={draft.method} onValueChange={(method) => setDraft((current) => ({ ...current, method }))}><SelectTrigger id="admin-payment-method" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="MOMO">MoMo</SelectItem><SelectItem value="BANK_TRANSFER">Chuyển khoản</SelectItem></SelectContent></Select></FormField>
          <FormField id="admin-payment-from" label="Tạo từ ngày"><Input id="admin-payment-from" type="date" value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} /></FormField>
          <FormField id="admin-payment-to" label="Tạo đến ngày"><Input id="admin-payment-to" type="date" value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} /></FormField>
        </ListSearchForm>
        {!loading && !error && list?.payments.length === 0 && <div className="border-y border-line py-8"><p className="font-medium text-ink">Chưa có khoản thanh toán phù hợp.</p></div>}
        {!loading && !error && list && list.payments.length > 0 && <>
          <div className="hidden overflow-x-auto border-y border-line md:block"><table className="w-full min-w-[58rem] border-collapse text-left text-sm">
            <thead className="bg-surface-muted text-secondary-text"><tr><th className="px-4 py-3 font-medium">Đơn hàng</th><th className="px-4 py-3 font-medium">Phương thức</th><th className="px-4 py-3 font-medium">Thanh toán</th><th className="px-4 py-3 font-medium">Tiền nhận</th><th className="px-4 py-3 text-right font-medium">Thao tác</th></tr></thead>
            <tbody className="divide-y divide-line">{list.payments.map((item) => <tr key={item.id}><td className="px-4 py-4"><span className="font-semibold text-ink">{item.order.orderCode}</span><span className="mt-1 block text-xs text-secondary-text">Đơn: {item.order.status}</span></td><td className="px-4 py-4">{item.method === 'MOMO' ? 'MoMo' : 'Chuyển khoản'}</td><td className="px-4 py-4">{paymentStatus(item.status)}</td><td className="px-4 py-4">{formatVnd(item.verifiedReceivedAmountVnd)} / {formatVnd(item.amountDueVnd)}</td><td className="px-4 py-3 text-right"><Button asChild variant="outline" className="min-h-11"><Link to={`/admin/payments/${encodeURIComponent(item.id)}${location.search}`}>Mở thanh toán</Link></Button></td></tr>)}</tbody>
          </table></div>
          <ul className="grid gap-3 p-0 md:hidden">{list.payments.map((item) => <li key={item.id} className="list-none border border-line bg-surface p-4"><dl className="grid gap-3 text-sm">
            <div><dt className="text-xs text-secondary-text">Đơn hàng</dt><dd className="mt-1 font-semibold text-ink">{item.order.orderCode}</dd></div><div><dt className="text-xs text-secondary-text">Trạng thái đơn</dt><dd className="mt-1 text-ink">{item.order.status}</dd></div><div><dt className="text-xs text-secondary-text">Phương thức</dt><dd className="mt-1 text-ink">{item.method === 'MOMO' ? 'MoMo' : 'Chuyển khoản'}</dd></div><div><dt className="text-xs text-secondary-text">Thanh toán</dt><dd className="mt-1 text-ink">{paymentStatus(item.status)}</dd></div><div><dt className="text-xs text-secondary-text">Tiền nhận / phải trả</dt><dd className="mt-1 text-ink">{formatVnd(item.verifiedReceivedAmountVnd)} / {formatVnd(item.amountDueVnd)}</dd></div>
          </dl><div className="mt-3 border-t border-line pt-3"><Button asChild variant="outline" className="min-h-11 w-full"><Link to={`/admin/payments/${encodeURIComponent(item.id)}${location.search}`}>Mở thanh toán</Link></Button></div></li>)}</ul>
          <ListPagination page={list.page} pageSize={list.limit} totalItems={list.totalItems} label="khoản thanh toán" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />
        </>}
      </>}

      {paymentId && !loading && detail && <>
        <section className="grid gap-4 border border-line bg-surface p-5 sm:grid-cols-2 sm:p-6">
          <div><p className="text-sm text-secondary-text">Đơn hàng</p><p className="mt-1 font-semibold text-ink">{detail.order.orderCode}</p><p className="mt-1 text-sm text-secondary-text">Trạng thái đơn: {detail.order.status}</p></div>
          <div><p className="text-sm text-secondary-text">Trạng thái thanh toán</p><p className="mt-1 font-semibold text-ink">{paymentStatus(detail.status)}</p><p className="mt-1 text-sm text-secondary-text">{detail.method === 'MOMO' ? 'MoMo' : 'Chuyển khoản'} · {formatVnd(detail.verifiedReceivedAmountVnd)} / {formatVnd(detail.amountDueVnd)}</p></div>
          <div><p className="text-sm text-secondary-text">Hạn thanh toán · 15 phút</p><p className="mt-1 text-ink">{new Date(detail.paymentDueAt).toLocaleString('vi-VN')}</p></div>
          <div><p className="text-sm text-secondary-text">Kết thúc xác minh · thêm 5 phút</p><p className="mt-1 text-ink">{new Date(detail.verificationEndsAt).toLocaleString('vi-VN')}</p></div>
        </section>
        <section className="grid gap-4 border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">Khoản tiền nhận</h2>
          {detail.receipts.length === 0 && <p className="text-sm text-secondary-text">Chưa có receipt đã xác minh.</p>}
          {detail.receipts.map((receipt, index) => <article key={safeText(receipt.id)} className="border-t border-line pt-3 text-sm">
            <p className="font-medium text-ink">Receipt {index + 1} · {safeText(receipt.currency)} {safeText(receipt.amountVnd)}</p>
            <dl className="mt-2 grid gap-2 sm:grid-cols-3"><div><dt className="text-xs text-secondary-text">Tiền nhận thực tế</dt><dd className="mt-1 text-ink">{safeText(receipt.receivedAt)}</dd></div><div><dt className="text-xs text-secondary-text">Thông báo đến</dt><dd className="mt-1 text-ink">{safeText(receipt.notificationReceivedAt)}</dd></div><div><dt className="text-xs text-secondary-text">Xác minh hoàn tất</dt><dd className="mt-1 text-ink">{safeText(receipt.verifiedAt)}</dd></div></dl>
            <p className="mt-2 text-secondary-text">{safeText(receipt.claimState)} · {safeText(receipt.reasonCode)}</p>
          </article>)}
        </section>
        <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">Lần thử thanh toán</h2>
          {detail.attempts.length === 0 && <p className="text-sm text-secondary-text">Chưa có lần thử thanh toán.</p>}
          {detail.attempts.map((attempt, index) => <article key={safeText(attempt.id)} className="border-t border-line pt-3 text-sm">
            <p className="font-medium text-ink">Lần thử {index + 1} · {attemptStatus(safeText(attempt.status))}</p>
            <p className="mt-1 text-secondary-text">Mã lần thử: {safeText(attempt.attemptId)}</p>
            <p className="text-secondary-text">Mã yêu cầu nhà cung cấp: {safeText(attempt.providerRequestReference)}</p>
            {typeof attempt.failureCode === 'string' && <p className="text-secondary-text">Mã kết quả: {attempt.failureCode}</p>}
          </article>)}
        </section>
        <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">Đối soát</h2>
          {detail.reconciliations.map((item) => <p key={safeText(item.id)} className="text-sm text-ink">{safeText(item.status)} · {safeText(item.verifiedReceiptTotalVnd)} / {safeText(item.amountDueVnd)} · Dư: {safeText(item.surplusVnd)}</p>)}
          <fieldset className="grid gap-2"><legend className="font-medium text-ink">Chọn receipt cần đối soát</legend>{detail.receipts.map((receipt) => {
            const id = safeText(receipt.id);
            const eligible = isEligibleReceiptForOnTimeReconciliation(receipt, detail.paymentDueAt, detail.verificationEndsAt);
            const receivedLate = typeof receipt.receivedAt === 'string' && Date.parse(receipt.receivedAt) >= Date.parse(detail.paymentDueAt);
            const receiptAmount = typeof receipt.amountVnd === 'string' && /^[1-9]\d*$/.test(receipt.amountVnd) ? formatVnd(receipt.amountVnd) : 'Chưa rõ số tiền';
            return <label key={id} className="flex min-h-11 items-center gap-3 text-sm text-ink"><input type="checkbox" aria-label={`Chọn receipt ${id}`} disabled={!eligible} checked={selectedReceiptIds.includes(id)} onChange={(event) => setSelectedReceiptIds((current) => event.target.checked ? [...current, id] : current.filter((item) => item !== id))} />{safeText(receipt.orderMemo)} · {receiptAmount}{receivedLate && <span className="text-xs text-secondary-text">(nhận từ hạn thanh toán trở đi — không được cộng)</span>}</label>;
          })}</fieldset>
          {selectedReceiptIds.length > 0 && <dl aria-live="polite" className="grid gap-2 border-t border-line pt-3 text-sm"><div className="flex justify-between gap-3"><dt className="text-secondary-text">Tổng receipt đang chọn</dt><dd className="m-0 font-medium text-ink">{formatVnd(selectedTotal.toString())}</dd></div><div className="flex justify-between gap-3"><dt className="text-secondary-text">So với số phải trả</dt><dd className="m-0 font-medium text-ink">{difference === 0n ? 'Khớp số tiền' : difference < 0n ? `Thiếu ${formatVnd((-difference).toString())}` : `Thừa ${formatVnd(difference.toString())}`}</dd></div><p className="text-xs text-secondary-text">Tổng hiển thị chỉ để ADMIN rà soát; quyết định cuối cùng dùng số tiền và thời hạn đã lưu.</p></dl>}
          <Button type="button" variant="outline" disabled={working || selectedReceiptIds.length === 0} onClick={() => void reconcile()}>Gửi quyết định đối soát</Button>
        </section>
      </>}
    </div>
  );
}
