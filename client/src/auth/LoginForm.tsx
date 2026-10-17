import { useState, type FormEvent } from 'react';
import { AuthApiError } from '../api';
import PasswordInput from '../components/PasswordInput';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

interface LoginFormProps {
  onLogin: (input: { email: string; password: string }) => Promise<void>;
  onNavigateRegister: () => void;
}

export default function LoginForm({ onLogin, onNavigateRegister }: LoginFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [message, setMessage] = useState('');
  const [messageCode, setMessageCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setMessageCode('');
    const normalizedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEmailError('Nhập địa chỉ email hợp lệ.');
      return;
    }
    setEmailError('');
    if (!password || new TextEncoder().encode(password).length > 1024) {
      setMessage('Vui lòng kiểm tra lại email và mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onLogin({ email: normalizedEmail, password });
      setPassword('');
    } catch (error) {
      if (error instanceof AuthApiError && error.status === 429) {
        setMessageCode('RATE_LIMITED');
        setMessage(error.retryAfter
          ? `Bạn thao tác quá nhiều. Hãy thử lại sau ${error.retryAfter} giây.`
          : 'Bạn thao tác quá nhiều. Vui lòng thử lại sau.');
      } else if (error instanceof AuthApiError && error.status === 401) {
        setMessageCode('INVALID_CREDENTIALS');
        setMessage('Email hoặc mật khẩu không đúng.');
      } else {
        setMessageCode(error instanceof AuthApiError ? error.code ?? 'AUTH_ERROR' : 'AUTH_ERROR');
        setMessage(error instanceof Error
          ? error.message
          : 'Chưa kết nối được. Kiểm tra kết nối rồi thử lại.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField id="login-email" label="Email" error={emailError}>
        <Input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(event) => { setEmail(event.target.value); setEmailError(''); }}
          aria-invalid={Boolean(emailError)}
          aria-describedby={emailError ? 'login-email-error' : undefined}
          disabled={isSubmitting}
          required
        />
      </FormField>

      <FormField id="login-password" label="Mật khẩu">
        <PasswordInput
          id="login-password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => { setPassword(event.target.value); setMessage(''); }}
          disabled={isSubmitting}
          required
        />
      </FormField>

      {message && <FormMessage title={messageCode === 'INVALID_CREDENTIALS' ? 'Thông tin đăng nhập chưa đúng' : 'Đăng nhập chưa hoàn tất'} message={message} />}
      {isSubmitting && <LoadingStatus>Đang đăng nhập…</LoadingStatus>}
      <Button type="submit" size="auth" disabled={isSubmitting}>
        {isSubmitting ? 'Đang đăng nhập…' : 'Đăng nhập'}
      </Button>
      <p className="mt-0.5 text-center text-sm text-secondary-text">
        Chưa có tài khoản?{' '}
        <Button type="button" variant="link" size="authLink" onClick={onNavigateRegister} disabled={isSubmitting}>
          Tạo tài khoản
        </Button>
      </p>
    </form>
  );
}
