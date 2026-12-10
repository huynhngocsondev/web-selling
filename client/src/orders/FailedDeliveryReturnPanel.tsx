import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  getFailedDeliveryReturns,
  getOrderInTransit,
  recordFailedDeliveryReturn,
  type FailedDeliveryReturnBatchDto,
  type InTransitLineDto,
  type OrderSnapshot,
} from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { formatDateTime } from '../lib/format';
import i18n from '../i18n';

type Draft = { receivedQty: string; sellableQty: string; conditionNote: string; foundLossEventId: string };
const empty = (): Draft => ({ receivedQty: '0', sellableQty: '0', conditionNote: '', foundLossEventId: '' });
export default function FailedDeliveryReturnPanel({
  order,
  onOrderChanged,
  onDirtyChange,
}: {
  order: Pick<OrderSnapshot, 'id' | 'version' | 'orderCode' | 'items'>;
  onOrderChanged: () => Promise<void>;
  onDirtyChange?: (key: string, dirty: boolean) => void;
}) {
  const { t } = useTranslation('order');
  const toast = useToast();
  const [batches, setBatches] = useState<FailedDeliveryReturnBatchDto[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [transit, setTransit] = useState<InTransitLineDto[]>([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState(false);
  const key = useRef<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dirtyKey = 'failed-return';
  const hasDraft = Object.values(drafts).some(
    (draft) =>
      draft.receivedQty !== '0' ||
      draft.sellableQty !== '0' ||
      draft.conditionNote !== '' ||
      draft.foundLossEventId !== '',
  );
  useEffect(() => {
    onDirtyChange?.(dirtyKey, hasDraft);
    return () => onDirtyChange?.(dirtyKey, false);
  }, [hasDraft, dirtyKey, onDirtyChange]);
  const load = useCallback(async () => {
    try {
      setBatches((await getFailedDeliveryReturns(order.id)).batches);
    } catch (e) {
      setError(e instanceof Error ? e.message : i18n.t('order:failedDelivery.loadFallback'));
    }
  }, [order.id]);
  useEffect(() => {
    void load();
    let current = true;
    void getOrderInTransit(order.id)
      .then((data) => {
        if (current) setTransit(data.items);
      })
      .catch(() => {
        if (current) setTransit([]);
      });
    return () => {
      current = false;
    };
  }, [load, order.id, order.version]);
  function change(id: string, values: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? empty()), ...values } }));
    key.current = null;
  }
  const invalidDraft = order.items.some((item) => {
    const d = drafts[item.id];
    if (!d) return false;
    if (!/^(0|[1-9]\d{0,18})$/.test(d.receivedQty) || !/^(0|[1-9]\d{0,18})$/.test(d.sellableQty)) return true;
    const received = BigInt(d.receivedQty);
    const sellable = BigInt(d.sellableQty);
    const previous = batches
      .flatMap((batch) => batch.lines)
      .filter((line) => line.orderItemId === item.id)
      .reduce((sum, line) => sum + BigInt(line.receivedQty), 0n);
    const line = transit.find((entry) => entry.orderItemId === item.id);
    const found = line?.losses.find((loss) => loss.id === d.foundLossEventId);
    const available = found
      ? BigInt(found.remainingQty)
      : line
        ? BigInt(line.unresolvedQty)
        : BigInt(item.quantity) - previous;
    return (
      sellable > received ||
      received > available ||
      (d.foundLossEventId && (!found || !d.conditionNote.trim())) ||
      (sellable < received && !d.conditionNote.trim())
    );
  });
  async function submit() {
    if (pending) return;
    setPending(true);
    setError('');
    key.current ??= `failed-return-${crypto.randomUUID()}`;
    try {
      const lines = order.items
        .filter((item) => /^[1-9]\d*$/.test(drafts[item.id]?.receivedQty ?? ''))
        .map((item) => {
          const draft = drafts[item.id]!;
          return {
            orderItemId: item.id,
            receivedQty: draft.receivedQty,
            sellableQty: draft.sellableQty,
            conditionNote: draft.conditionNote,
            ...(draft.foundLossEventId ? { foundLossEventId: draft.foundLossEventId } : {}),
          };
        });
      await recordFailedDeliveryReturn(order.id, {
        expectedVersion: order.version,
        idempotencyKey: key.current,
        lines,
      });
      setConfirmOpen(false);
      setDrafts({});
      key.current = null;
      toast.success({ title: t('failedDelivery.successTitle'), message: t('failedDelivery.successMessage') });
      setNotice(true);
      await onOrderChanged();
      await load();
    } catch (e) {
      setConfirmOpen(false);
      setError(e instanceof Error ? e.message : t('failedDelivery.saveFallback'));
    } finally {
      setPending(false);
    }
  }
  const unresolvedTotal = order.items.reduce((sum, item) => {
    const received = batches
      .flatMap((batch) => batch.lines)
      .filter((line) => line.orderItemId === item.id)
      .reduce((batchSum, line) => batchSum + BigInt(line.receivedQty), 0n);
    const transitLine = transit.find((line) => line.orderItemId === item.id);
    const remaining = transitLine ? BigInt(transitLine.unresolvedQty) : BigInt(item.quantity) - received;
    return sum + remaining;
  }, 0n);
  const hasFoundLossRemaining = transit.some((line) => line.losses.some((loss) => loss.remainingQty !== '0'));
  const allReceived = !hasFoundLossRemaining && unresolvedTotal === 0n;
  if (allReceived)
    return (
      <section className="border border-line bg-surface p-5 sm:p-6" aria-labelledby="failed-return-heading">
        <h2 ref={heading} tabIndex={-1} id="failed-return-heading" className="text-lg font-semibold">
          {t('failedDelivery.heading')}
        </h2>
        <p className="mt-2 text-sm text-secondary-text">{t('failedDelivery.allReceived')}</p>
        {error && <FormMessage title={t('failedDelivery.errorTitle')} message={error} className="mt-3" />}
        {notice && (
          <FormMessage
            variant="info"
            title={t('failedDelivery.noticeTitle')}
            message={t('failedDelivery.notice')}
            className="mt-3"
          />
        )}
        {batches.map((batch) => (
          <div key={batch.id} className="mt-4 border-t border-line pt-3 text-sm">
            <p>
              {t('failedDelivery.recordedBy', {
                time: formatDateTime(batch.receivedAt),
                actor: batch.actorId,
              })}
            </p>
            {batch.lines.map((line) => (
              <p key={line.orderItemId} className="mt-1 text-secondary-text">
                {t('failedDelivery.line', {
                  sku: line.sku,
                  received: line.receivedQty,
                  sellable: line.sellableQty,
                })}
                {line.conditionNote && ` — ${line.conditionNote}`}
              </p>
            ))}
            {batch.receiptId && (
              <Link
                className="text-forest underline underline-offset-4"
                to={`/admin/inventory/receipts/${batch.receiptId}`}
              >
                {t('failedDelivery.viewReceipt')}
              </Link>
            )}
          </div>
        ))}
      </section>
    );
  return (
    <section className="border border-line bg-surface p-5 sm:p-6" aria-labelledby="failed-return-heading">
      <h2 ref={heading} tabIndex={-1} id="failed-return-heading" className="text-lg font-semibold">
        {t('failedDelivery.heading')}
      </h2>
      <p className="mt-2 text-sm text-secondary-text">{t('failedDelivery.description')}</p>
      {error && <FormMessage title={t('failedDelivery.errorTitle')} message={error} className="mt-3" />}
      {notice && (
        <FormMessage
          variant="info"
          title={t('failedDelivery.noticeTitle')}
          message={t('failedDelivery.notice')}
          className="mt-3"
        />
      )}
      {batches.map((batch) => (
        <div key={batch.id} className="mt-4 border-t border-line pt-3 text-sm">
          <p>
            {t('failedDelivery.recordedBy', { time: formatDateTime(batch.receivedAt), actor: batch.actorId })}
          </p>
          {batch.lines.map((line) => (
            <p key={line.orderItemId} className="mt-1 text-secondary-text">
              {t('failedDelivery.line', {
                sku: line.sku,
                received: line.receivedQty,
                sellable: line.sellableQty,
              })}
              {line.conditionNote && ` — ${line.conditionNote}`}
            </p>
          ))}
          {batch.receiptId && (
            <Link
              className="text-forest underline underline-offset-4"
              to={`/admin/inventory/receipts/${batch.receiptId}`}
            >
              {t('failedDelivery.viewReceipt')}
            </Link>
          )}
        </div>
      ))}
      <div className="mt-4 grid gap-4 border-t border-line pt-4">
        {order.items.map((item) => {
          const d = drafts[item.id] ?? empty();
          const received = batches
            .flatMap((batch) => batch.lines)
            .filter((line) => line.orderItemId === item.id)
            .reduce((sum, line) => sum + BigInt(line.receivedQty), 0n);
          const transitLine = transit.find((line) => line.orderItemId === item.id);
          const remaining = transitLine
            ? BigInt(transitLine.unresolvedQty)
            : BigInt(item.quantity) - received;
          return (
            <fieldset key={item.id} className="grid gap-2 border-b border-line pb-4">
              <legend className="font-medium">
                {item.productName} · {item.sku}
              </legend>
              <p className="text-sm text-secondary-text">
                {t('failedDelivery.unreceived', { count: remaining.toString() })}
              </p>
              {transitLine?.losses.some((loss) => loss.remainingQty !== '0') && (
                <label className="grid gap-1 text-sm">
                  {t('failedDelivery.source')}
                  <select
                    value={d.foundLossEventId}
                    onChange={(event) =>
                      change(item.id, {
                        foundLossEventId: event.target.value,
                        receivedQty: '0',
                        sellableQty: '0',
                        conditionNote: '',
                      })
                    }
                    className="min-h-11 min-w-0 rounded-md border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <option value="">{t('failedDelivery.notLost', { count: remaining.toString() })}</option>
                    {transitLine.losses
                      .filter((loss) => loss.remainingQty !== '0')
                      .map((loss) => (
                        <option key={loss.id} value={loss.id}>
                          {t('failedDelivery.found', {
                            reference: loss.evidenceReference,
                            count: loss.remainingQty,
                          })}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {d.foundLossEventId && (
                <p className="text-sm text-secondary-text">{t('failedDelivery.foundHint')}</p>
              )}
              <label>
                {t('failedDelivery.receivedQty')}
                <Input
                  inputMode="numeric"
                  value={d.receivedQty}
                  onChange={(e) => change(item.id, { receivedQty: e.target.value })}
                />
              </label>
              <label>
                {t('failedDelivery.sellableQty')}
                <Input
                  inputMode="numeric"
                  value={d.sellableQty}
                  onChange={(e) => change(item.id, { sellableQty: e.target.value })}
                />
              </label>
              <label>
                {t(d.foundLossEventId ? 'failedDelivery.foundNote' : 'failedDelivery.unsellableNote')}
                <Input
                  value={d.conditionNote}
                  onChange={(e) => change(item.id, { conditionNote: e.target.value })}
                />
              </label>
            </fieldset>
          );
        })}
        {invalidDraft && (
          <p role="status" className="text-sm text-error">
            {t('failedDelivery.validation')}
          </p>
        )}
        <Button
          type="button"
          disabled={
            pending ||
            invalidDraft ||
            !order.items.some((item) => /^[1-9]\d*$/.test(drafts[item.id]?.receivedQty ?? ''))
          }
          onClick={(e) => {
            trigger.current = e.currentTarget;
            setConfirmOpen(true);
          }}
        >
          {t('failedDelivery.record')}
        </Button>
      </div>
      <ConfirmActionDialog
        open={confirmOpen}
        title={t('failedDelivery.confirmTitle')}
        description={t('failedDelivery.confirmDescription')}
        subject={<span>{order.orderCode}</span>}
        impact={t('failedDelivery.confirmImpact')}
        confirmLabel={t('failedDelivery.record')}
        pending={pending}
        triggerRef={trigger}
        fallbackFocusRef={heading}
        onOpenChange={setConfirmOpen}
        onConfirm={() => void submit()}
      />
    </section>
  );
}
