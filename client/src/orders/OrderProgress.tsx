import { Check } from 'lucide-react';
import type { OrderSnapshot } from '../api';
import AdminStatusBadge from '../components/AdminStatusBadge';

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
      <ol className="mt-5 grid gap-0 p-0 md:flex md:items-start" aria-label="Các bước xử lý đơn hàng">
        {ORDER_PROGRESS_STEPS.map((step, index) => {
          const recorded = [...beforeCancellation].reverse().find((entry) => entry.status === step.status);
          const isLastReached = cancelled && index === lastReachedIndex;
          const isCurrent = !cancelled && index === currentIndex;
          const isCompleted = cancelled ? Boolean(recorded) && !isLastReached : index < currentIndex;
          const stateLabel = isLastReached ? 'Bước cuối đã đạt' : isCurrent ? 'Hiện tại' : isCompleted ? 'Đã qua' : cancelled ? 'Chưa ghi nhận' : 'Chưa tới';
          const active = isCurrent || isLastReached;
          const reached = active || isCompleted;
          return (
            <li key={step.status} aria-current={isCurrent ? 'step' : undefined} className="relative flex min-w-0 gap-3 pb-5 last:pb-0 md:flex-1 md:flex-col md:items-center md:gap-2 md:pb-0">
              {index < ORDER_PROGRESS_STEPS.length - 1 && <span aria-hidden="true" className={`absolute bottom-0 left-4 top-8 w-px md:hidden ${isCompleted ? 'bg-forest' : 'bg-border'}`} />}
              <div className="flex shrink-0 items-center md:w-full" aria-hidden="true">
                <span className={`hidden h-0.5 flex-1 md:block ${index === 0 ? 'invisible' : reached ? 'bg-forest' : 'bg-border'}`} />
                <span className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 ${active ? 'border-forest bg-forest text-surface' : isCompleted ? 'border-forest bg-surface text-forest' : 'border-line-hover bg-surface text-secondary-text'}`}>
                  {isCompleted || (isCurrent && order.status === 'COMPLETED') ? <Check className="size-4" /> : <span className="text-xs font-semibold tabular-nums">{index + 1}</span>}
                </span>
                <span className={`hidden h-0.5 flex-1 md:block ${index === ORDER_PROGRESS_STEPS.length - 1 ? 'invisible' : isCompleted ? 'bg-forest' : 'bg-border'}`} />
              </div>
              <div className="min-w-0 pt-0.5 md:w-full md:px-1 md:pt-0 md:text-center">
                <p className={`break-words text-sm font-semibold ${active ? 'text-forest' : 'text-ink'}`}>{step.label}</p>
                <p className="mt-1 text-xs text-secondary-text">{stateLabel}</p>
                {recorded?.at && <time dateTime={recorded.at} className="mt-1 block break-words text-xs tabular-nums text-secondary-text">{formatTimestamp(recorded.at)}</time>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
