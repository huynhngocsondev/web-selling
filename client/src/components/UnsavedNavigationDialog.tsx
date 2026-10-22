import type { RefObject } from 'react';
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
  if (!open) return null;

  return (
    <ConfirmActionDialog
      open
      title="Rời trang khi còn thay đổi?"
      description="Nội dung chưa lưu trên trang này sẽ bị bỏ."
      subject={<div className="grid gap-1"><strong>{title}</strong><span>{details}</span></div>}
      impact="Lưu bản nháp trước khi rời trang nếu bạn muốn giữ các thay đổi này."
      confirmLabel="Bỏ thay đổi và rời trang"
      destructive
      triggerRef={triggerRef}
      fallbackFocusRef={fallbackFocusRef}
      onOpenChange={(nextOpen) => { if (!nextOpen) onStay(); }}
      onConfirm={onLeave}
    />
  );
}
