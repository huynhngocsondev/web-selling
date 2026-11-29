import { createPortal } from 'react-dom';
import ToastItem from './ToastItem';
import type { ToastInteraction, ToastItemData } from './toast-core';

type ToastViewportProps = {
  toasts: ToastItemData[];
  onDismiss: (id: string) => void;
  onHoldStart: (id: string, lock: ToastInteraction) => void;
  onHoldEnd: (id: string, lock: ToastInteraction) => void;
};

export default function ToastViewport({ toasts, onDismiss, onHoldStart, onHoldEnd }: ToastViewportProps) {
  return createPortal(
    <div className="toast-viewport" role="region" aria-label="Thông báo">
      {toasts.map((item) => (
        <ToastItem
          key={item.id}
          item={item}
          onDismiss={onDismiss}
          onHoldStart={onHoldStart}
          onHoldEnd={onHoldEnd}
        />
      ))}
    </div>,
    document.body,
  );
}
