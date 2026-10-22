import { useRef, useState, type FormEvent } from 'react';
import { AuthApiError, createStaffAccount } from '../api';
import { UserPlus, X } from 'lucide-react';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import PasswordInput from '../components/PasswordInput';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import DiscardChangesPrompt from '../components/DiscardChangesPrompt';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';

export default function AdminStaffForm({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; displayName?: string; password?: string }>({});
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const nameFieldRef = useRef<HTMLInputElement | null>(null);
  const dirty = Boolean(email || displayName || password);
  const navigationGuard = useUnsavedNavigationGuard(open && dirty);

  function restoreFocus() {
    const trigger = triggerRef.current;
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (trigger?.isConnected && trigger.getClientRects().length > 0) trigger.focus();
    }));
  }

  function requestClose() {
    if (isSubmitting) return;
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    setOpen(false);
    restoreFocus();
  }

  function discard() {
    setEmail(''); setDisplayName(''); setPassword('');
    setFieldErrors({}); setMessage(''); setConfirmDiscard(false); setOpen(false);
    restoreFocus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    const errors: typeof fieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'Nhập địa chỉ email hợp lệ.';
    if (!displayName.trim() || displayName.trim().length > 100) errors.displayName = 'Tên cần có từ 1 đến 100 ký tự.';
    if (!password || new TextEncoder().encode(password).length > 1024) errors.password = 'Nhập mật khẩu trong giới hạn cho phép.';
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    setIsSubmitting(true);
    try {
      await createStaffAccount({ email: email.trim(), displayName: displayName.trim(), password });
      onCreated();
      discard();
    } catch (error) {
      if (error instanceof AuthApiError && error.code === 'EMAIL_ALREADY_EXISTS') {
        setFieldErrors((current) => ({ ...current, email: 'Email này đã được đăng ký.' }));
      } else if (error instanceof AuthApiError && error.status === 403) {
        setMessage('Bạn không có quyền thực hiện thao tác này.');
      } else if (error instanceof AuthApiError && error.status === 429) {
        setMessage(error.retryAfter
          ? `Bạn thao tác quá nhiều. Hãy thử lại sau ${error.retryAfter} giây.`
          : 'Bạn thao tác quá nhiều. Vui lòng thử lại sau.');
      } else {
        setMessage(error instanceof Error ? error.message : 'Chưa kết nối được. Kiểm tra kết nối rồi thử lại.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <Button ref={triggerRef} type="button" onClick={() => { setOpen(true); setMessage(''); setFieldErrors({}); }} className="min-h-11"><UserPlus aria-hidden="true" />Tạo nhân viên</Button>
      <Dialog open={open} onOpenChange={(nextOpen) => { if (nextOpen) setOpen(true); else requestClose(); }}>
        <DialogContent className="w-[min(32rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6" onEscapeKeyDown={(event) => { if (isSubmitting) event.preventDefault(); }} onInteractOutside={(event) => { if (isSubmitting) event.preventDefault(); }} onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }}>
          <DialogHeader className="relative gap-2 pr-12">
            <DialogTitle className="flex items-center gap-2"><UserPlus aria-hidden="true" className="size-5 text-forest" />Tạo nhân viên</DialogTitle>
            <DialogDescription>Tạo tài khoản rồi chuyển mật khẩu ban đầu cho nhân viên qua kênh riêng.</DialogDescription>
            <Button type="button" variant="outline" size="icon" aria-label="Đóng hộp thoại" title="Đóng" disabled={isSubmitting} onClick={requestClose} className="absolute right-0 top-0"><X aria-hidden="true" /></Button>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(event) => void submit(event)} noValidate aria-busy={isSubmitting}>
            <FormField id="staff-name" label="Tên hiển thị" error={fieldErrors.displayName}>
              <Input ref={nameFieldRef} id="staff-name" value={displayName} autoComplete="name" disabled={isSubmitting}
                onChange={(event) => { setDisplayName(event.target.value); setFieldErrors((current) => ({ ...current, displayName: undefined })); }}
                aria-invalid={Boolean(fieldErrors.displayName)} aria-describedby={fieldErrors.displayName ? 'staff-name-error' : undefined} />
            </FormField>
            <FormField id="staff-email" label="Email" error={fieldErrors.email}>
              <Input id="staff-email" type="email" inputMode="email" autoComplete="email" value={email} disabled={isSubmitting}
                onChange={(event) => { setEmail(event.target.value); setFieldErrors((current) => ({ ...current, email: undefined })); }}
                aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'staff-email-error' : undefined} />
            </FormField>
            <FormField id="staff-password" label="Mật khẩu ban đầu" error={fieldErrors.password}>
              <PasswordInput id="staff-password" autoComplete="new-password" value={password} disabled={isSubmitting}
                onChange={(event) => { setPassword(event.target.value); setFieldErrors((current) => ({ ...current, password: undefined })); }}
                aria-invalid={Boolean(fieldErrors.password)} aria-describedby={fieldErrors.password ? 'staff-password-error' : undefined} />
            </FormField>
            {message && <FormMessage title="Không thể tạo nhân viên" message={message} />}
            {confirmDiscard && <DiscardChangesPrompt onContinue={() => setConfirmDiscard(false)} onDiscard={discard} />}
            {isSubmitting && <LoadingStatus>Đang tạo nhân viên…</LoadingStatus>}
            <DialogFooter className="border-t border-line pt-4">
              <Button type="button" variant="outline" disabled={isSubmitting} onClick={requestClose}>Hủy</Button>
              <Button type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>{isSubmitting ? 'Đang tạo nhân viên…' : 'Tạo nhân viên'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <UnsavedNavigationDialog open={navigationGuard.pendingNavigation !== null} title="Tạo nhân viên" details="Tên, email hoặc mật khẩu ban đầu chưa được lưu." triggerRef={navigationGuard.triggerRef} fallbackFocusRef={nameFieldRef} onStay={navigationGuard.stay} onLeave={navigationGuard.leave} />
    </>
  );
}
