import { useState, type FormEvent } from 'react';
import { AuthApiError, createStaffAccount } from '../api';
import { UserPlus } from 'lucide-react';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import PasswordInput from '../components/PasswordInput';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

export default function AdminStaffForm({ onCreated }: { onCreated: () => void }) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; displayName?: string; password?: string }>({});
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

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
      setEmail('');
      setDisplayName('');
      setPassword('');
      setMessage('Đã tạo tài khoản nhân viên. Hãy chuyển mật khẩu ban đầu cho nhân viên qua kênh riêng.');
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
    <section className="min-w-0 border-t border-border pt-[22px]" aria-labelledby="staff-form-title">
      <SectionHeading
        icon={<UserPlus size={18} />}
        titleId="staff-form-title"
        title="Tạo nhân viên"
        description="Tạo tài khoản và chuyển mật khẩu ban đầu riêng cho nhân viên."
      />
      <form className="grid gap-3.5" onSubmit={submit} noValidate aria-busy={isSubmitting}>
        <FormField id="staff-name" label="Tên hiển thị" error={fieldErrors.displayName}>
          <Input id="staff-name" value={displayName} autoComplete="name" disabled={isSubmitting}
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
        {message && <FormMessage
          variant={message.startsWith('Đã tạo') ? 'success' : 'error'}
          title={message.startsWith('Đã tạo') ? 'Đã tạo nhân viên' : 'Không thể tạo nhân viên'}
          message={message}
        />}
        {isSubmitting && <LoadingStatus>Đang tạo nhân viên…</LoadingStatus>}
        <Button type="submit" size="auth" disabled={isSubmitting}>
          {isSubmitting ? 'Đang tạo nhân viên…' : 'Tạo nhân viên'}
        </Button>
      </form>
    </section>
  );
}
