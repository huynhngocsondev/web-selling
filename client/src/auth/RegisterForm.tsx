import { useState, type FormEvent } from 'react';
import { AuthApiError } from '../api';
import PasswordInput from '../components/PasswordInput';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

interface RegisterValues {
  email: string;
  displayName: string;
  password: string;
  confirmation: string;
}

interface RegisterFormProps {
  onRegister: (input: { email: string; displayName: string; password: string }) => Promise<void>;
  onNavigateLogin: () => void;
}

export default function RegisterForm({ onRegister, onNavigateLogin }: RegisterFormProps) {
  const toast = useToast();
  const [values, setValues] = useState<RegisterValues>({
    email: '',
    displayName: '',
    password: '',
    confirmation: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof RegisterValues, string>>>({});
  const [rateLimitMessage, setRateLimitMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);

  function update(field: keyof RegisterValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
    setRateLimitMessage('');
  }

  function validate(): boolean {
    const errors: typeof fieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      errors.email = 'Nhập địa chỉ email hợp lệ.';
    }
    if (!values.displayName.trim() || values.displayName.trim().length > 100 || /[\u0000-\u001F\u007F]/.test(values.displayName)) {
      errors.displayName = 'Tên cần có từ 1 đến 100 ký tự.';
    }
    if (!values.password || new TextEncoder().encode(values.password).length > 1024) {
      errors.password = 'Nhập mật khẩu trong giới hạn cho phép.';
    }
    if (values.confirmation !== values.password) {
      errors.confirmation = 'Mật khẩu xác nhận chưa khớp.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validate()) return;

    setRateLimitMessage('');
    setIsSubmitting(true);
    try {
      await onRegister({
        email: values.email.trim(),
        displayName: values.displayName.trim(),
        password: values.password,
      });
      toast.success('Tài khoản đã được tạo', 'Đăng nhập để tiếp tục mua sắm.');
      setSuccess(true);
      setValues({ email: '', displayName: '', password: '', confirmation: '' });
    } catch (error) {
      if (error instanceof AuthApiError && error.code === 'EMAIL_ALREADY_EXISTS') {
        setFieldErrors((current) => ({ ...current, email: 'Email này đã được đăng ký.' }));
      } else if (error instanceof AuthApiError && error.status === 429) {
        setRateLimitMessage(error.retryAfter
          ? `Bạn thao tác quá nhiều. Hãy thử lại sau ${error.retryAfter} giây.`
          : 'Bạn thao tác quá nhiều. Vui lòng thử lại sau.');
      } else {
        toast.error({ title: 'Không thể tạo tài khoản', message: error instanceof Error
          ? error.message
          : 'Chưa kết nối được. Kiểm tra kết nối rồi thử lại.' });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  if (success) {
    return (
      <section className="flex flex-col items-start gap-4">
        <p className="text-sm leading-6 text-secondary-text">Tài khoản của bạn đã sẵn sàng. Đăng nhập để tiếp tục mua sắm.</p>
        <Button type="button" size="auth" onClick={onNavigateLogin}>
          Đến trang đăng nhập
        </Button>
      </section>
    );
  }

  return (
    <form className="flex flex-col gap-3.5" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField id="register-name" label="Tên hiển thị" error={fieldErrors.displayName}>
        <Input
          id="register-name"
          name="displayName"
          autoComplete="name"
          value={values.displayName}
          onChange={(event) => update('displayName', event.target.value)}
          aria-invalid={Boolean(fieldErrors.displayName)}
          aria-describedby={fieldErrors.displayName ? 'register-name-error' : undefined}
          disabled={isSubmitting}
          required
        />
      </FormField>

      <FormField id="register-email" label="Email" error={fieldErrors.email}>
        <Input
          id="register-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={values.email}
          onChange={(event) => update('email', event.target.value)}
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
          disabled={isSubmitting}
          required
        />
      </FormField>

      <FormField id="register-password" label="Mật khẩu" error={fieldErrors.password}>
        <PasswordInput
          id="register-password"
          name="password"
          autoComplete="new-password"
          value={values.password}
          onChange={(event) => update('password', event.target.value)}
          aria-invalid={Boolean(fieldErrors.password)}
          aria-describedby={fieldErrors.password ? 'register-password-error' : undefined}
          disabled={isSubmitting}
          required
        />
      </FormField>

      <FormField id="register-confirmation" label="Nhập lại mật khẩu" error={fieldErrors.confirmation}>
        <PasswordInput
          id="register-confirmation"
          name="confirmation"
          autoComplete="new-password"
          value={values.confirmation}
          onChange={(event) => update('confirmation', event.target.value)}
          aria-invalid={Boolean(fieldErrors.confirmation)}
          aria-describedby={fieldErrors.confirmation ? 'register-confirmation-error' : undefined}
          disabled={isSubmitting}
          required
        />
      </FormField>

      {rateLimitMessage && <FormMessage title="Không thể tạo tài khoản" message={rateLimitMessage} />}
      {isSubmitting && <LoadingStatus>Đang tạo tài khoản…</LoadingStatus>}
      <Button type="submit" size="auth" disabled={isSubmitting}>
        {isSubmitting ? 'Đang tạo tài khoản…' : 'Tạo tài khoản'}
      </Button>
      <p className="mt-0.5 text-center text-sm text-secondary-text">
        Đã có tài khoản?{' '}
        <Button type="button" variant="link" size="authLink" onClick={onNavigateLogin} disabled={isSubmitting}>
          Đăng nhập
        </Button>
      </p>
    </form>
  );
}
