import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getRefundAttemptStatus, type RefundAttemptStatusDto } from '../api';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';
import { formatVnd } from './admin-financial-utils';
import { formatDateTime } from '../lib/format';
import i18n from '../i18n';

export default function RefundAttemptPanel({
  kind,
  targetId,
  onBlocked,
}: {
  kind: 'CASE' | 'RETURN';
  targetId: string;
  onBlocked: (blocked: boolean) => void;
}) {
  const { t } = useTranslation('payment');
  const [data, setData] = useState<RefundAttemptStatusDto | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const value = await getRefundAttemptStatus(kind, targetId);
      setData(value);
      onBlocked(value.hasPendingAttempt);
      setError('');
    } catch (e) {
      onBlocked(true);
      setError(e instanceof Error ? e.message : i18n.t('payment:refundAttempts.loadFallback'));
    } finally {
      setLoading(false);
    }
  }, [kind, targetId, onBlocked]);
  useEffect(() => {
    onBlocked(true);
    void load();
  }, [load, onBlocked]);
  if (!error && data?.attempts.length === 0 && !data.hasPendingAttempt) return null;
  if (loading && !data && !error)
    return (
      <p role="status" className="text-sm text-secondary-text">
        {t('refundAttempts.checking')}
      </p>
    );

  return (
    <section
      className="grid gap-3 border border-line bg-surface p-5"
      aria-label={t('refundAttempts.heading')}
    >
      <h2 className="text-lg font-semibold">{t('refundAttempts.heading')}</h2>
      {error && <FormMessage title={t('refundAttempts.loadError')} message={error} />}
      {data?.hasPendingAttempt && (
        <FormMessage
          variant="info"
          title={t('refundAttempts.pendingTitle')}
          message={t('refundAttempts.pendingMessage', { amount: formatVnd(data.pendingAmountVnd) })}
        />
      )}
      {loading && (
        <p role="status" className="text-sm text-secondary-text">
          {t('refundAttempts.loading')}
        </p>
      )}
      {data?.attempts.map((attempt) => (
        <div key={attempt.id} className="grid gap-1 border-t border-line pt-3 text-sm">
          <p className="break-all">{t('refundAttempts.reference', { id: attempt.requestId })}</p>
          <p>
            {i18n.exists(`payment:refundAttempts.${attempt.status}`)
              ? t(`refundAttempts.${attempt.status}` as never)
              : attempt.status}{' '}
            · {formatVnd(attempt.amountVnd)}
          </p>
          <p className="text-secondary-text">
            {formatDateTime(attempt.createdAt)}
            {attempt.reserved ? ` · ${t('refundAttempts.reserved')}` : ''}
          </p>
        </div>
      ))}
      <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>
        {t('refundAttempts.reload')}
      </Button>
    </section>
  );
}
