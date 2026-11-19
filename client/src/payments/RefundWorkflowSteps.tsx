import type { RefundWorkflowStepState } from '../api';
import StepProgressTimeline from '../components/StepProgressTimeline';

const labels: Record<RefundWorkflowStepState, string> = {
  complete: 'Hoàn tất',
  pending: 'Đang chờ',
  rejected: 'Đã từ chối',
  'not-applicable': 'Không áp dụng',
  missing: 'Chưa có dữ liệu',
};

export default function RefundWorkflowSteps({ steps }: {
  steps: Array<{ title: string; state: RefundWorkflowStepState }>;
}) {
  const pendingIndex = steps.findIndex((step) => step.state === 'pending');
  const activeIndex = pendingIndex >= 0 ? pendingIndex : steps.at(-1)?.state === 'complete' ? steps.length - 1 : -1;
  return <section className="border border-line bg-surface p-5 sm:p-6" aria-label="Tiến độ xử lý hồ sơ">
    <StepProgressTimeline
      label="Các bước xử lý hồ sơ"
      steps={steps.map((step, index) => ({
        title: step.title,
        state: step.state === 'pending' && activeIndex === index ? 'current' : step.state,
        current: index === activeIndex,
        stateLabel: labels[step.state],
      }))}
    />
  </section>;
}
