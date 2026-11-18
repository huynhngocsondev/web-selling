import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { AuthApiError, getAdminPayment, getAdminRefund, getAdminRefunds, recordAdminRefundTransfer, type AdminPaymentDto, type AdminRefundDto, type AdminRefundPage } from '../api';
import AdminFinancialMetrics from '../components/AdminFinancialMetrics';
import AdminStatusBadge from '../components/AdminStatusBadge';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import AdminTableActions from '../components/AdminTableActions';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { ADMIN_PAGE_SIZE_OPTIONS, patchListQuery, readAdminPageSize, readPositivePage } from '../lib/list-query';
import useListFilterDraft from '../lib/useListFilterDraft';
import { formatTimestamp, formatVnd, isDemoFinancialFixture, orderStatusLabel, orderStatusTone, paymentMethodLabel, paymentStatusLabel, paymentStatusTone, refundReasonLabel, refundStatusLabel, refundStatusTone } from './admin-financial-utils';
import RefundAttemptPanel from './RefundAttemptPanel';

function safeText(value: unknown): string {
  return typeof value === 'string' && value ? value : 'Chưa có thông tin';
}

function formatMaybeVnd(value: unknown): string {
  return typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value) ? formatVnd(value) : 'Chưa rõ số tiền';
}

