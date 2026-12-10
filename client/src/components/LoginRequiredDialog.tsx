import { useEffect, useId, useRef, type RefObject } from 'react';
import { Link } from 'react-router';
import { createLoginRedirect } from '../routes/safeReturnTo';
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

interface LoginRequiredDialogProps {
  open: boolean;
  title: string;
  description: string;
  impact: string;
  returnTo: string | null | undefined;
  triggerRef: RefObject<HTMLElement | null>;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
}

export default function LoginRequiredDialog({
  open,
  title,
  description,
  impact,
  returnTo,
  triggerRef,
  fallbackFocusRef,
  onOpenChange,
}: LoginRequiredDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const wasOpen = useRef(open);

  useEffect(() => {
    if (wasOpen.current && !open) {
      const trigger = triggerRef.current;
      const fallback = fallbackFocusRef?.current;
      window.requestAnimationFrame(() => {
        const target = trigger?.isConnected && trigger.getClientRects().length > 0 ? trigger : fallback;
        target?.focus();
      });
    }
    wasOpen.current = open;
  }, [open, triggerRef, fallbackFocusRef]);

  const { t } = useTranslation('common');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-labelledby={titleId} aria-describedby={descriptionId} className="gap-5 p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle id={titleId}>{title}</DialogTitle>
          <DialogDescription id={descriptionId}>{description}</DialogDescription>
        </DialogHeader>
        <p className="text-sm leading-6 text-secondary-text">{impact}</p>
        <DialogFooter className="border-t border-line pt-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('loginRequired.back')}
          </Button>
          <Button asChild>
            <Link to={createLoginRedirect(returnTo)} onClick={() => onOpenChange(false)}>
              {t('loginRequired.login')}
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
