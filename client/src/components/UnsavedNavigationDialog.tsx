import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import ConfirmActionDialog from './ConfirmActionDialog';

export default function UnsavedNavigationDialog({
  open,
  title,
  details,
  triggerRef,
  fallbackFocusRef,
  onStay,
  onLeave,
}: {
  open: boolean;
  title: string;
  details: string;
  triggerRef: RefObject<HTMLElement | null>;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onStay: () => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation('common');
  if (!open) return null;

  return (
    <ConfirmActionDialog
      open
      title={t('unsaved.title')}
      description={t('unsaved.description')}
      subject={
        <div className="grid gap-1">
          <strong>{title}</strong>
          <span>{details}</span>
        </div>
      }
      impact={t('unsaved.impact')}
      confirmLabel={t('unsaved.confirm')}
      destructive
      triggerRef={triggerRef}
      fallbackFocusRef={fallbackFocusRef}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onStay();
      }}
      onConfirm={onLeave}
    />
  );
}