function receiptAmountTotal(payment: AdminPaymentDto | null): bigint | null {
  if (!payment) return null;
  return payment.receipts.reduce((total, receipt) => {
    if (receipt.currency !== 'VND' || typeof receipt.amountVnd !== 'string' || !/^(0|[1-9]\d*)$/.test(receipt.amountVnd)) return total;
    return total + BigInt(receipt.amountVnd);
  }, 0n);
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
  const pageSize = readAdminPageSize(searchParams.get('limit'));
  const [draft, setDraft] = useListFilterDraft({ q, status: statusQuery, reason: reasonQuery, from, to });
  const [list, setList] = useState<AdminRefundPage | null>(null);
  const [detail, setDetail] = useState<AdminRefundDto | null>(null);
  const [sourcePayment, setSourcePayment] = useState<AdminPaymentDto | null>(null);
  const [sourcePaymentError, setSourcePaymentError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [amountVnd, setAmountVnd] = useState('');
  const [transferReference, setTransferReference] = useState('');
  const [successEvidence, setSuccessEvidence] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [providerBlocked, setProviderBlocked] = useState(true);
  const triggerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const requestVersion = useRef(0);

  useEffect(() => setDraft({ q, status: statusQuery, reason: reasonQuery, from, to }), [q, statusQuery, reasonQuery, from, to, setDraft]);
  useEffect(() => { setAmountVnd(''); setTransferReference(''); setSuccessEvidence(''); setConfirmOpen(false); }, [refundCaseId]);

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
          setSourcePaymentError('Chưa tải được chi tiết giao dịch nguồn. Mã giao dịch thanh toán vẫn được giữ để tra cứu.');
        }
      } else {
        const result = await getAdminRefunds({
          page, limit: pageSize, q: q || undefined,
          status: statusQuery === 'all' ? undefined : statusQuery,
          reason: reasonQuery === 'all' ? undefined : reasonQuery,
          from: from || undefined, to: to || undefined,
        });
        if (requestId !== requestVersion.current) return;
        setList(result);
        if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
        setDetail(null);
        setSourcePayment(null);
      }
    } catch (reason) {
      if (requestId !== requestVersion.current) return;
      setList(null);
      setDetail(null);
      setSourcePayment(null);
      setError(reason instanceof AuthApiError ? reason.message : 'Chưa tải được hồ sơ hoàn tiền.');
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, [refundCaseId, page, pageSize, q, statusQuery, reasonQuery, from, to, setSearchParams]);

  useEffect(() => { void load(); return () => { requestVersion.current += 1; }; }, [load, reloadKey]);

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
    if (!detail || saving || transferAmount === null || transferAmount > BigInt(detail.remainingAmountVnd) || !transferReference.trim() || localDemo ||
         ((detail.payment.method === 'COD' || detail.payment.method === 'MOMO' || detail.payment.method === 'VNPAY') && successEvidence.trim().length < 8) ||
        (detail.payment.method === 'VNPAY' && providerBlocked)) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await recordAdminRefundTransfer(detail.id, {
        amountVnd,
        transferReference: transferReference.trim(),
        ...(manualEvidenceRequired ? { successEvidence: successEvidence.trim() } : {}),
        idempotencyKey: `refund-${crypto.randomUUID()}`,
        expectedVersion: detail.version,
      });
      setNotice(result.refundCase.status === 'REFUNDED' ? 'Đã xác nhận hoàn đủ số tiền mục tiêu.' : 'Đã ghi nhận lần hoàn thực tế.');
      setConfirmOpen(false);
      setAmountVnd('');
      setTransferReference('');
      setSuccessEvidence('');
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

  const title = refundCaseId ? `Hồ sơ hoàn ${detail?.order.orderCode ?? ''}`.trim() : 'Hồ sơ hoàn tiền';
  const localDemo = Boolean(detail && isDemoFinancialFixture(detail.demoOnly || detail.payment.demoOnly, detail.payment.method, detail.payment.providerId));
  const localDemoForList = (refund: AdminRefundDto) => isDemoFinancialFixture(refund.demoOnly || refund.payment.demoOnly, refund.payment.method, refund.payment.providerId);
  const localDemoForDetail = localDemo;
  const receiptTotal = receiptAmountTotal(sourcePayment);
  const transferAmount = /^[1-9]\d*$/.test(amountVnd) ? BigInt(amountVnd) : null;
  const remainingBefore = detail ? BigInt(detail.remainingAmountVnd) : 0n;
  const manualEvidenceRequired = detail?.payment.method === 'COD' || detail?.payment.method === 'MOMO' || detail?.payment.method === 'VNPAY';
  const transferAllowed = transferAmount !== null && transferAmount <= remainingBefore && Boolean(transferReference.trim()) &&
    (!manualEvidenceRequired || successEvidence.trim().length >= 8) && !localDemoForDetail && !saving && !(detail?.payment.method === 'VNPAY' && providerBlocked);
  const remainingAfter = transferAmount !== null && transferAmount <= remainingBefore ? remainingBefore - transferAmount : null;

  return (
    <div className="grid gap-6">
      <div ref={headingRef} tabIndex={-1} className="flex flex-wrap items-end justify-between gap-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <SectionHeading icon={<RefreshCw className="size-4" />} title={title} titleId="admin-refunds-heading" description="Theo dõi số cần hoàn, đã hoàn và còn lại." level="h1" className="mb-0" />
        {refundCaseId && detail ? <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="min-h-11"><Link to={`/admin/orders/${encodeURIComponent(detail.order.id)}?q=${encodeURIComponent(detail.order.orderCode)}`}>Xem đơn hàng</Link></Button>
          <Button asChild variant="outline" className="min-h-11"><Link to={`/admin/payments/${encodeURIComponent(detail.payment.id)}?q=${encodeURIComponent(detail.order.orderCode)}`}>Xem thanh toán</Link></Button>
          <Link to={`/admin/refunds${location.search}`} className="inline-flex min-h-11 items-center gap-2 rounded-sm px-2 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Hồ sơ hoàn tiền</Link>
        </div> : refundCaseId ? <Link to={`/admin/refunds${location.search}`} className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><ArrowLeft aria-hidden="true" className="size-4" />Hồ sơ hoàn tiền</Link> : null}
      </div>
      {notice && <FormMessage title="Đã cập nhật hồ sơ hoàn" message={notice} variant="success" />}
      {refundCaseId && error && <FormMessage title="Chưa tải hoặc cập nhật được hồ sơ hoàn" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>Tải lại</Button>} />}
      {localDemo && <FormMessage title="Hồ sơ thanh toán mô phỏng — không dùng tiền thật" message="Đây là dữ liệu demo. Không có khoản tiền thật được nhận hoặc chuyển hoàn; thao tác ghi nhận chuyển tiền được khóa cho hồ sơ này." variant="info" />}
      {refundCaseId && loading && <LoadingStatus>Đang tải hồ sơ hoàn tiền…</LoadingStatus>}

      {!refundCaseId && <>
        <Button asChild variant="outline" className="w-fit"><Link to="/admin/refunds/returns">Xem yêu cầu trả hàng</Link></Button>
        <ListSearchForm id="admin-refund-search" label="Tìm theo mã đơn" value={draft.q} maxLength={80} placeholder="Nhập mã đơn" onChange={(value) => setDraft((current) => ({ ...current, q: value }))} onSubmit={applyFilters} onClear={clearFilters} className="border border-line bg-surface p-4" fieldsClassName="sm:grid-cols-2 xl:grid-cols-5">
          <FormField id="admin-refund-status" label="Trạng thái hoàn"><Select value={draft.status} onValueChange={(status) => setDraft((current) => ({ ...current, status }))}><SelectTrigger id="admin-refund-status" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="PENDING_REVIEW">Chờ xử lý</SelectItem><SelectItem value="PARTIALLY_REFUNDED">Hoàn một phần</SelectItem><SelectItem value="REFUNDED">Đã hoàn đủ</SelectItem></SelectContent></Select></FormField>
          <FormField id="admin-refund-reason" label="Lý do"><Select value={draft.reason} onValueChange={(reason) => setDraft((current) => ({ ...current, reason }))}><SelectTrigger id="admin-refund-reason" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tất cả lý do</SelectItem><SelectItem value="PAYMENT_AFTER_EXPIRY">Tiền đến sau hạn</SelectItem><SelectItem value="PAYMENT_AFTER_CANCELLATION">Tiền đến sau khi hủy</SelectItem><SelectItem value="PD05_SURPLUS">Hoàn phần tiền dư</SelectItem><SelectItem value="VNPAY_CANCELLED_UNVERIFIED_TIME">VNPAY chưa xác minh thời điểm</SelectItem></SelectContent></Select></FormField>
          <FormField id="admin-refund-from" label="Tạo từ ngày"><Input id="admin-refund-from" type="date" value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} /></FormField>
          <FormField id="admin-refund-to" label="Tạo đến ngày"><Input id="admin-refund-to" type="date" value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} /></FormField>
        </ListSearchForm>
        <div className="min-w-0 border border-line bg-surface p-4 sm:p-6">
          <div className="w-full overflow-x-auto border-y border-line"><table className="w-full min-w-[58rem] table-fixed border-collapse text-left text-sm"><thead className="bg-surface-muted text-secondary-text"><tr><th scope="col" className="w-[18%] px-2 py-3 font-medium">Đơn / lý do</th><th scope="col" className="w-[14%] px-2 py-3 font-medium">Trạng thái</th><th scope="col" className="w-[12%] px-2 py-3 font-medium">Cần hoàn</th><th scope="col" className="w-[12%] px-2 py-3 font-medium">Đã hoàn</th><th scope="col" className="w-[12%] px-2 py-3 font-medium">Còn lại</th><th scope="col" className="w-[17%] px-2 py-3 font-medium">Phương thức</th><th scope="col" className="w-[15%] px-2 py-3 text-right font-medium">Thao tác</th></tr></thead><tbody className="divide-y divide-line">{loading ? <tr><td colSpan={7} className="p-4"><LoadingStatus>Đang tải hồ sơ hoàn tiền…</LoadingStatus></td></tr> : error ? <tr><td colSpan={7} className="p-4"><FormMessage title="Chưa tải được hồ sơ hoàn" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>Tải lại</Button>} /></td></tr> : list?.refunds.length === 0 ? <tr><td colSpan={7} className="p-4 text-secondary-text">Chưa có hồ sơ hoàn tiền phù hợp.</td></tr> : list?.refunds.map((refund) => <tr key={refund.id}>
            <td className="px-2 py-4"><Link to={`/admin/orders/${encodeURIComponent(refund.order.id)}?q=${encodeURIComponent(refund.order.orderCode)}`} className="break-all font-semibold text-forest underline decoration-line-accent underline-offset-4">{refund.order.orderCode}</Link>{refund.order.status === 'CANCELLED' && <span className="mt-2 block"><AdminStatusBadge tone="negative">Đơn đã hủy</AdminStatusBadge></span>}{localDemoForList(refund) && <span className="mt-2 block"><AdminStatusBadge>Thanh toán mô phỏng</AdminStatusBadge></span>}<span className="mt-2 block text-xs leading-5 text-secondary-text">{refundReasonLabel(refund.reason)}</span></td>
            <td className="px-2 py-4"><AdminStatusBadge tone={refundStatusTone(refund.status)}>{refundStatusLabel(refund.status, refund.demoOnly)}</AdminStatusBadge></td>
            <td className="px-2 py-4 font-medium tabular-nums text-ink">{formatVnd(refund.targetAmountVnd)}</td><td className="px-2 py-4 tabular-nums text-ink">{formatVnd(refund.amountRefundedVnd)}</td><td className="px-2 py-4 font-medium tabular-nums text-ink">{formatVnd(refund.remainingAmountVnd)}</td><td className="px-2 py-4 text-ink">{paymentMethodLabel(refund.payment.method)}{localDemoForList(refund) && <span className="mt-1 block text-xs text-secondary-text">Không dùng tiền thật</span>}</td>
             <td className="px-2 py-3 text-right"><AdminTableActions recordLabel={`Hồ sơ hoàn đơn ${refund.order.orderCode}`} primary={<Button asChild variant="outline"><Link to={`/admin/refunds/${encodeURIComponent(refund.id)}${location.search}`}>Chi tiết</Link></Button>} /></td>
          </tr>)}</tbody></table></div>
          {!loading && !error && list && <ListPagination page={list.page} pageSize={list.limit} totalItems={list.totalItems} label="hồ sơ hoàn" alwaysShowControls pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS} onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit }, 'page')} onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />}
        </div>
      </>}

      {refundCaseId && !loading && detail && <>
        <section className="grid gap-4 border border-line bg-surface p-5 sm:grid-cols-2 sm:p-6">
          <div><p className="text-sm text-secondary-text">Đơn hàng</p><Link to={`/admin/orders/${encodeURIComponent(detail.order.id)}?q=${encodeURIComponent(detail.order.orderCode)}`} className="mt-1 inline-flex min-h-11 items-center font-semibold text-forest underline decoration-line-accent underline-offset-4">Xem đơn hàng {detail.order.orderCode}</Link><div className="mt-2"><AdminStatusBadge tone={orderStatusTone(detail.order.status)}>{orderStatusLabel(detail.order.status)}</AdminStatusBadge></div></div>
          <div><p className="text-sm text-secondary-text">Trạng thái hoàn</p><div className="mt-2"><AdminStatusBadge tone={refundStatusTone(detail.status)}>{refundStatusLabel(detail.status, detail.demoOnly)}</AdminStatusBadge></div></div>
          <div><p className="text-sm text-secondary-text">Lý do</p><p className="mt-1 text-ink">{refundReasonLabel(detail.reason)}</p></div>
          <div><p className="text-sm text-secondary-text">Phương thức nguồn</p><p className="mt-1 text-ink">{paymentMethodLabel(detail.payment.method)}</p>{localDemoForDetail && <div className="mt-2"><AdminStatusBadge>Thanh toán mô phỏng — không dùng tiền thật</AdminStatusBadge></div>}</div>
          <div className="grid gap-3 sm:col-span-2"><h2 className="text-base font-semibold text-ink">Tóm tắt số tiền hoàn</h2><AdminFinancialMetrics label="Tóm tắt số tiền hoàn" items={[
            { label: 'Cần hoàn', value: formatVnd(detail.targetAmountVnd) },
            { label: 'Đã hoàn', value: formatVnd(detail.amountRefundedVnd) },
            { label: 'Còn lại', value: formatVnd(detail.remainingAmountVnd), emphasis: BigInt(detail.remainingAmountVnd) > 0n },
          ]} /></div>
          {detail.order.status === 'CANCELLED' && <p role="status" className="sm:col-span-2 border border-line-accent bg-surface-muted p-3 text-sm leading-6 text-ink">Đơn đã hủy. Trạng thái này không đồng nghĩa tiền chưa nhận hoặc đã hoàn; theo dõi riêng số đã nhận, đối soát và các lần hoàn.</p>}
          {receiptTotal !== null ? <div className="sm:col-span-2 border-t border-line pt-3"><p className="text-sm text-secondary-text">Khoản nhận đã xác minh</p><p className="mt-1 font-semibold tabular-nums text-ink">{formatVnd(receiptTotal.toString())}</p><p className="mt-1 text-xs leading-5 text-secondary-text">Tổng các receipt có trong hồ sơ thanh toán nguồn; số đã phân bổ cho đơn được xem riêng tại chi tiết thanh toán.</p></div> : sourcePaymentError ? <p role="status" className="sm:col-span-2 border-t border-line pt-3 text-sm text-secondary-text">{sourcePaymentError}</p> : null}
        </section>

        {sourcePayment && <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-ink">Giao dịch nguồn</h2><p className="mt-1 text-sm text-secondary-text">Các khoản receipt liên kết với hồ sơ hoàn này.</p></div><Button asChild variant="outline" className="min-h-11"><Link to={`/admin/payments/${encodeURIComponent(detail.payment.id)}?q=${encodeURIComponent(detail.order.orderCode)}`}>Mở giao dịch thanh toán</Link></Button></div>
          {detail.receiptEventIds.length === 0 ? <p className="text-sm text-secondary-text">Chưa có mã receipt nguồn trong hồ sơ này.</p> : <ul className="grid gap-2 p-0">{detail.receiptEventIds.map((receiptId) => <li key={receiptId} className="list-none break-all border-t border-line pt-2 text-sm text-ink">Mã khoản nhận: {receiptId}</li>)}</ul>}
          {detail.order.status === 'CANCELLED' && <div className="grid gap-3 border-t border-line pt-3 text-sm sm:grid-cols-2"><div><p className="text-xs text-secondary-text">Đã phân bổ thanh toán cho đơn</p><p className="mt-1 font-medium tabular-nums text-ink">{formatVnd(sourcePayment.verifiedReceivedAmountVnd)}</p></div><div><p className="text-xs text-secondary-text">Trạng thái thanh toán</p><p className="mt-1"><AdminStatusBadge tone={paymentStatusTone(sourcePayment.status)}>{paymentStatusLabel(sourcePayment.status)}</AdminStatusBadge></p></div></div>}
        </section>}

        <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6"><div><h2 className="text-lg font-semibold text-ink">Lịch sử từng lần hoàn</h2><p className="mt-1 text-sm text-secondary-text">{localDemoForDetail ? 'Các dòng mô phỏng dưới đây không xác nhận có tiền thật được chuyển.' : 'Chỉ các khoản đã chuyển thực tế mới xuất hiện ở đây.'}</p></div>
          {detail.transfers.length === 0 && <p className="text-sm text-secondary-text">Chưa ghi nhận lần hoàn thực tế nào.</p>}
          <ol className="grid gap-3 p-0">{detail.transfers.map((transfer) => {
            const simulatedTransfer = localDemoForDetail || transfer.demoOnly === true;
              return <li key={safeText(transfer.id)} className="list-none border-t border-line pt-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="m-0 font-semibold tabular-nums text-ink">{formatMaybeVnd(transfer.amountVnd)}</p><AdminStatusBadge tone={simulatedTransfer ? 'neutral' : 'positive'}>{simulatedTransfer ? 'Khoản hoàn mô phỏng' : 'Đã ghi nhận đã chuyển'}</AdminStatusBadge></div><dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3"><div><dt className="text-xs text-secondary-text">Mã giao dịch</dt><dd className="mt-1 break-all text-ink">{safeText(transfer.bankReference)}</dd></div><div><dt className="text-xs text-secondary-text">Xác nhận lúc</dt><dd className="mt-1 text-ink">{formatTimestamp(typeof transfer.verifiedAt === 'string' ? transfer.verifiedAt : null)}</dd></div><div><dt className="text-xs text-secondary-text">Tài khoản ghi nhận</dt><dd className="mt-1 break-all text-ink">{safeText(transfer.actorId)}</dd></div></dl>{typeof transfer.refundSuccessEvidence === 'string' && transfer.refundSuccessEvidence && <p className="mt-2 text-sm text-secondary-text">Bằng chứng thành công: {safeText(transfer.refundSuccessEvidence)}</p>}{simulatedTransfer && <p className="mt-2 text-xs leading-5 text-secondary-text">Đây là dữ liệu mô phỏng; không có khoản tiền thật được chuyển.</p>}</li>;
          })}</ol>
        </section>

        {detail.payment.method === 'VNPAY' && !localDemoForDetail && <RefundAttemptPanel key={detail.id} kind="CASE" targetId={detail.id} onBlocked={setProviderBlocked} />}
        {detail.status !== 'REFUNDED' && !localDemoForDetail && <section className="grid gap-4 border border-line bg-surface p-5 sm:p-6">
          <div><h2 className="text-lg font-semibold text-ink">Ghi nhận lần hoàn thủ công</h2><p className="mt-1 text-sm leading-6 text-secondary-text">Thực hiện chuyển tiền bên ngoài hệ thống. Chỉ ghi nhận sau khi đã xác nhận giao dịch thành công.</p></div>
          <form className="grid gap-4 sm:max-w-xl" onSubmit={(event) => { event.preventDefault(); if (transferAllowed) { const button = event.currentTarget.querySelector('button[type=submit]'); if (button instanceof HTMLButtonElement) { triggerRef.current = button; setConfirmOpen(true); } } }}>
            <FormField id="admin-refund-amount" label="Số tiền đã chuyển (VND)"><Input id="admin-refund-amount" inputMode="numeric" value={amountVnd} onChange={(event) => setAmountVnd(event.target.value)} aria-describedby="admin-refund-amount-preview" /></FormField>
            <FormField id="admin-refund-reference" label="Mã giao dịch hoàn"><Input id="admin-refund-reference" value={transferReference} maxLength={120} onChange={(event) => setTransferReference(event.target.value)} /></FormField>
            {manualEvidenceRequired && <FormField id="admin-refund-evidence" label="Bằng chứng giao dịch thành công"><textarea id="admin-refund-evidence" rows={3} maxLength={2000} value={successEvidence} onChange={(event) => setSuccessEvidence(event.target.value)} aria-describedby="admin-refund-evidence-help" className="w-full rounded-md border border-line bg-surface px-3 py-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" /><p id="admin-refund-evidence-help" className="text-sm text-secondary-text">Ghi mã xác nhận hoặc thông tin thành công đã đối chiếu bên ngoài. Không nhập số tài khoản.</p></FormField>}
            <div id="admin-refund-amount-preview" aria-live="polite" className="border border-line bg-surface-muted p-3 text-sm">
              <p className="font-medium text-ink">Còn lại hiện tại: {formatVnd(detail.remainingAmountVnd)}</p>
              {remainingAfter !== null ? <p className="mt-1 text-secondary-text">Sau lần hoàn này còn: {formatVnd(remainingAfter.toString())}</p> : amountVnd ? <p className="mt-1 text-error">Nhập số nguyên dương không vượt phần còn lại.</p> : <p className="mt-1 text-secondary-text">Nhập số tiền đã chuyển để xem phần còn lại sau lần hoàn.</p>}
            </div>
            <Button type="submit" variant="outline" className="min-h-11 sm:w-fit" disabled={!transferAllowed}>{saving ? 'Đang ghi nhận…' : 'Ghi nhận lần hoàn'}</Button>
          </form>
        </section>}
        <ConfirmActionDialog open={confirmOpen} title="Xác nhận đã chuyển khoản hoàn?" description="Chỉ tiếp tục sau khi đã kiểm tra giao dịch thành công bên ngoài hệ thống." subject={<span>{detail.order.orderCode}</span>} impact={`Mã giao dịch: ${transferReference.trim() || 'Chưa nhập'}. Bằng chứng: ${successEvidence.trim() || 'Chưa nhập'}. Số tiền ghi nhận: ${transferAmount === null ? 'Chưa nhập' : formatVnd(transferAmount.toString())}. Còn lại sau lần hoàn: ${remainingAfter === null ? 'Chưa xác định' : formatVnd(remainingAfter.toString())}. Đơn hàng và tồn kho không thay đổi.`} confirmLabel="Ghi nhận đã hoàn thành công" destructive={false} pending={saving} triggerRef={triggerRef} fallbackFocusRef={headingRef} onOpenChange={setConfirmOpen} onConfirm={() => void confirmTransfer()} />
      </>}
    </div>
  );
}
