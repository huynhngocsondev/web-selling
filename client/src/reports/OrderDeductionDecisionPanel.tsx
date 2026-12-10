import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { decideSaleDeduction, getSaleDeductionDecisions, type SaleDeductionLineDto } from '../api';
import ConfirmActionDialog from '../components/ConfirmActionDialog';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { formatVnd } from '../payments/admin-financial-utils';
import i18n from '../i18n';

export default function OrderDeductionDecisionPanel({
  orderId,
  orderVersion,
  onOrderChanged,
  onDirtyChange,
}: {
  orderId: string;
  orderVersion: number;
  onOrderChanged: () => Promise<void>;
  onDirtyChange?: (key: string, dirty: boolean) => void;
}) {
  const { t } = useTranslation('report');
  const toast = useToast();
  const [lines, setLines] = useState<SaleDeductionLineDto[] | null>(null);
  const [eligible, setEligible] = useState(false);
  const [selected, setSelected] = useState<SaleDeductionLineDto | null>(null);
  const [classification, setClassification] = useState<'SALES_DEDUCTION' | 'NOT_DEDUCTION'>('NOT_DEDUCTION');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dirtyKey = 'order-deduction';
  useEffect(() => {
    let active = true;
    void getSaleDeductionDecisions(orderId)
      .then((result) => {
        if (active) {
          setLines(result.items);
          setEligible(result.eligible);
          setError('');
        }
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if (typeof caught === 'object' && caught !== null && 'status' in caught && caught.status === 503) {
          setLines(null);
        } else
          setError(caught instanceof Error ? caught.message : i18n.t('report:deduction.loadErrorFallback'));
      });
    return () => {
      active = false;
    };
  }, [orderId, orderVersion]);
  const currentDecision = selected
    ? lines?.find((line) => line.orderItemId === selected.orderItemId)?.decision
    : undefined;
  const dirty =
    selected !== null &&
    (classification !== (currentDecision?.classification ?? 'NOT_DEDUCTION') ||
      amount !== (currentDecision?.amountVnd ?? '0') ||
      reason !== (currentDecision?.reason ?? '') ||
      evidence !== (currentDecision?.evidenceReference ?? ''));
  useEffect(() => {
    onDirtyChange?.(dirtyKey, dirty);
    return () => onDirtyChange?.(dirtyKey, false);
  }, [dirty, dirtyKey, onDirtyChange]);
  if (!lines?.length) return null;
  const amountValid =
    classification === 'NOT_DEDUCTION'
      ? amount === '0'
      : /^(0|[1-9]\d*)$/.test(amount) &&
        BigInt(amount) > 0n &&
        selected !== null &&
        BigInt(amount) + BigInt(selected.otherDeductionsVnd) <= BigInt(selected.saleAmountVnd);
  function open(line: SaleDeductionLineDto, element: HTMLElement) {
    trigger.current = element;
    setSelected(line);
    setClassification(line.decision?.classification ?? 'NOT_DEDUCTION');
    setAmount(line.decision?.amountVnd ?? '0');
    setReason(line.decision?.reason ?? '');
    setEvidence(line.decision?.evidenceReference ?? '');
    setError('');
    key.current = null;
  }
  async function save() {
    if (!selected || !amountValid || !reason.trim() || !evidence.trim() || saving) return;
    key.current ??= `sale-deduction-${crypto.randomUUID()}`;
    setSaving(true);
    setError('');
    try {
      await decideSaleDeduction({
        orderId,
        orderItemId: selected.orderItemId,
        expectedVersion: selected.decision?.version ?? 0,
        classification,
        amountVnd: amount,
        reason: reason.trim(),
        evidenceReference: evidence.trim(),
        idempotencyKey: key.current,
      });
      key.current = null;
      setSelected(null);
      toast.success({ title: t('deduction.successTitle'), message: t('deduction.successMessage') });
      await onOrderChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('deduction.saveErrorFallback'));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section
      className="border border-line bg-surface p-4 sm:p-6"
      aria-labelledby="order-sale-deduction-heading"
    >
      <h2
        id="order-sale-deduction-heading"
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold text-ink"
      >
        {t('deduction.heading')}
      </h2>
      <p className="mt-2 text-sm text-secondary-text">{t('deduction.description')}</p>
      {!eligible && (
        <FormMessage
          title={t('deduction.notEligibleTitle')}
          message={t('deduction.notEligibleMessage')}
          variant="info"
          className="mt-3"
        />
      )}
      {error && <FormMessage title={t('deduction.saveErrorTitle')} message={error} className="mt-3" />}
      <ul className="mt-4 divide-y divide-line border-t border-line">
        {lines.map((line) => (
          <li key={line.orderItemId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 text-sm text-ink">
              <p className="break-all font-medium">{line.sku ?? t('deduction.lineNoSku')}</p>
              <p className="mt-1 text-secondary-text">
                {t('deduction.lineAmounts', {
                  sale: formatVnd(line.saleAmountVnd),
                  other: formatVnd(line.otherDeductionsVnd),
                })}
              </p>
              <p className="mt-1">
                {t('deduction.currentDecision', {
                  value: line.decision
                    ? line.decision.classification === 'SALES_DEDUCTION'
                      ? formatVnd(line.decision.amountVnd)
                      : t('deduction.notDeduction')
                    : t('deduction.notClassified'),
                })}
              </p>
            </div>
            {eligible && (
              <Button type="button" variant="outline" onClick={(event) => open(line, event.currentTarget)}>
                {line.decision ? t('deduction.adjustAction') : t('deduction.classifyAction')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmActionDialog
        open={selected !== null}
        title={t('deduction.dialogTitle')}
        description={t('deduction.dialogDescription')}
        subject={
          <div className="grid gap-3">
            <label htmlFor="deduction-classification" className="text-sm text-ink">
              {t('deduction.classificationLabel')}
              <select
                id="deduction-classification"
                value={classification}
                className="mt-1 min-h-11 w-full rounded-sm border border-line bg-surface p-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                onChange={(event) => {
                  const value = event.target.value as 'SALES_DEDUCTION' | 'NOT_DEDUCTION';
                  setClassification(value);
                  if (value === 'NOT_DEDUCTION') setAmount('0');
                  key.current = null;
                }}
              >
                <option value="NOT_DEDUCTION">{t('deduction.classificationNone')}</option>
                <option value="SALES_DEDUCTION">{t('deduction.classificationSalesDeduction')}</option>
              </select>
            </label>
            {classification === 'SALES_DEDUCTION' && (
              <label htmlFor="deduction-amount" className="text-sm text-ink">
                {t('deduction.amountLabel')}
                <Input
                  id="deduction-amount"
                  inputMode="numeric"
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    key.current = null;
                  }}
                />
              </label>
            )}
            <label htmlFor="deduction-reason" className="text-sm text-ink">
              {t('deduction.reasonLabel')}
              <Input
                id="deduction-reason"
                maxLength={1000}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  key.current = null;
                }}
              />
            </label>
            <label htmlFor="deduction-evidence" className="text-sm text-ink">
              {t('deduction.evidenceLabel')}
              <Input
                id="deduction-evidence"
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
        impact={t('deduction.impact')}
        confirmLabel={t('deduction.confirm')}
        pending={saving}
        triggerRef={trigger}
        fallbackFocusRef={heading}
        error={
          selected && (!amountValid || !reason.trim() || !evidence.trim()) ? (
            <p role="status" className="text-sm text-error">
              {t('deduction.validation')}
            </p>
          ) : undefined
        }
        onOpenChange={(open) => {
          if (!open && !saving) setSelected(null);
        }}
        onConfirm={() => void save()}
      />
    </section>
  );
}
