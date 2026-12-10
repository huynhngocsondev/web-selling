import type { RefundWorkflowStepState } from '../api';
import { useTranslation } from 'react-i18next';
import StepProgressTimeline from '../components/StepProgressTimeline';

export default function RefundWorkflowSteps({
  steps,
}: {
  steps: Array<{ title: string; state: RefundWorkflowStepState }>;
}) {
  const { t } = useTranslation('payment');
  const pendingIndex = steps.findIndex((step) => step.state === 'pending');
  const activeIndex =
    pendingIndex >= 0 ? pendingIndex : steps.at(-1)?.state === 'complete' ? steps.length - 1 : -1;
  return (
    <section className="border border-line bg-surface p-5 sm:p-6" aria-label={t('workflow.ariaLabel')}>
      <StepProgressTimeline
        label={t('workflow.stepsLabel')}
        steps={steps.map((step, index) => ({
          title: step.title,
          state: step.state === 'pending' && activeIndex === index ? 'current' : step.state,
          current: index === activeIndex,
          stateLabel: t(`workflow.${step.state}` as never),
        }))}
      />
    </section>
  );
}
