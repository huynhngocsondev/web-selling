import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import FormMessage from './FormMessage';
import type { ToastInteraction, ToastItemData } from './toast-core';

type ToastItemProps = {
  item: ToastItemData;
  onDismiss: (id: string) => void;
  onHoldStart: (id: string, lock: ToastInteraction) => void;
  onHoldEnd: (id: string, lock: ToastInteraction) => void;
};

export default function ToastItem({ item, onDismiss, onHoldStart, onHoldEnd }: ToastItemProps) {
  const { t } = useTranslation('common');
  const exiting = item.phase === 'exit';

  return (
    <div
      data-variant={item.variant}
      data-state={item.phase}
      className={cn('pointer-events-auto', exiting ? 'toast-exit' : 'toast-enter')}
      onMouseEnter={() => onHoldStart(item.id, 'hover')}
      onMouseLeave={() => onHoldEnd(item.id, 'hover')}
      onFocusCapture={() => onHoldStart(item.id, 'focus')}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          onHoldEnd(item.id, 'focus');
        }
      }}
      onTouchStart={() => onHoldStart(item.id, 'touch')}
      onTouchEnd={() => onHoldEnd(item.id, 'touch')}
      onTouchCancel={() => onHoldEnd(item.id, 'touch')}
    >
      <FormMessage
        title={item.title}
        message={item.message}
        variant={item.variant ?? 'info'}
        className="shadow-popover"
        action={
          <button
            type="button"
            aria-label={t('toast.close')}
            title={t('toast.close')}
            onClick={() => onDismiss(item.id)}
            className="-my-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        }
      />
    </div>
  );
}
