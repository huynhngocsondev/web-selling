import type { ReactNode, RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

interface ConfirmActionDialogProps {
  open: boolean;
  title: string;
  description: string;
  subject: ReactNode;
  impact: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  pending?: boolean;
  error?: ReactNode;
  triggerRef: RefObject<HTMLElement | null>;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export default function ConfirmActionDialog({
  open,
  title,
  description,
  subject,
  impact,
  confirmLabel,
  destructive = false,
  pending = false,
  error,
  triggerRef,
  fallbackFocusRef,
  onOpenChange,
  onConfirm,
}: ConfirmActionDialogProps) {
  const { t } = useTranslation('common');
  function restoreFocus() {
    const trigger = triggerRef.current;
    const fallback = fallbackFocusRef.current;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const target = trigger?.isConnected && trigger.getClientRects().length > 0 ? trigger : fallback;
        target?.focus();
      }),
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!pending) onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        aria-labelledby="confirm-action-title"
        aria-describedby="confirm-action-description"
        className="gap-5 p-5 sm:p-6"
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (pending) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle id="confirm-action-title">{title}</DialogTitle>
          <DialogDescription id="confirm-action-description">{description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="border-l-2 border-forest bg-surface-muted px-4 py-3 text-sm text-ink">
            {subject}
          </div>
          <div className="text-sm leading-6 text-secondary-text">{impact}</div>
          {error}
        </div>
        <DialogFooter className="border-t border-line pt-4">
          <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            {t('dialog.back')}
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={pending}
            aria-busy={pending}
            onClick={onConfirm}
          >
            {pending ? t('dialog.processing') : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
