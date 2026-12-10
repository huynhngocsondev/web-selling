import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { PackageCheck } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  actOnAdminReturn,
  getAdminReturn,
  getAdminReturns,
  refundEvidenceUrl,
  returnEvidenceUrl,
  type CustomerReturnRequestDto,
} from '../api';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import FormField from '../components/FormField';
import AdminTableActions from '../components/AdminTableActions';
import ListPagination from '../components/ListPagination';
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
import { returnReasonLabel } from '../orders/return-labels';
import RefundAttemptPanel from './RefundAttemptPanel';
import AdminRefundEvidencePicker, { type RefundEvidenceDraft } from './AdminRefundEvidencePicker';
import RefundWorkflowSteps from './RefundWorkflowSteps';

const statusText: Record<string, string> = {
  SUBMITTED: 'Đã gửi',
  REVIEWING: 'Đang xem xét',
  WAITING_RETURN: 'Chờ trả hàng',
  INSPECTING: 'Đang kiểm tra',
  REFUND_PENDING: 'Chờ hoàn tiền',
  COMPLETED: 'Đã xử lý',
  REJECTED: 'Đã từ chối',
};
const formatVnd = (value: string) => `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
type LineDraft = {
  approvedQty: string;
  decisionReason: string;
  receivedQty: string;
  acceptedQty: string;
  inspectionReason: string;
  storeFault: boolean;
};

export default function AdminReturnsPage() {
  const toast = useToast();
  const { returnId } = useParams();
  const [params, setParams] = useSearchParams();
  const returnsListHref = `/admin/refunds${params.size ? `?${params.toString()}` : ''}`;
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const page = readPositivePage(params.get('page'));
  const limit = readAdminPageSize(params.get('limit'));
  const [draftQ, setDraftQ] = useState(q);
  const [draftStatus, setDraftStatus] = useState(status);
  const [list, setList] = useState<Awaited<ReturnType<typeof getAdminReturns>> | null>(null);
  const [detail, setDetail] = useState<CustomerReturnRequestDto | null>(null);
  const [lines, setLines] = useState<Record<string, LineDraft>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState<'' | 'BANK_TRANSFER' | 'CASH'>('');
  const [refundEvidence, setRefundEvidence] = useState<RefundEvidenceDraft[]>([]);
  const [refundNote, setRefundNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const key = useRef<string | null>(null);
  const [manualShipping, setManualShipping] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [cancelDecisionReason, setCancelDecisionReason] = useState('');
  const [providerBlocked, setProviderBlocked] = useState(true);
  const actionKeys = useRef<{ review: string | null; inspect: string | null }>({
    review: null,
    inspect: null,
  });
  const headingDetail = detail?.id === returnId ? detail : null;
  const isPaidCancellation = headingDetail?.type === 'CANCEL_PAID_BEFORE_SHIPPING';
  const requestTitle = headingDetail
    ? `${isPaidCancellation ? 'Hủy đơn và hoàn tiền' : 'Yêu cầu trả hàng'} ${headingDetail.orderCode}`
    : returnId
      ? 'Chi tiết yêu cầu'
      : 'Yêu cầu trả hàng';
  const workflowTitles = ['Xét duyệt', 'Nhận và kiểm tra', 'Xác nhận nghĩa vụ', 'Ghi nhận hoàn tiền'];
  const workflowSteps = detail
    ? workflowTitles.map((title, index) => ({
        title,
        state: detail.workflowStages[index]?.state ?? 'missing',
      }))
    : [];
  useEffect(() => {
    setManualShipping('');
    setManualReason('');
    setCancelDecisionReason('');
    setReference('');
    setAmount('');
    setRefundMethod('');
    setRefundEvidence([]);
    setRefundNote('');
    setConfirmed(false);
    key.current = null;
    actionKeys.current = { review: null, inspect: null };
  }, [returnId]);
  useEffect(() => {
    setDraftQ(q);
    setDraftStatus(status);
  }, [q, status]);
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (returnId) {
        const result = (await getAdminReturn(returnId)).request;
        setDetail(result);
        setLines(
          Object.fromEntries(
            result.lines.map((line) => [
              line.orderItemId,
              {
                approvedQty: line.requestedQty,
                decisionReason: '',
                receivedQty: line.approvedQty,
                acceptedQty: line.approvedQty,
                inspectionReason: '',
                storeFault: false,
              },
            ]),
          ),
        );
      } else {
        setList(await getAdminReturns({ page, limit, q: q || undefined, status: status || undefined }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa tải được yêu cầu.');
    } finally {
      setLoading(false);
    }
  }, [returnId, page, limit, q, status]);
  useEffect(() => {
    void load();
  }, [load]);
  function change(id: string, patch: Partial<LineDraft>) {
    setLines((current) => ({ ...current, [id]: { ...current[id]!, ...patch } }));
    actionKeys.current = { review: null, inspect: null };
  }
  function filter(event: FormEvent) {
    event.preventDefault();
    patchListQuery(setParams, { q: draftQ.trim() || undefined, status: draftStatus || undefined });
  }
  async function act(action: 'review' | 'inspect' | 'refund-transfers' | 'cancel-approve' | 'cancel-reject') {
    if (!detail || busy) return;
    setError('');
    setBusy(true);
    try {
      let body: unknown;
      if (action === 'cancel-approve' || action === 'cancel-reject') {
        actionKeys.current.review ??= `paid-cancel-review-${crypto.randomUUID()}`;
        body = {
          idempotencyKey: actionKeys.current.review,
          expectedVersion: detail.version,
          decision: action === 'cancel-approve' ? 'APPROVE' : 'REJECT',
          reason: cancelDecisionReason,
        };
      } else if (action === 'review') {
        actionKeys.current.review ??= `return-review-${crypto.randomUUID()}`;
        body = {
          idempotencyKey: actionKeys.current.review,
          expectedVersion: detail.version,
          lines: detail.lines.map((line) => ({
            orderItemId: line.orderItemId,
            approvedQty: lines[line.orderItemId]!.approvedQty,
            decisionReason: lines[line.orderItemId]!.decisionReason,
          })),
        };
      } else if (action === 'inspect') {
        actionKeys.current.inspect ??= `return-inspect-${crypto.randomUUID()}`;
        body = {
          idempotencyKey: actionKeys.current.inspect,
          expectedVersion: detail.version,
          ...(manualShipping
            ? { manualShippingVnd: manualShipping, manualShippingReason: manualReason }
            : {}),
          lines: detail.lines.map((line) => ({
            orderItemId: line.orderItemId,
            receivedQty: lines[line.orderItemId]!.receivedQty,
            acceptedQty: lines[line.orderItemId]!.acceptedQty,
            inspectionReason: lines[line.orderItemId]!.inspectionReason,
            storeFault: lines[line.orderItemId]!.storeFault,
          })),
        };
      } else {
        if (
          !detail.refund ||
          !confirmed ||
          !refundMethod ||
          (refundMethod === 'BANK_TRANSFER' && !reference.trim()) ||
          refundEvidence.length < 1 ||
          (detail.paymentMethod === 'VNPAY' && providerBlocked)
        )
          throw new Error(
            'Chọn phương thức hoàn, đính kèm ảnh chứng từ và xử lý lần hoàn cũ đang chờ xác minh (nếu có).',
          );
        key.current ??= `return-refund-${crypto.randomUUID()}`;
        body = {
          obligationId: detail.refund.id,
          expectedVersion: detail.refund.version,
          amountVnd: amount,
          refundMethod,
          ...(refundMethod === 'BANK_TRANSFER' ? { transferReference: reference.trim() } : {}),
          evidenceIds: refundEvidence.map((item) => item.id),
          ...(refundNote.trim() ? { refundNote: refundNote.trim() } : {}),
          idempotencyKey: key.current,
          actualTransferConfirmed: true,
        };
      }
      await actOnAdminReturn(
        detail.id,
        action === 'cancel-approve' || action === 'cancel-reject' ? 'paid-cancellation-review' : action,
        body,
      );
      toast.success({ title: 'Đã cập nhật', message: 'Đã cập nhật yêu cầu.' });
      if (action === 'cancel-approve' || action === 'cancel-reject') {
        actionKeys.current.review = null;
        setCancelDecisionReason('');
      }
      if (action === 'review' || action === 'inspect') actionKeys.current[action] = null;
      if (action === 'inspect') {
        setManualShipping('');
        setManualReason('');
      }
      if (action === 'refund-transfers') {
        key.current = null;
        setReference('');
        setAmount('');
        setRefundMethod('');
        setRefundEvidence([]);
        setRefundNote('');
        setConfirmed(false);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa xử lý được yêu cầu.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-6">
      <SectionHeading
        icon={<PackageCheck className="size-4" />}
        title={requestTitle}
        titleId="admin-returns-heading"
        description={
          isPaidCancellation
            ? 'Theo dõi quyết định hủy và khoản hoàn của đơn đã thanh toán.'
            : headingDetail || !returnId
              ? 'Theo dõi sản phẩm trả và tiến độ hoàn tiền.'
              : undefined
        }
        level="h1"
      />
      {returnId && (
        <Link className="text-forest underline underline-offset-4" to={returnsListHref}>
          Quay lại Hoàn tiền
        </Link>
      )}
      {error && <FormMessage title="Chưa hoàn tất thao tác" message={error} />}
      {loading && <LoadingStatus>Đang tải yêu cầu…</LoadingStatus>}
      {!returnId && !loading && (
        <>
          <form onSubmit={filter} className="grid gap-3 border border-line bg-surface p-4 sm:grid-cols-3">
            <label htmlFor="return-search">
              Mã đơn
              <Input id="return-search" value={draftQ} onChange={(e) => setDraftQ(e.target.value)} />
            </label>
            <label htmlFor="return-status">
              Trạng thái
              <select
                id="return-status"
                className="block min-h-11 w-full border border-line bg-surface px-3"
                value={draftStatus}
                onChange={(e) => setDraftStatus(e.target.value)}
              >
                <option value="">Tất cả</option>
                {Object.entries(statusText).map(([code, text]) => (
                  <option value={code} key={code}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" className="self-end">
              Tìm kiếm
            </Button>
          </form>
          <div className="border border-line bg-surface p-4">
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[64rem] table-fixed text-left text-sm">
                <thead>
                  <tr>
                    <th>Yêu cầu / khách</th>
                    <th>Mã đơn</th>
                    <th>Loại / ngày</th>
                    <th>Trạng thái</th>
                    <th>Cần hoàn</th>
                    <th>Đã hoàn</th>
                    <th className="text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {list?.requests.map((item) => (
                    <tr key={item.id}>
                      <td className="break-all py-3">
                        {item.id}
                        <span className="block text-xs text-secondary-text">Khách: {item.customerId}</span>
                      </td>
                      <td className="break-all">{item.orderCode}</td>
                      <td>
                        {item.type === 'CANCEL_PAID_BEFORE_SHIPPING' ? 'Hủy và hoàn tiền' : 'Trả hàng'}
                        <span className="block text-xs text-secondary-text">
                          {new Date(item.createdAt).toLocaleString('vi-VN')}
                        </span>
                      </td>
                      <td>{statusText[item.status] ?? item.status}</td>
                      <td>{item.refund ? formatVnd(item.refund.targetAmountVnd) : '—'}</td>
                      <td>{item.refund ? formatVnd(item.refund.amountRefundedVnd) : '—'}</td>
                      <td className="py-2 text-right">
                        <AdminTableActions
                          recordLabel={`Yêu cầu ${item.orderCode}`}
                          primary={
                            <Button asChild variant="outline">
                              <Link to={`/admin/refunds/returns/${item.id}?${params}`}>Chi tiết</Link>
                            </Button>
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 md:hidden">
              {list?.requests.map((item) => (
                <div key={item.id} className="border-b border-line pb-3 text-sm">
                  <p className="break-all">Yêu cầu: {item.id}</p>
                  <p className="break-all">Khách: {item.customerId}</p>
                  <p>Đơn: {item.orderCode}</p>
                  <p>
                    Loại: {item.type === 'CANCEL_PAID_BEFORE_SHIPPING' ? 'Hủy và hoàn tiền' : 'Trả hàng'} ·
                    Ngày: {new Date(item.createdAt).toLocaleString('vi-VN')}
                  </p>
                  <p>Trạng thái: {statusText[item.status] ?? item.status}</p>
                  <p>Cần hoàn: {item.refund ? formatVnd(item.refund.targetAmountVnd) : '—'}</p>
                  <p>Đã hoàn: {item.refund ? formatVnd(item.refund.amountRefundedVnd) : '—'}</p>
                  <AdminTableActions
                    recordLabel={`Yêu cầu ${item.orderCode}`}
                    primary={
                      <Button asChild variant="outline">
                        <Link to={`/admin/refunds/returns/${item.id}?${params}`}>Chi tiết</Link>
                      </Button>
                    }
                  />
                </div>
              ))}
            </div>
            {list?.requests.length === 0 && (
              <p className="py-4 text-secondary-text">Chưa có yêu cầu phù hợp.</p>
            )}
            {list && (
              <ListPagination
                page={list.page}
                pageSize={list.limit}
                totalItems={list.totalItems}
                label="yêu cầu"
                alwaysShowControls
                pageSizeOptions={ADMIN_PAGE_SIZE_OPTIONS}
                onPageSizeChange={(value) => patchListQuery(setParams, { limit: value }, 'page')}
                onPageChange={(value) => patchListQuery(setParams, { page: value }, null)}
              />
            )}
          </div>
        </>
      )}
      {returnId && !loading && detail && (
        <>
          <RefundWorkflowSteps steps={workflowSteps} />
          {isPaidCancellation && detail.status === 'REFUND_PENDING' && (
            <FormMessage
              title="Đơn đã hủy, còn khoản tiền cần hoàn"
              message="Không cần nhận hoặc kiểm tra hàng. Chỉ ghi nhận khoản hoàn sau khi đã thực tế hoàn tiền cho khách."
              variant="info"
            />
          )}
          {detail.type === 'RETURN_DELIVERED' &&
            ['REFUND_PENDING', 'COMPLETED'].includes(detail.status) &&
            !detail.inventoryHandling && (
              <Link
                className="inline-flex min-h-11 w-fit items-center text-forest underline underline-offset-4"
                to="/admin/inventory/returns"
              >
                Mở khu Kho để xử lý hàng trả
              </Link>
            )}
          {detail.demoOnly && (
            <FormMessage
              title="Dữ liệu mô phỏng — không dùng tiền thật"
              message="Không có khoản tiền thật được nhận hoặc chuyển; thao tác ghi nhận hoàn bị khóa."
              variant="info"
            />
          )}
          <section
            className="grid gap-4 border border-line bg-surface p-5 sm:p-6"
            aria-labelledby="admin-return-record-heading"
          >
            <h2 id="admin-return-record-heading" className="text-lg font-semibold text-ink">
              Thông tin hồ sơ
            </h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-secondary-text">Mã yêu cầu</dt>
                <dd className="mt-1 break-all font-medium text-ink">{detail.id}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">Mã đơn</dt>
                <dd className="mt-1">
                  <Link
                    className="break-all font-semibold text-forest underline underline-offset-4"
                    to={`/admin/orders/${detail.orderId}?q=${encodeURIComponent(detail.orderCode)}`}
                  >
                    {detail.orderCode}
                  </Link>
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">Khách hàng</dt>
                <dd className="mt-1 text-ink">{detail.customerName || 'Chưa có dữ liệu'}</dd>
              </div>
              <div>
                <dt className="text-secondary-text">Ngày gửi</dt>
                <dd className="mt-1 tabular-nums text-ink">
                  {new Date(detail.createdAt).toLocaleString('vi-VN')}
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">Loại hồ sơ</dt>
                <dd className="mt-1 text-ink">
                  {detail.type === 'CANCEL_PAID_BEFORE_SHIPPING'
                    ? 'Hủy đơn đã thanh toán trước khi giao'
                    : 'Trả hàng sau giao'}
                </dd>
              </div>
              <div>
                <dt className="text-secondary-text">Trạng thái</dt>
                <dd className="mt-1">
                  <span className="inline-flex rounded-full bg-surface-muted px-3 py-1 text-sm text-ink">
                    {statusText[detail.status] ?? 'Chưa có dữ liệu'}
                  </span>
                </dd>
              </div>
            </dl>
            {detail.reason && (
              <div>
                <p className="text-sm text-secondary-text">Lý do</p>
                <p className="mt-1 whitespace-pre-wrap text-ink">{detail.reason}</p>
              </div>
            )}
            {detail.type === 'CANCEL_PAID_BEFORE_SHIPPING' && detail.status === 'SUBMITTED' && (
              <div className="grid gap-3 border-t border-line pt-4">
                <FormField id="paid-cancel-decision-reason" label="Lý do quyết định">
                  <Input
                    id="paid-cancel-decision-reason"
                    value={cancelDecisionReason}
                    onChange={(event) => {
                      setCancelDecisionReason(event.target.value);
                      actionKeys.current.review = null;
                    }}
                  />
                </FormField>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={busy || !cancelDecisionReason.trim()}
                    onClick={() => void act('cancel-approve')}
                  >
                    {busy ? 'Đang xử lý…' : 'Duyệt hủy và tạo nghĩa vụ hoàn'}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy || !cancelDecisionReason.trim()}
                    onClick={() => void act('cancel-reject')}
                  >
                    Từ chối yêu cầu
                  </Button>
                </div>
              </div>
            )}
          </section>

          {detail.type === 'RETURN_DELIVERED' && (
            <section
              className="grid gap-3 border border-line bg-surface p-5 sm:p-6"
              aria-labelledby="admin-return-lines-heading"
            >
              <h2 id="admin-return-lines-heading" className="text-lg font-semibold text-ink">
                Số lượng theo sản phẩm
              </h2>
              <p className="m-0 text-sm text-secondary-text">
                Quyết định hoàn tiền độc lập với việc kho phân loại hàng bán lại được.
              </p>
              <div className="overflow-x-auto border-y border-line">
                <table className="w-full min-w-[54rem] border-collapse text-left text-sm">
                  <thead className="bg-surface-muted text-secondary-text">
                    <tr>
                      <th className="px-3 py-3 font-medium">SKU</th>
                      <th className="px-3 py-3 font-medium">Yêu cầu</th>
                      <th className="px-3 py-3 font-medium">Duyệt</th>
                      <th className="px-3 py-3 font-medium">Đã nhận</th>
                      <th className="px-3 py-3 font-medium">Chấp nhận</th>
                      <th className="px-3 py-3 font-medium">Kho ghi nhận bán được</th>
                      <th className="px-3 py-3 font-medium">Tính hoàn tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {detail.lines.map((line) => {
                      const stockQty = detail.inventoryHandling?.lines
                        .filter((item) => item.orderItemId === line.orderItemId)
                        .reduce((sum, item) => sum + BigInt(item.sellableQty), 0n);
                      const legacyStockQty =
                        detail.stockReceipt?.lines
                          .filter((item) => item.orderItemId === line.orderItemId)
                          .reduce((sum, item) => sum + BigInt(item.quantity), 0n) ?? 0n;
                      const refundQty = detail.refund?.lines
                        .filter((item) => item.orderItemId === line.orderItemId)
                        .reduce((sum, item) => sum + BigInt(item.quantity), 0n);
                      return (
                        <tr key={line.orderItemId}>
                          <th scope="row" className="px-3 py-3 font-medium text-ink">
                            {line.sku}
                          </th>
                          <td className="px-3 py-3 tabular-nums">{line.requestedQty}</td>
                          <td className="px-3 py-3 tabular-nums">{line.approvedQty}</td>
                          <td className="px-3 py-3 tabular-nums">{line.receivedQty}</td>
                          <td className="px-3 py-3 tabular-nums">{line.acceptedQty}</td>
                          <td className="px-3 py-3 tabular-nums">
                            {detail.inventoryHandling
                              ? (stockQty ?? 0n).toString()
                              : legacyStockQty > 0n
                                ? `${legacyStockQty} (phiếu cũ)`
                                : 'Chưa xử lý tại kho'}
                          </td>
                          <td className="px-3 py-3 tabular-nums">
                            {refundQty === undefined ? 'Chưa có dữ liệu' : refundQty.toString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {detail.lines.map((line) => {
                const draft = lines[line.orderItemId];
                if (!draft) return null;
                return (
                  <fieldset key={line.orderItemId} className="grid gap-2 border-t border-line py-4">
                    <legend className="font-semibold text-ink">SKU {line.sku}</legend>
                    <p className="text-sm text-ink">
                      Yêu cầu {line.requestedQty} · Đã duyệt {line.approvedQty} · Đã nhận {line.receivedQty} ·
                      Được chấp nhận {line.acceptedQty}
                    </p>
                    <p className="whitespace-pre-wrap text-sm text-secondary-text">
                      Lý do: {returnReasonLabel(line.reason)}. {line.description} {line.explanation}
                    </p>
                    {line.evidenceIds.length > 0 && (
                      <div className="flex flex-wrap gap-3">
                        {line.evidenceIds.map((id) => (
                          <a
                            key={id}
                            className="text-forest underline underline-offset-4"
                            href={returnEvidenceUrl(id)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Xem ảnh minh chứng
                          </a>
                        ))}
                      </div>
                    )}
                    {line.decisionReason && (
                      <p className="text-sm text-secondary-text">Lý do xét duyệt: {line.decisionReason}</p>
                    )}
                    {line.inspectionReason && (
                      <p className="text-sm text-secondary-text">Lý do kiểm tra: {line.inspectionReason}</p>
                    )}
                    {detail.status === 'SUBMITTED' && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <FormField id={`approved-${line.orderItemId}`} label="Số lượng duyệt">
                          <Input
                            id={`approved-${line.orderItemId}`}
                            inputMode="numeric"
                            value={draft.approvedQty}
                            onChange={(event) =>
                              change(line.orderItemId, { approvedQty: event.target.value })
                            }
                          />
                        </FormField>
                        <FormField
                          id={`decision-${line.orderItemId}`}
                          label="Lý do nếu từ chối một phần hoặc toàn bộ"
                        >
                          <Input
                            id={`decision-${line.orderItemId}`}
                            value={draft.decisionReason}
                            onChange={(event) =>
                              change(line.orderItemId, { decisionReason: event.target.value })
                            }
                          />
                        </FormField>
                      </div>
                    )}
                    {detail.status === 'WAITING_RETURN' && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <FormField id={`received-${line.orderItemId}`} label="Số lượng đã nhận">
                          <Input
                            id={`received-${line.orderItemId}`}
                            inputMode="numeric"
                            value={draft.receivedQty}
                            onChange={(event) =>
                              change(line.orderItemId, { receivedQty: event.target.value })
                            }
                          />
                        </FormField>
                        <FormField id={`accepted-${line.orderItemId}`} label="Số lượng chấp nhận">
                          <Input
                            id={`accepted-${line.orderItemId}`}
                            inputMode="numeric"
                            value={draft.acceptedQty}
                            onChange={(event) =>
                              change(line.orderItemId, { acceptedQty: event.target.value })
                            }
                          />
                        </FormField>
                        <FormField id={`inspection-${line.orderItemId}`} label="Lý do nếu không chấp nhận đủ">
                          <Input
                            id={`inspection-${line.orderItemId}`}
                            value={draft.inspectionReason}
                            onChange={(event) =>
                              change(line.orderItemId, { inspectionReason: event.target.value })
                            }
                          />
                        </FormField>
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={draft.storeFault}
                            onChange={(event) =>
                              change(line.orderItemId, { storeFault: event.target.checked })
                            }
                          />{' '}
                          Hàng được chấp nhận thuộc lỗi cửa hàng
                        </label>
                      </div>
                    )}
                  </fieldset>
                );
              })}
              {detail.inventoryHandling && (
                <p className="text-sm text-secondary-text">
                  Kho đã ghi nhận lượng thực nhận và phân loại lúc{' '}
                  {new Date(detail.inventoryHandling.handledAt).toLocaleString('vi-VN')}.{' '}
                  {detail.inventoryHandling.receiptId
                    ? 'Phiếu nhập chỉ gồm lượng bán lại được.'
                    : 'Không có hàng bán lại được; không lập phiếu nhập.'}
                </p>
              )}
              {!detail.inventoryHandling && detail.stockReceipt && (
                <p className="text-sm text-secondary-text">
                  Lịch sử cũ: đã ghi sổ phiếu nhập {detail.stockReceipt.receiptCode}. Số liệu này được giữ
                  nguyên và không nhập lại.
                </p>
              )}
              {detail.status === 'WAITING_RETURN' && (
                <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                  <FormField id="return-manual-shipping" label="Phí giao hỗ trợ thêm (VND)">
                    <Input
                      id="return-manual-shipping"
                      inputMode="numeric"
                      value={manualShipping}
                      onChange={(event) => {
                        setManualShipping(event.target.value);
                        actionKeys.current.inspect = null;
                      }}
                    />
                  </FormField>
                  <FormField id="return-manual-shipping-reason" label="Lý do hỗ trợ phí giao">
                    <Input
                      id="return-manual-shipping-reason"
                      value={manualReason}
                      onChange={(event) => {
                        setManualReason(event.target.value);
                        actionKeys.current.inspect = null;
                      }}
                    />
                  </FormField>
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                {detail.status === 'SUBMITTED' && (
                  <Button disabled={busy} onClick={() => void act('review')}>
                    {busy ? 'Đang xét duyệt…' : 'Lưu xét duyệt từng dòng'}
                  </Button>
                )}
                {detail.status === 'WAITING_RETURN' && (
                  <Button disabled={busy} onClick={() => void act('inspect')}>
                    {busy ? 'Đang lưu…' : 'Xác nhận nhận và kiểm tra'}
                  </Button>
                )}
              </div>
            </section>
          )}

          {detail.refund && (
            <section
              className="grid gap-4 border border-line bg-surface p-5 sm:p-6"
              aria-labelledby="admin-return-refund-heading"
            >
              <h2 id="admin-return-refund-heading" className="text-lg font-semibold text-ink">
                Số tiền hoàn
              </h2>
              {detail.refund.lines.length > 0 ? (
                <>
                  <dl className="grid divide-y divide-line text-sm">
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="text-secondary-text">Tiền hàng được hoàn</dt>
                      <dd className="m-0 whitespace-nowrap text-right tabular-nums text-ink">
                        {formatVnd(
                          detail.refund.lines
                            .reduce((sum, line) => sum + BigInt(line.amountVnd), 0n)
                            .toString(),
                        )}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="text-secondary-text">Phí giao được hoàn</dt>
                      <dd className="m-0 whitespace-nowrap text-right tabular-nums text-ink">
                        {formatVnd(detail.refund.shippingAmountVnd)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="font-semibold text-ink">Tổng cần hoàn</dt>
                      <dd className="m-0 whitespace-nowrap text-right font-semibold tabular-nums text-ink">
                        {formatVnd(detail.refund.targetAmountVnd)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="text-secondary-text">Đã hoàn</dt>
                      <dd className="m-0 whitespace-nowrap text-right tabular-nums text-ink">
                        {formatVnd(detail.refund.amountRefundedVnd)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="font-semibold text-ink">Còn phải hoàn</dt>
                      <dd className="m-0 whitespace-nowrap text-right font-semibold tabular-nums text-forest">
                        {formatVnd(
                          (
                            BigInt(detail.refund.targetAmountVnd) - BigInt(detail.refund.amountRefundedVnd)
                          ).toString(),
                        )}
                      </dd>
                    </div>
                  </dl>
                </>
              ) : (
                <dl className="grid divide-y divide-line text-sm">
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="font-semibold text-ink">Tổng cần hoàn</dt>
                    <dd className="m-0 whitespace-nowrap text-right font-semibold tabular-nums text-ink">
                      {formatVnd(detail.refund.targetAmountVnd)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-secondary-text">Đã hoàn</dt>
                    <dd className="m-0 whitespace-nowrap text-right tabular-nums text-ink">
                      {formatVnd(detail.refund.amountRefundedVnd)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="font-semibold text-ink">Còn phải hoàn</dt>
                    <dd className="m-0 whitespace-nowrap text-right font-semibold tabular-nums text-forest">
                      {formatVnd(
                        (
                          BigInt(detail.refund.targetAmountVnd) - BigInt(detail.refund.amountRefundedVnd)
                        ).toString(),
                      )}
                    </dd>
                  </div>
                </dl>
              )}
              {detail.refund.shippingAdjustmentReason && (
                <p className="text-sm text-secondary-text">
                  Lý do điều chỉnh phí giao: {detail.refund.shippingAdjustmentReason} · Người thực hiện{' '}
                  {detail.refund.shippingAdjustmentBy ?? 'Chưa có dữ liệu'} ·{' '}
                  {detail.refund.shippingAdjustmentAt
                    ? new Date(detail.refund.shippingAdjustmentAt).toLocaleString('vi-VN')
                    : 'Chưa có dữ liệu'}
                </p>
              )}
              {BigInt(detail.refund.targetAmountVnd) > BigInt(detail.refund.amountRefundedVnd) &&
                !detail.demoOnly && (
                  <div className="grid gap-3 border-t border-line pt-4">
                    <h3 className="font-semibold text-ink">Ghi nhận khoản hoàn</h3>
                    <p className="text-sm leading-6 text-secondary-text">
                      Chỉ lưu lại khoản đã thực tế hoàn bên ngoài hệ thống; không tự chuyển tiền. Phương thức
                      thanh toán ban đầu: {detail.paymentMethod ?? 'Chưa có dữ liệu'}.
                    </p>
                    <FormField id="return-refund-method" label="Phương thức hoàn">
                      <Select
                        value={refundMethod}
                        onValueChange={(value) => {
                          setRefundMethod(value as 'BANK_TRANSFER' | 'CASH');
                          setReference('');
                          key.current = null;
                        }}
                        disabled={busy}
                      >
                        <SelectTrigger id="return-refund-method" className="w-full">
                          <SelectValue placeholder="Chọn phương thức hoàn" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="BANK_TRANSFER">Chuyển khoản</SelectItem>
                          <SelectItem value="CASH">Tiền mặt</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                    <FormField
                      id="return-refund-amount"
                      label={`Số tiền đã hoàn (còn phải hoàn ${formatVnd((BigInt(detail.refund.targetAmountVnd) - BigInt(detail.refund.amountRefundedVnd)).toString())})`}
                    >
                      <Input
                        id="return-refund-amount"
                        inputMode="numeric"
                        value={amount}
                        disabled={busy}
                        onChange={(event) => {
                          setAmount(event.target.value);
                          key.current = null;
                        }}
                      />
                    </FormField>
                    {refundMethod === 'BANK_TRANSFER' && (
                      <FormField id="return-refund-reference" label="Mã giao dịch ngân hàng">
                        <Input
                          id="return-refund-reference"
                          value={reference}
                          maxLength={120}
                          disabled={busy}
                          onChange={(event) => {
                            setReference(event.target.value);
                            key.current = null;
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
                      kind="RETURN"
                      targetId={detail.id}
                      value={refundEvidence}
                      onChange={(items) => {
                        setRefundEvidence(items);
                        key.current = null;
                      }}
                      disabled={busy}
                    />
                    <FormField id="return-refund-note" label="Ghi chú (không bắt buộc)">
                      <textarea
                        id="return-refund-note"
                        rows={3}
                        maxLength={1000}
                        value={refundNote}
                        disabled={busy}
                        onChange={(event) => {
                          setRefundNote(event.target.value);
                          key.current = null;
                        }}
                        className="w-full rounded-sm border border-line bg-surface px-3 py-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      />
                    </FormField>
                    <label className="flex min-h-11 items-start gap-3 text-sm leading-6 text-ink">
                      <input
                        type="checkbox"
                        className="mt-1 size-4 accent-forest"
                        checked={confirmed}
                        disabled={busy}
                        onChange={(event) => setConfirmed(event.target.checked)}
                      />{' '}
                      Tôi xác nhận đã thực tế hoàn tiền cho khách.
                    </label>
                    <Button
                      disabled={
                        busy ||
                        !confirmed ||
                        !refundMethod ||
                        !/^[1-9]\d*$/.test(amount) ||
                        BigInt(/^[1-9]\d*$/.test(amount) ? amount : '0') >
                          BigInt(detail.refund.targetAmountVnd) - BigInt(detail.refund.amountRefundedVnd) ||
                        (refundMethod === 'BANK_TRANSFER' && !reference.trim()) ||
                        refundEvidence.length < 1 ||
                        (detail.paymentMethod === 'VNPAY' && providerBlocked)
                      }
                      onClick={() => void act('refund-transfers')}
                    >
                      {busy ? 'Đang ghi nhận…' : 'Ghi nhận khoản hoàn'}
                    </Button>
                  </div>
                )}
            </section>
          )}
          {detail.refund && (
            <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
              <h2 className="text-lg font-semibold text-ink">Lịch sử hoàn tiền</h2>
              {detail.refund.transfers.length === 0 ? (
                <p className="text-sm text-secondary-text">Chưa ghi nhận khoản hoàn nào.</p>
              ) : (
                <ol className="grid gap-3 p-0">
                  {detail.refund.transfers.map((transfer) => (
                    <li key={transfer.id} className="list-none border-t border-line pt-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="m-0 whitespace-nowrap font-semibold tabular-nums text-ink">
                          {transfer.amountVnd && /^\d+$/.test(transfer.amountVnd)
                            ? formatVnd(transfer.amountVnd)
                            : 'Chưa có dữ liệu'}
                        </p>
                        <span className="text-secondary-text">
                          {detail.demoOnly || transfer.demoOnly
                            ? 'Khoản hoàn mô phỏng'
                            : 'Đã ghi nhận đã chuyển'}
                        </span>
                      </div>
                      <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                        <div>
                          <dt className="text-secondary-text">Ngày ghi nhận</dt>
                          <dd className="mt-1 text-ink">
                            {transfer.confirmedAt
                              ? new Date(transfer.confirmedAt).toLocaleString('vi-VN')
                              : 'Chưa có dữ liệu'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-secondary-text">Phương thức hoàn</dt>
                          <dd className="mt-1 text-ink">
                            {transfer.refundMethod === 'BANK_TRANSFER'
                              ? 'Chuyển khoản'
                              : transfer.refundMethod === 'CASH'
                                ? 'Tiền mặt'
                                : 'Chưa có dữ liệu'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-secondary-text">
                            {transfer.refundMethod === 'CASH' ? 'Mã phiếu' : 'Mã giao dịch ngân hàng'}
                          </dt>
                          <dd className="mt-1 break-all text-ink">
                            {transfer.refundMethod === 'CASH'
                              ? (transfer.cashVoucherCode ?? 'Chưa có dữ liệu')
                              : (transfer.reference ?? 'Chưa có dữ liệu')}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-secondary-text">Người thực hiện</dt>
                          <dd className="mt-1 break-all text-ink">{transfer.actorId ?? 'Chưa có dữ liệu'}</dd>
                        </div>
                        <div className="sm:col-span-2">
                          <dt className="text-secondary-text">Ghi chú</dt>
                          <dd className="mt-1 whitespace-pre-wrap break-words text-ink">
                            {transfer.note ?? 'Chưa có dữ liệu'}
                          </dd>
                        </div>
                      </dl>
                      {transfer.evidenceIds && transfer.evidenceIds.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-3">
                          {transfer.evidenceIds.map((id) => (
                            <a
                              key={id}
                              href={refundEvidenceUrl(id)}
                              target="_blank"
                              rel="noreferrer"
                              className="text-forest underline underline-offset-4"
                            >
                              Xem chứng từ
                            </a>
                          ))}
                        </div>
                      )}
                      {transfer.successEvidence && (
                        <p className="mt-2 break-words text-secondary-text">
                          Thông tin lịch sử: {transfer.successEvidence}
                        </p>
                      )}
                      {(detail.demoOnly || transfer.demoOnly) && (
                        <p className="mt-2 text-xs text-secondary-text">
                          Không có khoản tiền thật được chuyển.
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
          <section className="grid gap-3 border border-line bg-surface p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-ink">Lịch sử xử lý</h2>
            {detail.history.length === 0 ? (
              <p className="text-sm text-secondary-text">Chưa có dữ liệu lịch sử.</p>
            ) : (
              <ol className="grid gap-3 p-0">
                {detail.history.map((entry, index) => (
                  <li
                    key={`${entry.status}-${entry.at}-${index}`}
                    className="list-none border-t border-line pt-3 text-sm"
                  >
                    <p className="font-medium text-ink">{statusText[entry.status] ?? 'Chưa có dữ liệu'}</p>
                    <p className="text-secondary-text">
                      {new Date(entry.at).toLocaleString('vi-VN')} · Người thực hiện{' '}
                      {entry.actorId || 'Chưa có dữ liệu'}
                    </p>
                    {entry.reason && entry.reason !== 'REFUND_CONFIRMED' && (
                      <p className="text-secondary-text">Lý do: {entry.reason}</p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
          {detail.refund && detail.paymentMethod === 'VNPAY' && !detail.demoOnly && (
            <RefundAttemptPanel
              key={detail.refund.id}
              kind="RETURN"
              targetId={detail.refund.id}
              onBlocked={setProviderBlocked}
            />
          )}
        </>
      )}
    </div>
  );
}
