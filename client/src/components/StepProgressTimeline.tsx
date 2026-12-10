import { Check, Minus, X } from 'lucide-react';

export type StepProgressState =
  'complete' | 'current' | 'pending' | 'rejected' | 'not-applicable' | 'missing';

export interface StepProgressItem {
  title: string;
  stateLabel: string;
  state: StepProgressState;
  current?: boolean;
  ariaCurrent?: boolean;
  timestamp?: string;
}

function markerTone(step: StepProgressItem) {
  if (step.state === 'complete') {
    return step.current ? 'border-forest bg-forest text-surface' : 'border-forest bg-surface text-forest';
  }
  if (step.state === 'current') return 'border-forest bg-forest text-surface';
  if (step.state === 'rejected') return 'border-error-border bg-surface-error text-error-dark';
  if (step.state === 'not-applicable') return 'border-line bg-surface-muted text-secondary-text';
  return 'border-line-hover bg-surface text-secondary-text';
}

function Marker({ step, index }: { step: StepProgressItem; index: number }) {
  if (step.state === 'complete') return <Check aria-hidden="true" className="size-4" />;
  if (step.state === 'rejected') return <X aria-hidden="true" className="size-4" />;
  if (step.state === 'not-applicable') return <Minus aria-hidden="true" className="size-4" />;
  return <span className="text-xs font-semibold tabular-nums">{index + 1}</span>;
}

export default function StepProgressTimeline({ steps, label }: { steps: StepProgressItem[]; label: string }) {
  return (
    <ol className="mt-5 grid gap-0 p-0 md:flex md:items-start" aria-label={label}>
      {steps.map((step, index) => {
        const completed = step.state === 'complete';
        const current = step.current === true || step.state === 'current';
        return (
          <li
            key={`${index}-${step.title}`}
            aria-current={(step.ariaCurrent ?? current) ? 'step' : undefined}
            className="relative flex min-w-0 gap-3 pb-5 last:pb-0 md:flex-1 md:flex-col md:items-center md:gap-2 md:pb-0"
          >
            {index < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute bottom-0 left-4 top-8 w-px md:hidden ${completed ? 'bg-forest' : 'bg-border'}`}
              />
            )}
            <div className="flex shrink-0 items-center md:w-full" aria-hidden="true">
              <span
                className={`hidden h-0.5 flex-1 md:block ${index === 0 ? 'invisible' : current || completed ? 'bg-forest' : 'bg-border'}`}
              />
              <span
                className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 ${markerTone(step)}`}
              >
                <Marker step={step} index={index} />
              </span>
              <span
                className={`hidden h-0.5 flex-1 md:block ${index === steps.length - 1 ? 'invisible' : completed ? 'bg-forest' : 'bg-border'}`}
              />
            </div>
            <div className="min-w-0 pt-0.5 md:w-full md:px-1 md:pt-0 md:text-center">
              <p className={`break-words text-sm font-semibold ${current ? 'text-forest' : 'text-ink'}`}>
                {step.title}
              </p>
              <p className="mt-1 text-xs text-secondary-text">{step.stateLabel}</p>
              {step.timestamp && (
                <time
                  dateTime={step.timestamp}
                  className="mt-1 block break-words text-xs tabular-nums text-secondary-text"
                >
                  {new Date(step.timestamp).toLocaleString('vi-VN')}
                </time>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
