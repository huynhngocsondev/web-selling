import type { OrderSnapshot } from '../api';
import AdminStatusBadge from '../components/AdminStatusBadge';
import StepProgressTimeline, { type StepProgressItem } from '../components/StepProgressTimeline';

const ORDER_PROGRESS_STEPS = [
  { status: 'PENDING_PAYMENT', label: 'Chờ thanh toán' },
  { status: 'CONFIRMED', label: 'Đã xác nhận' },
  { status: 'PROCESSING', label: 'Đang xử lý' },
  { status: 'SHIPPING', label: 'Đang giao' },
  { status: 'COMPLETED', label: 'Hoàn tất' },
] as const;

function formatTimestamp(value: string): string {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? 'Thời điểm không hợp lệ' : timestamp.toLocaleString('vi-VN');
}

export default function OrderProgress({ order, headingId }: { order: Pick<OrderSnapshot, 'status' | 'statusHistory'>; headingId: string }) {
  const cancelled = order.status === 'CANCELLED';
  const cancellationIndex = order.statusHistory.findIndex((entry) => entry.status === 'CANCELLED');
  const beforeCancellation = cancellationIndex < 0 ? order.statusHistory : order.statusHistory.slice(0, cancellationIndex);
  const lastRecordedStep = [...beforeCancellation].reverse().find((entry) =>
    ORDER_PROGRESS_STEPS.some((step) => step.status === entry.status));
  const cancelledAt = cancellationIndex < 0 ? undefined : order.statusHistory[cancellationIndex]?.at;
  const currentIndex = ORDER_PROGRESS_STEPS.findIndex((step) => step.status === order.status);
  const lastReachedIndex = ORDER_PROGRESS_STEPS.findIndex((step) => step.status === lastRecordedStep?.status);
  const progressSteps: StepProgressItem[] = ORDER_PROGRESS_STEPS.map((step, index) => {
    const recorded = [...beforeCancellation].reverse().find((entry) => entry.status === step.status);
    const isLastReached = cancelled && index === lastReachedIndex;
    const isCurrent = !cancelled && index === currentIndex;
    const isCompleted = cancelled ? Boolean(recorded) && !isLastReached : index < currentIndex;
    const current = isCurrent || isLastReached;
    const complete = isCompleted || (isCurrent && order.status === 'COMPLETED');
    const stateLabel = isLastReached ? 'Bước cuối đã đạt' : isCurrent ? 'Hiện tại' : isCompleted ? 'Đã qua' : cancelled ? 'Chưa ghi nhận' : 'Chưa tới';
    return {
      title: step.label,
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
        <h2 id={headingId} className="text-lg font-semibold text-ink">Tiến trình đơn hàng</h2>
        {cancelled && <AdminStatusBadge tone="negative">Đã hủy</AdminStatusBadge>}
      </div>
      {cancelled && <p className="mt-2 text-sm leading-6 text-secondary-text">
        {lastReachedIndex >= 0 ? `Bước cuối đã đạt: ${ORDER_PROGRESS_STEPS[lastReachedIndex]!.label}.` : 'Chưa ghi nhận bước trước khi hủy trong lịch sử.'}
        {cancelledAt && <> Thời điểm hủy: <time dateTime={cancelledAt}>{formatTimestamp(cancelledAt)}</time>.</>}
      </p>}
      <StepProgressTimeline steps={progressSteps} label="Các bước xử lý đơn hàng" />
    </section>
  );
}
