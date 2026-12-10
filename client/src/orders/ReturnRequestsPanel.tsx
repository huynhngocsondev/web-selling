import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  createCustomerReturn,
  getCustomerReturns,
  refundEvidenceUrl,
  uploadReturnEvidence,
  type CustomerReturnRequestDto,
  type OrderSnapshot,
} from '../api';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { returnReasonCodes, returnReasonLabel } from './return-labels';
import { validateReturnSubmission } from './return-request-validation';
import { formatVnd } from '../lib/format';
import i18n from '../i18n';

type Draft = {
  selected: boolean;
  quantity: string;
  reason: string;
  description: string;
  explanation: string;
  visibleDefect: boolean;
  evidenceIds: string[];
};
const fresh = (): Draft => ({
  selected: false,
  quantity: '1',
  reason: 'DEFECTIVE_PRODUCT',
  description: '',
  explanation: '',
  visibleDefect: false,
  evidenceIds: [],
});

export default function ReturnRequestsPanel({
  order,
  onOrderChanged,
  onDirtyChange,
}: {
  order: OrderSnapshot;
  onOrderChanged: () => Promise<void>;
  onDirtyChange?: (key: string, dirty: boolean) => void;
}) {
  const { t } = useTranslation('order');
  const toast = useToast();
  const [requests, setRequests] = useState<CustomerReturnRequestDto[]>([]);
  const [error, setError] = useState('');
  const [eligibility, setEligibility] = useState<
    Awaited<ReturnType<typeof getCustomerReturns>>['eligibility'] | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const key = useRef<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getCustomerReturns(order.id);
      setRequests(result.requests);
      setEligibility(result.eligibility);
    } catch (e) {
      setRequests([]);
      setEligibility(null);
      setError(e instanceof Error ? e.message : i18n.t('order:return.loadFallback'));
    } finally {
      setLoading(false);
    }
  }, [order.id]);
  useEffect(() => {
    void load();
  }, [load]);
  function change(id: string, update: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] ?? fresh()), ...update } }));
    key.current = null;
    setError('');
  }
  const active = requests.some((item) => !['COMPLETED', 'REJECTED'].includes(item.status));
  const waitingForCancellation = requests.some(
    (item) => item.type === 'CANCEL_PAID_BEFORE_SHIPPING' && ['SUBMITTED', 'REVIEWING'].includes(item.status),
  );
  const eligible = eligibility?.eligible === true;
  const quantityExhausted = eligibility?.reason === 'QUANTITY_EXHAUSTED';
  const noAvailableQty =
    eligibility !== null && eligibility.lines.every((line) => !/^[1-9]\d*$/.test(line.availableQty ?? ''));
  const canRequestPaidCancellation =
    ['CONFIRMED', 'PROCESSING'].includes(order.status) &&
    order.paymentSummary?.method === 'VNPAY' &&
    order.paymentSummary?.status === 'PAID';
  const dirty =
    Boolean(cancelReason.trim()) ||
    Object.values(drafts).some(
      (draft) =>
        draft.selected ||
        draft.quantity !== '1' ||
        draft.reason !== 'DEFECTIVE_PRODUCT' ||
        Boolean(draft.description || draft.explanation || draft.visibleDefect || draft.evidenceIds.length),
    );
  useEffect(() => {
    onDirtyChange?.('return-request', dirty);
    return () => onDirtyChange?.('return-request', false);
  }, [dirty, onDirtyChange]);
  async function sendCancellation() {
    if (!cancelReason.trim() || busy) return;
    setError('');
    setBusy(true);
    key.current ??= `paid-cancel-${crypto.randomUUID()}`;
    try {
      await createCustomerReturn(order.id, {
        type: 'CANCEL_PAID_BEFORE_SHIPPING',
        expectedOrderVersion: order.version,
        idempotencyKey: key.current,
        reason: cancelReason,
      });
      key.current = null;
      setCancelReason('');
      toast.success({ title: t('return.cancelSent'), message: t('return.cancelSentDetail') });
      onDirtyChange?.('return-request', false);
      await onOrderChanged();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('return.sendFallback'));
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    const selected = order.items.filter((item) => drafts[item.id]?.selected);
    if (!selected.length || busy) return;
    const validationMessage = validateReturnSubmission(selected.map((item) => drafts[item.id]!));
    if (validationMessage) {
      setError(validationMessage);
      return;
    }
    setError('');
    setBusy(true);
    key.current ??= `return-${crypto.randomUUID()}`;
    try {
      await createCustomerReturn(order.id, {
        type: 'RETURN_DELIVERED',
        expectedOrderVersion: order.version,
        idempotencyKey: key.current,
        lines: selected.map((item) => {
          const line = drafts[item.id]!;
          return {
            orderItemId: item.id,
            requestedQty: line.quantity,
            reason: line.reason,
            description: line.description,
            explanation: line.explanation,
            visibleDefect: line.visibleDefect,
            evidenceIds: line.evidenceIds,
          };
        }),
      });
      setDrafts({});
      key.current = null;
      toast.success({ title: t('return.returnSent'), message: t('return.returnSentDetail') });
      onDirtyChange?.('return-request', false);
      await onOrderChanged();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('return.sendFallback'));
    } finally {
      setBusy(false);
    }
  }
  async function upload(id: string, files: FileList | null) {
    if (!files?.length || busy) return;
    const current = drafts[id] ?? fresh();
    if (files.length + current.evidenceIds.length > 5) {
      setError(t('return.maxPhotos'));
      return;
    }
    setError('');
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        const saved = await uploadReturnEvidence(file);
        setDrafts((items) => ({
          ...items,
          [id]: { ...(items[id] ?? fresh()), evidenceIds: [...(items[id]?.evidenceIds ?? []), saved.id] },
        }));
      }
      key.current = null;
    } catch (e) {
      setError(e instanceof Error ? e.message : t('return.uploadFallback'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="border border-line bg-surface p-5 sm:p-6" aria-labelledby="return-heading">
      <h2 id="return-heading" className="text-lg font-semibold text-ink">
        {t('return.title')}
      </h2>
      <p className="mt-2 text-sm text-secondary-text">{t('return.intro')}</p>
      {loading && <p role="status">{t('return.loading')}</p>}
      {error && <FormMessage className="mt-3" title={t('return.errorTitle')} message={error} />}
      {waitingForCancellation && (
        <FormMessage
          className="mt-3"
          variant="info"
          title={t('return.awaitingCancellation')}
          message={t('return.awaitingCancellationDetail')}
        />
      )}
      {requests.map((item) => (
        <div key={item.id} className="mt-4 border-t border-line pt-4 text-sm">
          <p className="font-semibold text-ink">
            {t(
              item.type === 'CANCEL_PAID_BEFORE_SHIPPING'
                ? 'return.cancellationPrefix'
                : 'return.returnPrefix',
            )}
            {t(`return.states.${item.status}`, { defaultValue: item.status })}
          </p>
          {item.reason && (
            <p className="mt-1 text-secondary-text">
              {t('return.reasonLabel')}
              {item.reason}
            </p>
          )}
          {item.history
            .filter((entry) => entry.reason && entry.reason !== 'REFUND_CONFIRMED')
            .map((entry, index) => (
              <p key={`${entry.at}-${index}`} className="mt-1 text-secondary-text">
                {t('return.responseLabel')}
                {entry.reason}
              </p>
            ))}
          {item.lines.map((line) => (
            <p key={line.orderItemId} className="mt-1 text-secondary-text">
              {t('return.line', {
                sku: line.sku,
                reason: returnReasonLabel(line.reason),
                requested: line.requestedQty,
                approved: line.approvedQty,
                received: line.receivedQty,
                accepted: line.acceptedQty,
              })}
              {line.decisionReason && ` — ${line.decisionReason}`}
              {line.inspectionReason && ` — ${line.inspectionReason}`}
            </p>
          ))}
          {item.refund && (
            <>
              <p className="mt-2">
                {t('return.refundAmounts', {
                  target: formatVnd(item.refund.targetAmountVnd),
                  refunded: formatVnd(item.refund.amountRefundedVnd),
                })}
              </p>
              <p className="text-sm text-secondary-text">
                {item.refund.status === 'REFUNDED'
                  ? t('return.refundComplete')
                  : t('return.refundPending', {
                      amount: formatVnd(
                        (
                          BigInt(item.refund.targetAmountVnd) - BigInt(item.refund.amountRefundedVnd)
                        ).toString(),
                      ),
                    })}
              </p>
              {item.refund.transfers.map((transfer) => (
                <div key={transfer.id} className="mt-2 border-t border-line pt-2 text-sm">
                  <p className="text-ink">
                    {transfer.amountVnd ? formatVnd(transfer.amountVnd) : t('return.unknownAmount')} ·{' '}
                    {t(
                      transfer.refundMethod === 'BANK_TRANSFER'
                        ? 'return.bank'
                        : transfer.refundMethod === 'CASH'
                          ? 'return.cash'
                          : 'return.unknownMethod',
                    )}
                  </p>
                  {transfer.refundMethod === 'BANK_TRANSFER' && transfer.reference && (
                    <p className="text-secondary-text">
                      {t('return.reference', { value: transfer.reference })}
                    </p>
                  )}
                  {transfer.refundMethod === 'CASH' && transfer.cashVoucherCode && (
                    <p className="text-secondary-text">
                      {t('return.voucher', { value: transfer.cashVoucherCode })}
                    </p>
                  )}
                  {transfer.note && (
                    <p className="whitespace-pre-wrap text-secondary-text">
                      {t('return.note', { value: transfer.note })}
                    </p>
                  )}
                  {transfer.evidenceIds && transfer.evidenceIds.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-3">
                      {transfer.evidenceIds.map((evidenceId) => (
                        <a
                          key={evidenceId}
                          href={refundEvidenceUrl(evidenceId)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-forest underline underline-offset-4"
                        >
                          {t('return.viewEvidence')}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      ))}
      {eligibility?.reason === 'DELIVERY_TIME_MISSING' && (
        <p className="mt-4 text-sm text-secondary-text">{t('return.deliveryMissing')}</p>
      )}
      {order.status === 'SHIPPING' && (
        <p className="mt-4 text-sm text-secondary-text">{t('return.shipping')}</p>
      )}
      {eligibility?.reason === 'OUTSIDE_WINDOW' && (
        <p className="mt-4 text-sm text-secondary-text">{t('return.outsideWindow')}</p>
      )}
      {eligibility?.reason === 'QUANTITY_EXHAUSTED' && (
        <p className="mt-4 text-sm text-secondary-text">{t('return.quantityExhausted')}</p>
      )}
      {eligibility?.reason === 'ACTIVE_REQUEST' && !waitingForCancellation && (
        <p className="mt-4 text-sm text-secondary-text">{t('return.activeRequest')}</p>
      )}
      {eligibility?.reason === 'PAYMENT_NOT_PAID' && (
        <p className="mt-4 text-sm text-secondary-text">{t('return.paymentNotPaid')}</p>
      )}
      {eligibility?.reason === 'ORDER_NOT_COMPLETED' && order.status !== 'SHIPPING' && (
        <p className="mt-4 text-sm text-secondary-text">{t('return.notCompleted')}</p>
      )}
      {canRequestPaidCancellation && !active && (
        <div className="mt-4 grid gap-3 border-t border-line pt-4">
          <h3 className="font-semibold text-ink">{t('return.cancelHeading')}</h3>
          <p className="text-sm text-secondary-text">{t('return.cancelHelp')}</p>
          <label htmlFor="paid-cancel-reason">{t('return.cancelReason')}</label>
          <textarea
            id="paid-cancel-reason"
            className="min-h-20 border border-line bg-surface p-2"
            value={cancelReason}
            onChange={(e) => {
              setCancelReason(e.target.value);
              key.current = null;
            }}
          />
          <Button
            type="button"
            disabled={busy || !cancelReason.trim()}
            onClick={() => void sendCancellation()}
          >
            {t('return.cancelSubmit')}
          </Button>
        </div>
      )}
      {eligible && !active && !quantityExhausted && !noAvailableQty && (
        <form
          className="mt-4 grid gap-4 border-t border-line pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          onInvalid={(event) => {
            if (event.target instanceof HTMLTextAreaElement) {
              setError(
                t(
                  event.target.id.startsWith('return-description-')
                    ? 'return.validation.description'
                    : 'return.validation.explanation',
                ),
              );
            }
          }}
        >
          <h3 className="font-semibold text-ink">{t('return.createHeading')}</h3>
          {order.items
            .filter(
              (item) =>
                BigInt(eligibility.lines.find((line) => line.orderItemId === item.id)?.availableQty ?? '0') >
                0n,
            )
            .map((item) => {
              const draft = drafts[item.id] ?? fresh();
              const remaining =
                eligibility.lines.find((line) => line.orderItemId === item.id)?.availableQty ?? '0';
              return (
                <fieldset key={item.id} className="grid gap-2 border-b border-line pb-4">
                  <legend className="font-medium">
                    <label>
                      <input
                        type="checkbox"
                        checked={draft.selected}
                        onChange={(e) => change(item.id, { selected: e.target.checked })}
                      />{' '}
                      {item.productName} ({item.sku})
                    </label>
                  </legend>
                  {draft.selected && (
                    <>
                      <p className="text-sm text-secondary-text">
                        {t('return.remaining', { count: remaining })}
                      </p>
                      <label htmlFor={`return-qty-${item.id}`}>{t('return.quantity')}</label>
                      <Input
                        id={`return-qty-${item.id}`}
                        inputMode="numeric"
                        max={remaining}
                        value={draft.quantity}
                        onChange={(e) => change(item.id, { quantity: e.target.value })}
                      />
                      <label htmlFor={`return-reason-${item.id}`}>{t('return.reasonField')}</label>
                      <select
                        id={`return-reason-${item.id}`}
                        className="min-h-11 border border-line bg-surface px-3"
                        value={draft.reason}
                        onChange={(e) => change(item.id, { reason: e.target.value })}
                      >
                        {returnReasonCodes.map((code) => (
                          <option key={code} value={code}>
                            {returnReasonLabel(code)}
                          </option>
                        ))}
                      </select>
                      <label htmlFor={`return-description-${item.id}`}>
                        {t('return.description')}{' '}
                        <span className="text-secondary-text">{t('return.required')}</span>
                      </label>
                      <textarea
                        id={`return-description-${item.id}`}
                        required
                        className="min-h-20 border border-line bg-surface p-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        value={draft.description}
                        onChange={(e) => change(item.id, { description: e.target.value })}
                      />
                      <label>
                        <input
                          type="checkbox"
                          checked={draft.visibleDefect}
                          onChange={(e) => change(item.id, { visibleDefect: e.target.checked })}
                        />{' '}
                        {t('return.visibleDefect')}
                      </label>
                      <label htmlFor={`return-photo-${item.id}`}>{t('return.photo')}</label>
                      <input
                        id={`return-photo-${item.id}`}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        disabled={busy}
                        onChange={(e) => {
                          void upload(item.id, e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <p className="text-sm text-secondary-text">
                        {t('return.uploaded', { count: draft.evidenceIds.length })}
                      </p>
                      <label htmlFor={`return-explanation-${item.id}`}>
                        {t('return.explanation')}{' '}
                        {!draft.evidenceIds.length ? (
                          <span className="text-secondary-text">{t('return.requiredNoPhoto')}</span>
                        ) : (
                          <span className="text-secondary-text">{t('return.optionalExplanation')}</span>
                        )}
                      </label>
                      <textarea
                        id={`return-explanation-${item.id}`}
                        required={!draft.evidenceIds.length}
                        aria-describedby={`return-explanation-help-${item.id}`}
                        className="min-h-20 border border-line bg-surface p-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        value={draft.explanation}
                        onChange={(e) => change(item.id, { explanation: e.target.value })}
                      />
                      {!draft.evidenceIds.length && (
                        <p id={`return-explanation-help-${item.id}`} className="text-sm text-secondary-text">
                          {t('return.explanationHelp')}
                        </p>
                      )}
                    </>
                  )}
                </fieldset>
              );
            })}
          <Button type="submit" disabled={busy || !order.items.some((item) => drafts[item.id]?.selected)}>
            {busy ? t('return.submitting') : t('return.submit')}
          </Button>
        </form>
      )}
    </section>
  );
}
