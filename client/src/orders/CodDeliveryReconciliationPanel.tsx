import { useEffect, useRef, useState } from 'react';
import {
  AuthApiError,
  confirmCodDeliveryLoss,
  getCodDeliveryReconciliation,
  recordCodFoundDeliveryReturn,
  type CodDeliveryReconciliationDto,
  type InTransitLineDto,
  type AdminOrderDetailSnapshot,
} from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { formatVnd } from '../payments/admin-financial-utils';

type OrderRef = Pick<AdminOrderDetailSnapshot, 'id' | 'version' | 'status' | 'orderCode'>;
type Loss = InTransitLineDto['losses'][number];

export default function CodDeliveryReconciliationPanel({
  order,
  onOrderChanged,
  onDirtyChange,
}: {
  order: OrderRef;
  onOrderChanged: () => Promise<void>;
  onDirtyChange?: (key: string, dirty: boolean) => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<CodDeliveryReconciliationDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<InTransitLineDto | null>(null);
  const [found, setFound] = useState<{ item: InTransitLineDto; loss: Loss } | null>(null);
  const [quantity, setQuantity] = useState('');
  const [sellable, setSellable] = useState('');
  const [conditionNote, setConditionNote] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const lossKey = 'cod-loss';
  const foundKey = 'cod-found';
  const lossDirty = selected !== null && (quantity !== '' || reason !== '' || evidence !== '');
  const foundDirty = found !== null && (quantity !== '' || sellable !== '' || conditionNote !== '');
  useEffect(() => {
    onDirtyChange?.(lossKey, lossDirty);
    return () => onDirtyChange?.(lossKey, false);
  }, [lossDirty, lossKey, onDirtyChange]);
  useEffect(() => {
    onDirtyChange?.(foundKey, foundDirty);
    return () => onDirtyChange?.(foundKey, false);
  }, [foundDirty, foundKey, onDirtyChange]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    void getCodDeliveryReconciliation(order.id)
      .then((result) => {
        if (current) {
          setData(result);
          setLoadError('');
        }
      })
      .catch((caught: unknown) => {
        if (!current) return;
        // The guarded API is intentionally unavailable outside staged _test,
        // and for orders that are not in the COD delivery-failure state.
        if (caught instanceof AuthApiError && [403, 404, 409, 503].includes(caught.status)) {
          setData(null);
        } else {
          setLoadError(caught instanceof Error ? caught.message : 'Chưa tải được đối chiếu COD.');
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [order.id, order.version]);

  if (!data || data.items.length === 0) return null;

  const quantityValid =
    selected && /^[1-9]\d*$/.test(quantity) && BigInt(quantity) <= BigInt(selected.unresolvedQty);
  const foundQuantityValid =
    found &&
    /^[1-9]\d*$/.test(quantity) &&
    BigInt(quantity) <= BigInt(found.loss.remainingQty) &&
    /^(0|[1-9]\d*)$/.test(sellable) &&
    BigInt(sellable) <= BigInt(quantity);

  async function submitLoss() {
    if (!selected || !quantityValid || !reason.trim() || !evidence.trim() || saving) return;
    key.current ??= `cod-delivery-loss-${crypto.randomUUID()}`;
    setSaving(true);
    setError('');
    try {
      await confirmCodDeliveryLoss(order.id, {
        expectedOrderVersion: order.version,
        idempotencyKey: key.current,
        lines: [{ orderItemId: selected.orderItemId, quantity, reason, evidenceReference: evidence }],
      });
      key.current = null;
      setSelected(null);
      setQuantity('');
      setReason('');
      setEvidence('');
      toast.success({ title: 'Đã ghi nhận', message: 'Đã ghi nhận thất lạc COD.' });
      setNotice('Đã ghi nhận thất lạc COD. Tồn kho, trạng thái đơn và khoản thu hiện tại không đổi.');
      await onOrderChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Chưa ghi nhận được thất lạc COD.');
    } finally {
      setSaving(false);
    }
  }

  async function submitFound() {
    if (!found || !foundQuantityValid || !conditionNote.trim() || saving) return;
    key.current ??= `cod-delivery-found-${crypto.randomUUID()}`;
    setSaving(true);
    setError('');
    try {
      await recordCodFoundDeliveryReturn(order.id, {
        expectedVersion: order.version,
        idempotencyKey: key.current,
        lines: [
          {
            orderItemId: found.item.orderItemId,
            receivedQty: quantity,
            sellableQty: sellable,
            conditionNote: conditionNote.trim(),
            foundLossEventId: found.loss.id,
          },
        ],
      });
      key.current = null;
      setFound(null);
      setQuantity('');
      setSellable('');
      setConditionNote('');
      toast.success({ title: 'Đã ghi nhận', message: 'Đã nhận hàng COD tìm lại.' });
      setNotice(
        'Đã nhận hàng tìm lại và ghi bù thất lạc trong cùng giao dịch. Trạng thái đơn và thanh toán hiện tại không đổi.',
      );
      await onOrderChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Chưa ghi nhận được hàng tìm lại COD.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="border border-line bg-surface p-4 sm:p-6"
      aria-labelledby="cod-reconciliation-heading"
    >
      <h2
        id="cod-reconciliation-heading"
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold text-ink"
      >
        Đối chiếu hàng COD đã xuất
      </h2>
      <p className="mt-2 text-sm text-secondary-text">
        Chỉ xác nhận thất lạc khi có biên bản. Hàng tìm lại được ghi nhận cùng nghĩa vụ bù, không tự đổi trạng
        thái đơn hay khoản thu.
      </p>
      {loading && <LoadingStatus>Đang tải đối chiếu COD…</LoadingStatus>}
      {loadError && <FormMessage title="Chưa tải được đối chiếu" message={loadError} className="mt-3" />}
      {error && <FormMessage title="Chưa ghi nhận được" message={error} className="mt-3" />}
      {notice && (
        <FormMessage variant="info" title="Đã cập nhật đối chiếu COD" message={notice} className="mt-3" />
      )}
      <ul className="mt-4 grid gap-4">
        {data.items.map((item) => (
          <li
            key={item.orderItemId}
            className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
          >
            <div className="min-w-0">
              <p className="break-all font-medium text-ink">{item.sku}</p>
              <p className="mt-1 text-sm text-secondary-text">
                Xuất {item.issuedQty} · Đã nhận {item.returnedQty} · Đã khai mất {item.lostQty} · Chưa đối
                chiếu {item.unresolvedQty}
              </p>
              <p className="mt-1 text-sm text-secondary-text">
                Giá trị chưa đối chiếu:{' '}
                {item.unresolvedCostVnd === null
                  ? 'Chưa đủ dữ liệu giá vốn'
                  : formatVnd(item.unresolvedCostVnd)}
              </p>
              {item.losses.length > 0 && (
                <ul className="mt-3 grid gap-2 border-l border-line pl-3 text-sm">
                  {item.losses.map((loss) => (
                    <li key={loss.id} className="break-words text-secondary-text">
                      Biên bản {loss.evidenceReference} · Khai mất {loss.quantity}, chưa bù{' '}
                      {loss.remainingQty} · {loss.reason} · Giá trị{' '}
                      {loss.amountVnd === null ? 'chưa đủ dữ liệu' : formatVnd(loss.amountVnd)}
                      {loss.remainingQty !== '0' && (
                        <Button
                          type="button"
                          variant="outline"
                          className="mt-2"
                          onClick={(event) => {
                            trigger.current = event.currentTarget;
                            setFound({ item, loss });
                            setError('');
                            setQuantity('');
                            setSellable('');
                            setConditionNote('');
                            key.current = null;
                          }}
                        >
                          Nhận hàng tìm lại COD
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {item.unresolvedQty !== '0' && (
              <Button
                type="button"
                variant="outline"
                onClick={(event) => {
                  trigger.current = event.currentTarget;
                  setSelected(item);
                  setError('');
                  setQuantity('');
                  setReason('');
                  setEvidence('');
                  key.current = null;
                }}
              >
                Xác nhận thất lạc COD
              </Button>
            )}
          </li>
        ))}
      </ul>
      {data.foundBatches.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="text-sm font-semibold text-ink">Hàng đã nhận/tìm lại</h3>
          <ul className="mt-3 grid gap-3 text-sm">
            {data.foundBatches.flatMap((batch) =>
              batch.lines
                .filter((line) => !!line.foundLossEventId)
                .map((line) => (
                  <li
                    key={`${batch.id}-${line.orderItemId}`}
                    className="break-words border-l border-line pl-3 text-secondary-text"
                  >
                    {line.sku} · Thực nhận {line.receivedQty} · Bán lại {line.sellableQty} ·{' '}
                    {line.conditionNote || 'Không có ghi chú'} · Phiếu nhận{' '}
                    {batch.receiptId ?? 'không lập phiếu nhập'}
                  </li>
                )),
            )}
          </ul>
        </div>
      )}
      <ConfirmActionDialog
        open={selected !== null}
        title="Xác nhận hàng chưa nhận được?"
        description="Ghi số lượng thất lạc và căn cứ đối chiếu. Hệ thống chỉ ghi nhận; không trừ tồn, không đổi trạng thái đơn hay khoản thu."
        subject={
          <div className="grid gap-3">
            <p className="text-sm text-ink">
              {selected?.sku} · còn chưa đối chiếu {selected?.unresolvedQty}
            </p>
            <label htmlFor="cod-loss-quantity" className="grid gap-1 text-sm text-ink">
              Số lượng thất lạc
              <Input
                id="cod-loss-quantity"
                inputMode="numeric"
                value={quantity}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  key.current = null;
                }}
              />
            </label>
            <label htmlFor="cod-loss-reason" className="grid gap-1 text-sm text-ink">
              Lý do
              <Input
                id="cod-loss-reason"
                maxLength={1000}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  key.current = null;
                }}
              />
            </label>
            <label htmlFor="cod-loss-evidence" className="grid gap-1 text-sm text-ink">
              Tham chiếu biên bản
              <Input
                id="cod-loss-evidence"
                maxLength={1000}
                value={evidence}
                onChange={(event) => {
                  setEvidence(event.target.value);
                  key.current = null;
                }}
              />
            </label>
          </div>
        }
        impact="Không giảm tồn lần nữa; không đánh dấu đã hoàn tiền hay đã giao."
        confirmLabel="Ghi nhận thất lạc COD"
        pending={saving}
        triggerRef={trigger}
        fallbackFocusRef={heading}
        error={
          selected && (!quantityValid || !reason.trim() || !evidence.trim()) ? (
            <p role="status" className="text-sm text-error">
              Nhập lượng hợp lệ, lý do và biên bản.
            </p>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open && !saving) setSelected(null);
        }}
        onConfirm={() => void submitLoss()}
      />
      <ConfirmActionDialog
        open={found !== null}
        title="Nhận hàng COD đã tìm lại?"
        description="Chọn đúng biên bản, ghi số đã nhận và số có thể bán lại. Hệ thống ghi bù thất lạc trong cùng giao dịch, không tự đổi thanh toán hay trạng thái đơn."
        subject={
          <div className="grid gap-3">
            <p className="text-sm text-ink">
              {found?.item.sku} · biên bản {found?.loss.evidenceReference} · chưa bù{' '}
              {found?.loss.remainingQty}
            </p>
            <label htmlFor="cod-found-quantity" className="grid gap-1 text-sm text-ink">
              Số lượng thực nhận
              <Input
                id="cod-found-quantity"
                inputMode="numeric"
                value={quantity}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  key.current = null;
                }}
              />
            </label>
            <label htmlFor="cod-found-sellable" className="grid gap-1 text-sm text-ink">
              Số lượng bán lại được
              <Input
                id="cod-found-sellable"
                inputMode="numeric"
                value={sellable}
                onChange={(event) => {
                  setSellable(event.target.value);
                  key.current = null;
                }}
              />
            </label>
            <label htmlFor="cod-found-condition" className="grid gap-1 text-sm text-ink">
              Tình trạng và căn cứ kiểm tra
              <Input
                id="cod-found-condition"
                maxLength={2000}
                value={conditionNote}
                onChange={(event) => {
                  setConditionNote(event.target.value);
                  key.current = null;
                }}
              />
            </label>
          </div>
        }
        impact="Hàng đã về kho không được đánh dấu là đã giao cho khách; xử lý đơn và khoản hoàn là nghiệp vụ riêng."
        confirmLabel="Ghi nhận hàng tìm lại COD"
        pending={saving}
        triggerRef={trigger}
        fallbackFocusRef={heading}
        error={
          found && (!foundQuantityValid || !conditionNote.trim()) ? (
            <p role="status" className="text-sm text-error">
              Nhập lượng hợp lệ và tình trạng hàng đã nhận.
            </p>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open && !saving) setFound(null);
        }}
        onConfirm={() => void submitFound()}
      />
    </section>
  );
}
