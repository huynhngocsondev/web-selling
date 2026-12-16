import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { AuthApiError } from '../../api';
import FormMessage from '../../components/FormMessage';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';

export default function CatalogLifecycleDialog({
  open,
  title,
  description,
  confirmLabel,
  triggerRef,
  fallbackFocusRef,
  focusReturnLabel,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  focusReturnLabel?: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const focusReturnLabelRef = useRef(focusReturnLabel);
  const wasOpenRef = useRef(false);
  if (open && focusReturnLabel) focusReturnLabelRef.current = focusReturnLabel;

  const restoreFocus = useCallback(() => {
    const namedTrigger = focusReturnLabelRef.current
      ? Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
          (button) =>
            button.getAttribute('aria-label') === focusReturnLabelRef.current &&
            button.isConnected &&
            button.getClientRects().length > 0,
        )
      : undefined;
    const target = namedTrigger?.isConnected
      ? namedTrigger
      : triggerRef.current?.isConnected
        ? triggerRef.current
        : null;
    if (target) {
      target.focus();
      if (document.activeElement === target) return;
    }
    fallbackFocusRef.current?.focus();
  }, [triggerRef, fallbackFocusRef]);

  useEffect(() => {
    if (wasOpenRef.current && !open) window.setTimeout(restoreFocus, 0);
    wasOpenRef.current = open;
  }, [open, restoreFocus]);

  const close = () => {
    if (pending) return;
    setError('');
    onClose();
  };

  const confirm = async () => {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await onConfirm();
      setError('');
      onClose();
    } catch (reason) {
      setError(
        reason instanceof AuthApiError || reason instanceof Error
          ? reason.message
          : 'Chưa hoàn tất thao tác. Hãy thử lại.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) close();
      }}
    >
      <DialogContent
        className="w-[min(34rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (pending) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          window.setTimeout(restoreFocus, 0);
        }}
      >
        <DialogHeader className="gap-2">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error && <FormMessage title="Chưa hoàn tất thao tác" message={error} />}
        <DialogFooter className="border-t border-line pt-4">
          <Button type="button" variant="outline" disabled={pending} onClick={close}>
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            aria-busy={pending}
            onClick={() => void confirm()}
          >
            {pending ? 'Đang lưu…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
