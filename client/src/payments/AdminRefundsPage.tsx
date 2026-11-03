import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { AuthApiError, getAdminRefund, getAdminRefunds, recordAdminRefundTransfer, type AdminRefundDto, type AdminRefundPage } from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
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

function formatMaybeVnd(value: unknown): string {
  return typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value) ? formatVnd(value) : 'Chưa rõ số tiền';
}

function refundStatus(status: string): string {
  return ({ PENDING_REVIEW: 'Đang chờ xử lý', PARTIALLY_REFUNDED: 'Đã hoàn một phần', REFUNDED: 'Đã hoàn đủ' } as Record<string, string>)[status] ?? 'Cần kiểm tra';
}

function safeText(value: unknown): string {
  return typeof value === 'string' && value ? value : 'Chưa có thông tin';
}

export default function AdminRefundsPage() {
  const { refundCaseId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const q = searchParams.get('q') ?? '';
  const statusQuery = searchParams.get('status') ?? 'all';
  const reasonQuery = searchParams.get('reason') ?? 'all';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const [draft, setDraft] = useListFilterDraft({ q, status: statusQuery, reason: reasonQuery, from, to });
  const [list, setList] = useState<AdminRefundPage | null>(null);
  const [detail, setDetail] = useState<AdminRefundDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [amountVnd, setAmountVnd] = useState('');
  const [transferReference, setTransferReference] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => setDraft({ q, status: statusQuery, reason: reasonQuery, from, to }), [q, statusQuery, reasonQuery, from, to, setDraft]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (refundCaseId) {
        setDetail(await getAdminRefund(refundCaseId));
        setList(null);
      } else {
        setList(await getAdminRefunds({
          page, limit: 20, q: q || undefined,
          status: statusQuery === 'all' ? undefined : statusQuery,
          reason: reasonQuery === 'all' ? undefined : reasonQuery,
          from: from || undefined, to: to || undefined,
        }));
        setDetail(null);
      }
    } catch (reason) {
      setList(null);
      setDetail(null);
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được hồ sơ hoàn tiền.');
    } finally {
      setLoading(false);
    }
  }, [refundCaseId, page, q, statusQuery, reasonQuery, from, to]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...draft, q: draft.q.trim() };
    setDraft(next);
    patchListQuery(setSearchParams, {
      q: next.q || undefined,
      status: next.status === 'all' ? undefined : next.status,
      reason: next.reason === 'all' ? undefined : next.reason,
      from: next.from || undefined,
      to: next.to || undefined,
    });
  }

  function clearFilters() {
    setDraft({ q: '', status: 'all', reason: 'all', from: '', to: '' });
    patchListQuery(setSearchParams, { q: undefined, status: undefined, reason: undefined, from: undefined, to: undefined });
  }

  async function confirmTransfer() {
    if (!detail || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await recordAdminRefundTransfer(detail.id, {
        amountVnd,
        transferReference: transferReference.trim(),
        idempotencyKey: `refund-${crypto.randomUUID()}`,
        expectedVersion: detail.version,
      });
      setNotice(result.refundCase.status === 'REFUNDED' ? 'Đã xác nhận hoàn đủ số tiền mục tiêu.' : 'Đã ghi nhận khoản hoàn thực tế.');
      setConfirmOpen(false);
      setAmountVnd('');
      setTransferReference('');
      await load();
    } catch (reason) {
      setConfirmOpen(false);
      setError(reason instanceof Error ? reason.message : 'Chưa ghi nhận được khoản hoàn.');
      await load();
    } finally {
      setSaving(false);
    }
  }

  const title = refundCaseId ? 'Chi tiết hồ sơ hoàn tiền' : 'Hồ sơ hoàn tiền';
  return (
    <div className="grid gap-6">
      <div ref={headingRef} tabIndex={-1} className="flex flex-wrap items-end justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <SectionHeading icon={<RefreshCw className="size-4" />} title={title} titleId="admin-refunds-heading" description="Theo dõi số tiền cần hoàn và từng khoản đã chuyển thực tế." level="h1" className="mb-0" />
        <Link to={`/admin/refunds${location.search}`} className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Hồ sơ hoàn tiền</Link>
      </div>
      {notice && <FormMessage title="Đã cập nhật hồ sơ hoàn" message={notice} variant="success" />}
      {error && <FormMessage title="Chưa cập nhật được hồ sơ hoàn" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>Tải lại</Button>} />}
      {loading && <LoadingStatus>Đang tải hồ sơ hoàn tiền…</LoadingStatus>}

      {!refundCaseId && <>
        <ListSearchForm id="admin-refund-search" label="Tìm theo mã đơn" value={draft.q} maxLength={80} placeholder="Nhập mã đơn" onChange={(value) => setDraft((current) => ({ ...current, q: value }))} onSubmit={applyFilters} onClear={clearFilters} className="border border-line bg-surface p-4" fieldsClassName="sm:grid-cols-2 xl:grid-cols-5">
          <FormField id="admin-refund-status" label="Trạng thái hoàn"><Select value={draft.status} onValueChange={(status) => setDraft((current) => ({ ...current, status }))}><SelectTrigger id="admin-refund-status" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="PENDING_REVIEW">Đang chờ xử lý</SelectItem><SelectItem value="PARTIALLY_REFUNDED">Đã hoàn một phần</SelectItem><SelectItem value="REFUNDED">Đã hoàn đủ</SelectItem></SelectContent></Select></FormField>
          <FormField id="admin-refund-reason" label="Lý do"><Select value={draft.reason} onValueChange={(reason) => setDraft((current) => ({ ...current, reason }))}><SelectTrigger id="admin-refund-reason" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả lý do</SelectItem><SelectItem value="PAYMENT_AFTER_EXPIRY">Tiền đến sau hạn</SelectItem><SelectItem value="PAYMENT_AFTER_CANCELLATION">Tiền đến sau khi hủy</SelectItem><SelectItem value="PD05_SURPLUS">Hoàn phần tiền thừa</SelectItem></SelectContent></Select></FormField>
          <FormField id="admin-refund-from" label="Tạo từ ngày"><Input id="admin-refund-from" type="date" value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} /></FormField>
          <FormField id="admin-refund-to" label="Tạo đến ngày"><Input id="admin-refund-to" type="date" value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} /></FormField>
        </ListSearchForm>
        {!loading && !error && list?.refunds.length === 0 && <div className="border-y border-line py-8"><p className="font-medium text-ink">Chưa có hồ sơ hoàn tiền phù hợp.</p></div>}
        {!loading && !error && list && list.refunds.length > 0 && <>
          <div className="hidden overflow-x-auto border-y border-line md:block"><table className="w-full min-w-[56rem] border-collapse text-left text-sm"><thead className="bg-surface-muted text-secondary-text"><tr><th className="px-4 py-3 font-medium">Đơn hàng</th><th className="px-4 py-3 font-medium">Trạng thái</th><th className="px-4 py-3 font-medium">Mục tiêu</th><th className="px-4 py-3 font-medium">Đã hoàn</th><th className="px-4 py-3 text-right font-medium">Thao tác</th></tr></thead><tbody className="divide-y divide-line">{list.refunds.map((refund) => <tr key={refund.id}><td className="px-4 py-4 font-semibold text-ink">{refund.order.orderCode}</td><td className="px-4 py-4">{refundStatus(refund.status)}</td><td className="px-4 py-4">{formatVnd(refund.targetAmountVnd)}</td><td className="px-4 py-4">{formatVnd(refund.amountRefundedVnd)}</td><td className="px-4 py-3 text-right"><Button asChild variant="outline" className="min-h-11"><Link to={`/admin/refunds/${encodeURIComponent(refund.id)}${location.search}`}>Mở hồ sơ</Link></Button></td></tr>)}</tbody></table></div>
          <ul className="grid gap-3 p-0 md:hidden">{list.refunds.map((refund) => <li key={refund.id} className="list-none border border-line bg-surface p-4"><dl className="grid gap-3 text-sm"><div><dt className="text-xs text-secondary-text">Đơn hàng</dt><dd className="mt-1 font-semibold text-ink">{refund.order.orderCode}</dd></div><div><dt className="text-xs text-secondary-text">Trạng thái hoàn</dt><dd className="mt-1 text-ink">{refundStatus(refund.status)}</dd></div><div><dt className="text-xs text-secondary-text">Mục tiêu / đã hoàn</dt><dd className="mt-1 text-ink">{formatVnd(refund.targetAmountVnd)} / {formatVnd(refund.amountRefundedVnd)}</dd></div></dl><div className="mt-3 border-t border-line pt-3"><Button asChild variant="outline" className="min-h-11 w-full"><Link to={`/admin/refunds/${encodeURIComponent(refund.id)}${location.search}`}>Mở hồ sơ</Link></Button></div></li>)}</ul>
          <ListPagination page={list.page} pageSize={list.limit} totalItems={list.totalItems} label="hồ sơ hoàn" onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />
        </>}
      </>}

      {refundCaseId && !loading && detail && <>
        <section className="grid gap-4 border border-line bg-surface p-5 sm:grid-cols-2 sm:p-6">
          <div><p className="text-sm text-secondary-text">Đơn hàng</p><p className="mt-1 font-semibold text-ink">{detail.order.orderCode}</p><p className="mt-1 text-sm text-secondary-text">Trạng thái đơn: {detail.order.status}</p></div>
          <div><p className="text-sm text-secondary-text">Trạng thái hoàn</p><p className="mt-1 font-semibold text-ink">{refundStatus(detail.status)}</p></div>
          <div><p className="text-sm text-secondary-text">Mục tiêu hoàn</p><p className="mt-1 font-medium text-ink">{formatVnd(detail.targetAmountVnd)}</p></div>
          <div><p className="text-sm text-secondary-text">Đã hoàn / còn lại</p><p className="mt-1 font-medium text-ink">{formatVnd(detail.amountRefundedVnd)} / {formatVnd(detail.remainingAmountVnd)}</p></div>
        </section>
        <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6"><h2 className="text-lg font-semibold text-ink">Các khoản chuyển hoàn thực tế</h2>{detail.transfers.length === 0 && <p className="text-sm text-secondary-text">Chưa ghi nhận khoản hoàn nào.</p>}{detail.transfers.map((transfer) => <div key={safeText(transfer.id)} className="border-t border-line pt-3 text-sm text-ink">{formatMaybeVnd(transfer.amountVnd)} · {safeText(transfer.reference)} · {safeText(transfer.confirmedAt)}</div>)}</section>
        {detail.status !== 'REFUNDED' && <section className="grid gap-4 border border-line bg-surface p-5 sm:p-6"><h2 className="text-lg font-semibold text-ink">Ghi nhận khoản hoàn đã chuyển</h2><p className="text-sm leading-6 text-secondary-text">Chỉ ghi nhận khoản tiền đã thực sự được chuyển cho khách.</p><form className="grid gap-4 sm:max-w-xl" onSubmit={(event) => { event.preventDefault(); const button = event.currentTarget.querySelector('button[type=submit]'); if (button instanceof HTMLButtonElement && !button.disabled) { triggerRef.current = button; setConfirmOpen(true); } }}>
          <FormField id="admin-refund-amount" label="Số tiền đã chuyển (VND)"><Input id="admin-refund-amount" inputMode="numeric" value={amountVnd} onChange={(event) => setAmountVnd(event.target.value)} /></FormField>
          <FormField id="admin-refund-reference" label="Mã tham chiếu chuyển khoản"><Input id="admin-refund-reference" value={transferReference} onChange={(event) => setTransferReference(event.target.value)} /></FormField>
          <Button type="submit" variant="outline" className="min-h-11" disabled={saving || !amountVnd || !transferReference.trim()}>Xác nhận đã chuyển khoản</Button>
        </form></section>}
        <ConfirmActionDialog open={confirmOpen} title="Xác nhận khoản hoàn đã chuyển?" description="Chỉ tiếp tục nếu khoản tiền này đã được chuyển thực tế." subject={<span>{detail.order.orderCode}</span>} impact={`Số tiền ghi nhận: ${amountVnd ? formatVnd(amountVnd) : 'Chưa nhập'}. Hệ thống sẽ không mở lại đơn hoặc thay đổi tồn kho.`} confirmLabel="Đã chuyển thực tế" destructive={false} pending={saving} triggerRef={triggerRef} fallbackFocusRef={headingRef} onOpenChange={setConfirmOpen} onConfirm={() => void confirmTransfer()} />
      </>}
    </div>
  );
}
