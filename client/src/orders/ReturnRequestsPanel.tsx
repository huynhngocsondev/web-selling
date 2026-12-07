import { useCallback, useEffect, useRef, useState } from 'react';
import { createCustomerReturn, getCustomerReturns, refundEvidenceUrl, uploadReturnEvidence, type CustomerReturnRequestDto, type OrderSnapshot } from '../api';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { returnReasonLabels as reasons } from './return-labels';
import { validateReturnSubmission } from './return-request-validation';

const states: Record<string, string> = { SUBMITTED: 'Đã gửi', REVIEWING: 'Đang xem xét', WAITING_RETURN: 'Chờ trả hàng', INSPECTING: 'Đang kiểm tra hàng', REFUND_PENDING: 'Đang hoàn tiền', COMPLETED: 'Đã xử lý', REJECTED: 'Đã từ chối' };
const money = (value: string) => `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
type Draft = { selected: boolean; quantity: string; reason: string; description: string; explanation: string; visibleDefect: boolean; evidenceIds: string[] };
const fresh = (): Draft => ({ selected: false, quantity: '1', reason: 'DEFECTIVE_PRODUCT', description: '', explanation: '', visibleDefect: false, evidenceIds: [] });

export default function ReturnRequestsPanel({ order, onOrderChanged, onDirtyChange }: { order: OrderSnapshot; onOrderChanged: () => Promise<void>; onDirtyChange?: (key: string, dirty: boolean) => void }) {
  const toast = useToast();
  const [requests, setRequests] = useState<CustomerReturnRequestDto[]>([]); const [error, setError] = useState('');
  const [eligibility, setEligibility] = useState<Awaited<ReturnType<typeof getCustomerReturns>>['eligibility'] | null>(null);
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}); const key = useRef<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try { const result = await getCustomerReturns(order.id); setRequests(result.requests); setEligibility(result.eligibility); }
    catch (e) { setRequests([]); setEligibility(null); setError(e instanceof Error ? e.message : 'Chưa tải được yêu cầu.'); }
    finally { setLoading(false); }
  }, [order.id]);
  useEffect(() => { void load(); }, [load]);
  function change(id: string, update: Partial<Draft>) { setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? fresh()), ...update } })); key.current = null; setError(''); }
  const active = requests.some((item) => !['COMPLETED', 'REJECTED'].includes(item.status));
  const waitingForCancellation = requests.some((item) => item.type === 'CANCEL_PAID_BEFORE_SHIPPING' && ['SUBMITTED', 'REVIEWING'].includes(item.status));
  const eligible = eligibility?.eligible === true;
  const quantityExhausted = eligibility?.reason === 'QUANTITY_EXHAUSTED';
  const noAvailableQty = eligibility !== null && eligibility.lines.every((line) => !/^[1-9]\d*$/.test(line.availableQty ?? ''));
  const canRequestPaidCancellation = ['CONFIRMED', 'PROCESSING'].includes(order.status) && order.paymentSummary?.method === 'VNPAY' && order.paymentSummary?.status === 'PAID';
  const dirty = Boolean(cancelReason.trim()) || Object.values(drafts).some((draft) => draft.selected || draft.quantity !== '1' || draft.reason !== 'DEFECTIVE_PRODUCT' || Boolean(draft.description || draft.explanation || draft.visibleDefect || draft.evidenceIds.length));
  useEffect(() => {
    onDirtyChange?.('return-request', dirty);
    return () => onDirtyChange?.('return-request', false);
  }, [dirty, onDirtyChange]);
  async function sendCancellation() {
    if (!cancelReason.trim() || busy) return; setError(''); setBusy(true); key.current ??= `paid-cancel-${crypto.randomUUID()}`;
    try { await createCustomerReturn(order.id, { type: 'CANCEL_PAID_BEFORE_SHIPPING', expectedOrderVersion: order.version, idempotencyKey: key.current, reason: cancelReason });
      key.current = null; setCancelReason(''); toast.success({ title: 'Đã gửi yêu cầu hủy', message: 'Đơn được tạm dừng bàn giao trong lúc cửa hàng xem xét.' }); onDirtyChange?.('return-request', false); await onOrderChanged(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Chưa gửi được yêu cầu.'); } finally { setBusy(false); }
  }
  async function send() {
    const selected = order.items.filter((item) => drafts[item.id]?.selected);
    if (!selected.length || busy) return;
    const validationMessage = validateReturnSubmission(selected.map((item) => drafts[item.id]!));
    if (validationMessage) { setError(validationMessage); return; }
    setError(''); setBusy(true); key.current ??= `return-${crypto.randomUUID()}`;
    try {
      await createCustomerReturn(order.id, { type: 'RETURN_DELIVERED', expectedOrderVersion: order.version, idempotencyKey: key.current,
        lines: selected.map((item) => { const line = drafts[item.id]!; return { orderItemId: item.id, requestedQty: line.quantity, reason: line.reason, description: line.description,
          explanation: line.explanation, visibleDefect: line.visibleDefect, evidenceIds: line.evidenceIds }; }) });
      setDrafts({}); key.current = null; toast.success({ title: 'Đã gửi yêu cầu', message: 'Đã gửi yêu cầu trả hàng.' }); onDirtyChange?.('return-request', false); await onOrderChanged(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Chưa gửi được yêu cầu.'); } finally { setBusy(false); }
  }
  async function upload(id: string, files: FileList | null) {
    if (!files?.length || busy) return;
    const current = drafts[id] ?? fresh();
    if (files.length + current.evidenceIds.length > 5) { setError('Mỗi sản phẩm được tối đa 5 ảnh.'); return; }
    setError(''); setBusy(true);
    try { for (const file of Array.from(files)) { const saved = await uploadReturnEvidence(file); setDrafts((items) => ({ ...items, [id]: { ...(items[id] ?? fresh()), evidenceIds: [...(items[id]?.evidenceIds ?? []), saved.id] } })); } key.current = null; }
    catch (e) { setError(e instanceof Error ? e.message : 'Chưa tải được ảnh.'); } finally { setBusy(false); }
  }
  return <section className="border border-line bg-surface p-5 sm:p-6" aria-labelledby="return-heading">
    <h2 id="return-heading" className="text-lg font-semibold text-ink">Trả hàng và hoàn tiền</h2>
    <p className="mt-2 text-sm text-secondary-text">Giữ sản phẩm, phụ kiện và bao bì nếu còn. Bạn có thể yêu cầu trả trong 168 giờ từ khi giao.</p>
    {loading && <p role="status">Đang tải yêu cầu…</p>}{error && <FormMessage className="mt-3" title="Chưa hoàn tất yêu cầu" message={error} />}
    {waitingForCancellation && <FormMessage className="mt-3" variant="info" title="Đang chờ duyệt hủy đơn" message="Đơn tạm dừng bàn giao trong lúc cửa hàng xem xét. Bạn có thể theo dõi quyết định và khoản hoàn tại đây." />}
    {requests.map((item) => <div key={item.id} className="mt-4 border-t border-line pt-4 text-sm"><p className="font-semibold text-ink">{item.type === 'CANCEL_PAID_BEFORE_SHIPPING' ? 'Yêu cầu hủy và hoàn tiền: ' : 'Yêu cầu trả hàng: '}{states[item.status] ?? item.status}</p>
      {item.reason && <p className="mt-1 text-secondary-text">Lý do: {item.reason}</p>}
      {item.history.filter((entry) => entry.reason && entry.reason !== 'REFUND_CONFIRMED').map((entry, index) => <p key={`${entry.at}-${index}`} className="mt-1 text-secondary-text">Phản hồi: {entry.reason}</p>)}
      {item.lines.map((line) => <p key={line.orderItemId} className="mt-1 text-secondary-text">{line.sku} · {reasons[line.reason] ?? 'Lý do khác'}: yêu cầu {line.requestedQty}, duyệt {line.approvedQty}, nhận {line.receivedQty}, chấp nhận {line.acceptedQty}{line.decisionReason && ` — ${line.decisionReason}`}{line.inspectionReason && ` — ${line.inspectionReason}`}</p>)}
       {item.refund && <>
          <p className="mt-2">Cần hoàn {money(item.refund.targetAmountVnd)} · Đã hoàn {money(item.refund.amountRefundedVnd)}</p>
          <p className="text-sm text-secondary-text">{item.refund.status === 'REFUNDED' ? 'Đã hoàn đủ khoản này.' : `Đang chờ hoàn ${money((BigInt(item.refund.targetAmountVnd) - BigInt(item.refund.amountRefundedVnd)).toString())}.`}</p>
         {item.refund.transfers.map((transfer) => <div key={transfer.id} className="mt-2 border-t border-line pt-2 text-sm">
           <p className="text-ink">{transfer.amountVnd ? money(transfer.amountVnd) : 'Chưa có số tiền'} · {transfer.refundMethod === 'BANK_TRANSFER' ? 'Chuyển khoản' : transfer.refundMethod === 'CASH' ? 'Tiền mặt' : 'Phương thức chưa có dữ liệu'}</p>
           {transfer.refundMethod === 'BANK_TRANSFER' && transfer.reference && <p className="text-secondary-text">Mã giao dịch: {transfer.reference}</p>}
           {transfer.refundMethod === 'CASH' && transfer.cashVoucherCode && <p className="text-secondary-text">Mã phiếu: {transfer.cashVoucherCode}</p>}
           {transfer.note && <p className="whitespace-pre-wrap text-secondary-text">Ghi chú: {transfer.note}</p>}
           {transfer.evidenceIds && transfer.evidenceIds.length > 0 && <div className="mt-1 flex flex-wrap gap-3">{transfer.evidenceIds.map((evidenceId) => <a key={evidenceId} href={refundEvidenceUrl(evidenceId)} target="_blank" rel="noreferrer" className="text-forest underline underline-offset-4">Xem chứng từ hoàn tiền</a>)}</div>}
         </div>)}
       </>}</div>)}
     {eligibility?.reason === 'DELIVERY_TIME_MISSING' && <p className="mt-4 text-sm text-secondary-text">Chưa có thời điểm giao được ghi nhận. Vui lòng liên hệ hỗ trợ.</p>}
    {order.status === 'SHIPPING' && <p className="mt-4 text-sm text-secondary-text">Đơn đang giao. Vui lòng liên hệ hỗ trợ nếu cần trợ giúp.</p>}
     {eligibility?.reason === 'OUTSIDE_WINDOW' && <p className="mt-4 text-sm text-secondary-text">Đã hết thời hạn 168 giờ. Vui lòng liên hệ hỗ trợ hoặc bảo hành.</p>}
     {eligibility?.reason === 'QUANTITY_EXHAUSTED' && <p className="mt-4 text-sm text-secondary-text">Các sản phẩm trong đơn đã được xử lý hết theo yêu cầu trả trước đó.</p>}
      {eligibility?.reason === 'ACTIVE_REQUEST' && !waitingForCancellation && <p className="mt-4 text-sm text-secondary-text">Đơn đang có yêu cầu trả hàng chưa hoàn tất.</p>}
     {eligibility?.reason === 'PAYMENT_NOT_PAID' && <p className="mt-4 text-sm text-secondary-text">Yêu cầu trả hàng chỉ khả dụng sau khi đơn được giao và thanh toán xác nhận.</p>}
     {eligibility?.reason === 'ORDER_NOT_COMPLETED' && order.status !== 'SHIPPING' && <p className="mt-4 text-sm text-secondary-text">Yêu cầu trả hàng chỉ khả dụng sau khi giao thành công.</p>}
    {canRequestPaidCancellation && !active && <div className="mt-4 grid gap-3 border-t border-line pt-4"><h3 className="font-semibold text-ink">Yêu cầu hủy và hoàn tiền</h3><p className="text-sm text-secondary-text">Yêu cầu sẽ được xem xét trước khi đơn được hủy. Tiền chưa được hoàn ngay.</p><label htmlFor="paid-cancel-reason">Lý do hủy</label><textarea id="paid-cancel-reason" className="min-h-20 border border-line bg-surface p-2" value={cancelReason} onChange={(e) => { setCancelReason(e.target.value); key.current = null; }} /><Button type="button" disabled={busy || !cancelReason.trim()} onClick={() => void sendCancellation()}>Gửi yêu cầu hủy và hoàn tiền</Button></div>}
    {eligible && !active && !quantityExhausted && !noAvailableQty && <form className="mt-4 grid gap-4 border-t border-line pt-4" onSubmit={(event) => { event.preventDefault(); void send(); }} onInvalid={(event) => {
       if (event.target instanceof HTMLTextAreaElement) {

         setError(event.target.id.startsWith('return-description-') ? 'Hãy mô tả vấn đề của từng sản phẩm được chọn.' : 'Hãy giải thích vấn đề nếu chưa tải ảnh minh chứng.');
       }
     }}><h3 className="font-semibold text-ink">Tạo yêu cầu trả hàng</h3>
        {order.items.filter((item) => BigInt(eligibility.lines.find((line) => line.orderItemId === item.id)?.availableQty ?? '0') > 0n).map((item) => { const draft = drafts[item.id] ?? fresh(); const remaining = eligibility.lines.find((line) => line.orderItemId === item.id)?.availableQty ?? '0'; return <fieldset key={item.id} className="grid gap-2 border-b border-line pb-4"><legend className="font-medium"><label><input type="checkbox" checked={draft.selected} onChange={(e) => change(item.id, { selected: e.target.checked })} /> {item.productName} ({item.sku})</label></legend>
          {draft.selected && <><p className="text-sm text-secondary-text">Còn đủ điều kiện trả: {remaining}</p><label htmlFor={`return-qty-${item.id}`}>Số lượng muốn trả</label><Input id={`return-qty-${item.id}`} inputMode="numeric" max={remaining} value={draft.quantity} onChange={(e) => change(item.id, { quantity: e.target.value })} />
           <label htmlFor={`return-reason-${item.id}`}>Lý do</label><select id={`return-reason-${item.id}`} className="min-h-11 border border-line bg-surface px-3" value={draft.reason} onChange={(e) => change(item.id, { reason: e.target.value })}>{Object.entries(reasons).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select>
           <label htmlFor={`return-description-${item.id}`}>Mô tả vấn đề <span className="text-secondary-text">(bắt buộc)</span></label><textarea id={`return-description-${item.id}`} required className="min-h-20 border border-line bg-surface p-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" value={draft.description} onChange={(e) => change(item.id, { description: e.target.value })} />
           <label><input type="checkbox" checked={draft.visibleDefect} onChange={(e) => change(item.id, { visibleDefect: e.target.checked })} /> Vấn đề có thể nhìn thấy trong ảnh</label>
           <label htmlFor={`return-photo-${item.id}`}>Ảnh minh chứng (tối đa 5 ảnh, 5 MiB mỗi ảnh)</label><input id={`return-photo-${item.id}`} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(e) => { void upload(item.id, e.target.files); e.target.value = ''; }} /><p className="text-sm text-secondary-text">Đã tải {draft.evidenceIds.length} ảnh.</p>
           <label htmlFor={`return-explanation-${item.id}`}>Giải thích {!draft.evidenceIds.length ? <span className="text-secondary-text">(bắt buộc khi chưa tải ảnh)</span> : <span className="text-secondary-text">(nếu vấn đề chưa thể hiện rõ trong ảnh)</span>}</label><textarea id={`return-explanation-${item.id}`} required={!draft.evidenceIds.length} aria-describedby={`return-explanation-help-${item.id}`} className="min-h-20 border border-line bg-surface p-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" value={draft.explanation} onChange={(e) => change(item.id, { explanation: e.target.value })} />
           {!draft.evidenceIds.length && <p id={`return-explanation-help-${item.id}`} className="text-sm text-secondary-text">Nếu chưa tải ảnh, hãy mô tả rõ vấn đề để gửi yêu cầu.</p>}
         </>}</fieldset>; })}
       <Button type="submit" disabled={busy || !order.items.some((item) => drafts[item.id]?.selected)}>{busy ? 'Đang xử lý…' : 'Gửi yêu cầu trả hàng'}</Button></form>}
  </section>;
}
