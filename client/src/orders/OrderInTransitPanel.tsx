import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  confirmOrderDeliveryLoss, getOrderInTransit, type InTransitLineDto, type OrderSnapshot,
} from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { formatVnd } from '../payments/admin-financial-utils';

type OrderRef = Pick<OrderSnapshot, 'id' | 'version' | 'status' | 'orderCode' | 'deadlinePolicyVersion' | 'paymentSummary'>;

export default function OrderInTransitPanel({ order, onOrderChanged }: {
  order: OrderRef; onOrderChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [items, setItems] = useState<InTransitLineDto[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<InTransitLineDto | null>(null);
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let current = true;
    void getOrderInTransit(order.id).then((result) => {
      if (current) { setItems(result.items); setLoadError(''); }
    }).catch((caught: unknown) => {
      if (!current) return;
      // The runtime gate is closed outside guarded _test. Do not advertise
      // controls whose backend cannot accept the request.
      if (typeof caught === 'object' && caught !== null && 'status' in caught && caught.status === 503) {
        setItems(null);
      } else {
        setLoadError(caught instanceof Error ? caught.message : 'Chưa tải được hàng đang giao.');
      }
    });
    return () => { current = false; };
  }, [order.id, order.version]);
  if (!items || items.length === 0) return null;
  const canConfirm = order.status === 'CANCELLED' && order.deadlinePolicyVersion === 'COD_V1'
    || order.status === 'SHIPPING' && order.deadlinePolicyVersion !== 'COD_V1';
  const quantityValid = selected && /^[1-9]\d*$/.test(quantity) &&
    BigInt(quantity) <= BigInt(selected.unresolvedQty);
  async function submit() {
    if (!selected || !quantityValid || !reason.trim() || !evidence.trim() || saving) return;
    key.current ??= `delivery-loss-${crypto.randomUUID()}`;
    setSaving(true); setError('');
    try {
      await confirmOrderDeliveryLoss(order.id, {
        expectedOrderVersion: order.version, idempotencyKey: key.current,
        lines: [{ orderItemId: selected.orderItemId, quantity, reason, evidenceReference: evidence }],
      });
      key.current = null; setSelected(null); setQuantity(''); setReason(''); setEvidence('');
      toast.success({ title: 'Đã ghi nhận', message: 'Đã xác nhận hàng chưa nhận được.' });
      setNotice('Đã ghi nhận thất lạc hàng đang đối chiếu. Tồn kho và thanh toán hiện tại không đổi.');
      await onOrderChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Chưa ghi nhận được thất lạc. Tải lại đơn và đối chiếu.');
    } finally { setSaving(false); }
  }
  return <section className="border border-line bg-surface p-4 sm:p-6" aria-labelledby="order-in-transit-heading">
    <h2 id="order-in-transit-heading" ref={heading} tabIndex={-1} className="text-lg font-semibold text-ink">Hàng đã xuất đang đối chiếu</h2>
    <p className="mt-2 text-sm text-secondary-text">Chỉ xác nhận thất lạc khi có biên bản. Xác nhận không thay đổi tồn kho, đơn hay khoản thanh toán.</p>
    {loadError && <FormMessage title="Chưa tải được đối chiếu" message={loadError} className="mt-3" />}
    {error && <FormMessage title="Chưa xác nhận được" message={error} className="mt-3" />}
    {notice && <FormMessage variant="info" title="Đã cập nhật đối chiếu" message={notice} className="mt-3" />}
    <ul className="mt-4 divide-y divide-line border-t border-line">
      {items.map((item) => <li key={item.orderItemId} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <p className="break-all font-medium text-ink">{item.sku}</p>
          <p className="mt-1 text-sm text-secondary-text">Xuất {item.issuedQty} · Đã nhận {item.returnedQty} · Còn thất lạc {item.lostQty} · Chưa đối chiếu {item.unresolvedQty}</p>
          <p className="mt-1 text-sm text-secondary-text">Giá trị chưa đối chiếu: {item.unresolvedCostVnd === null ? 'Chưa đủ dữ liệu giá vốn' : formatVnd(item.unresolvedCostVnd)}</p>
          {item.losses.length > 0 && <ul className="mt-3 space-y-2 border-l border-line pl-3 text-sm">
            {item.losses.map((loss) => <li key={loss.id} className="break-words text-secondary-text">
              Biên bản: {loss.evidenceReference} · Đã khai mất {loss.quantity}, còn {loss.remainingQty} · {loss.reason}
            </li>)}
          </ul>}
        </div>
        {canConfirm && item.unresolvedQty !== '0' && <Button type="button" variant="outline"
          onClick={(event) => { trigger.current = event.currentTarget; setSelected(item); setError(''); setQuantity(''); setReason(''); setEvidence(''); key.current = null; }}>
          Xác nhận thất lạc
        </Button>}
      </li>)}
    </ul>
    {order.status === 'CANCELLED' && <Link to="#failed-return-heading" className="inline-flex min-h-11 items-center text-sm text-forest underline underline-offset-4">Đến phần ghi nhận hàng quay về</Link>}
    <ConfirmActionDialog open={selected !== null} title="Xác nhận hàng chưa nhận được?"
      description="Ghi số lượng thất lạc và căn cứ đối chiếu. Nếu hàng được tìm lại, cần ghi bù và nhận hàng trong cùng lần xử lý."
      subject={<div className="grid gap-3">
        <p className="text-sm text-ink">{selected?.sku} · còn chưa đối chiếu {selected?.unresolvedQty}</p>
        <label htmlFor="loss-quantity" className="text-sm text-ink">Số lượng thất lạc
          <Input id="loss-quantity" inputMode="numeric" value={quantity} onChange={(event) => { setQuantity(event.target.value); key.current = null; }} />
        </label>
        <label htmlFor="loss-reason" className="text-sm text-ink">Lý do
          <Input id="loss-reason" maxLength={1000} value={reason} onChange={(event) => { setReason(event.target.value); key.current = null; }} />
        </label>
        <label htmlFor="loss-evidence" className="text-sm text-ink">Tham chiếu biên bản
          <Input id="loss-evidence" maxLength={1000} value={evidence} onChange={(event) => { setEvidence(event.target.value); key.current = null; }} />
        </label>
      </div>}
      impact="Không giảm tồn lần nữa; không đánh dấu đã hoàn tiền hay đã giao."
      confirmLabel="Ghi nhận thất lạc" pending={saving} triggerRef={trigger} fallbackFocusRef={heading}
      error={selected && (!quantityValid || !reason.trim() || !evidence.trim()) ? <p role="status" className="text-sm text-error">Nhập lượng hợp lệ, lý do và biên bản.</p> : undefined}
      onOpenChange={(open) => { if (!open && !saving) setSelected(null); }}
      onConfirm={() => void submit()} />
  </section>;
}
