import type { OrderSnapshot } from '../api';
import { useTranslation } from 'react-i18next';
import AdminStatusBadge from '../components/AdminStatusBadge';
import StepProgressTimeline, { type StepProgressItem } from '../components/StepProgressTimeline';
import { formatDateTime } from '../lib/format';

const ORDER_PROGRESS_STEPS = ['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING', 'SHIPPING', 'COMPLETED'] as const;

export default function OrderProgress({
  order,
  headingId,
}: {
  order: Pick<OrderSnapshot, 'status' | 'statusHistory'>;
  headingId: string;
}) {
  const { t } = useTranslation('order');
  const cancelled = order.status === 'CANCELLED';
  const cancellationIndex = order.statusHistory.findIndex((entry) => entry.status === 'CANCELLED');
  const beforeCancellation =
    cancellationIndex < 0 ? order.statusHistory : order.statusHistory.slice(0, cancellationIndex);
  const lastRecordedStep = [...beforeCancellation]
    .reverse()
    .find((entry) => ORDER_PROGRESS_STEPS.some((step) => step === entry.status));
  const cancelledAt = cancellationIndex < 0 ? undefined : order.statusHistory[cancellationIndex]?.at;
  const currentIndex = ORDER_PROGRESS_STEPS.findIndex((step) => step === order.status);
  const lastReachedIndex = ORDER_PROGRESS_STEPS.findIndex((step) => step === lastRecordedStep?.status);
  const progressSteps: StepProgressItem[] = ORDER_PROGRESS_STEPS.map((step, index) => {
    const recorded = [...beforeCancellation].reverse().find((entry) => entry.status === step);
    const isLastReached = cancelled && index === lastReachedIndex;
    const isCurrent = !cancelled && index === currentIndex;
    const isCompleted = cancelled ? Boolean(recorded) && !isLastReached : index < currentIndex;
    const current = isCurrent || isLastReached;
    const complete = isCompleted || (isCurrent && order.status === 'COMPLETED');
    const stateLabel = isLastReached
      ? t('progress.states.lastReached')
      : isCurrent
        ? t('progress.states.current')
        : isCompleted
          ? t('progress.states.passed')
          : cancelled
            ? t('progress.states.notRecorded')
            : t('progress.states.upcoming');
    return {
      title: t(`progress.steps.${step}`),
      stateLabel,
      state: complete ? 'complete' : current ? 'current' : 'pending',
      current,
      ariaCurrent: isCurrent,
      timestamp: recorded?.at,
    };
  });

  return (
    <section aria-labelledby={headingId} className="min-w-0 border border-line bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="text-lg font-semibold text-ink">
          {t('progress.title')}
        </h2>
        {cancelled && <AdminStatusBadge tone="negative">{t('progress.cancelled')}</AdminStatusBadge>}
      </div>
      {cancelled && (
        <p className="mt-2 text-sm leading-6 text-secondary-text">
          {lastReachedIndex >= 0
            ? t('progress.lastReachedMessage', {
                step: t(`progress.steps.${ORDER_PROGRESS_STEPS[lastReachedIndex]!}`),
              })
            : t('progress.noPriorStep')}
          {cancelledAt && (
            <>
              {t('progress.cancelledAt')}
              <time dateTime={cancelledAt}>{formatDateTime(cancelledAt) || t('progress.invalidTime')}</time>.
            </>
          )}
        </p>
      )}
      <StepProgressTimeline steps={progressSteps} label={t('progress.stepsLabel')} />
    </section>
  );
}
