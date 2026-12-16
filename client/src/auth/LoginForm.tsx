import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation('auth');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [message, setMessage] = useState('');
  const [messageCode, setMessageCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setMessageCode('');
    const normalizedEmail = email.trim();
    const invalidEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
    const invalidPassword = !password || new TextEncoder().encode(password).length > 1024;
    setEmailError(invalidEmail ? t('login.emailInvalid') : '');
    setPasswordError(invalidPassword ? t('login.passwordInvalid') : '');
    if (invalidEmail || invalidPassword) return;

    setIsSubmitting(true);
    try {
      await onLogin({ email: normalizedEmail, password });
      setPassword('');
    } catch (error) {
      if (error instanceof AuthApiError && error.status === 429) {
        setMessageCode('RATE_LIMITED');
        setMessage(
          error.retryAfter
            ? t('login.rateLimited', { seconds: error.retryAfter })
            : t('login.rateLimitedNoRetry'),
        );
      } else if (error instanceof AuthApiError && error.status === 401) {
        setMessageCode('INVALID_CREDENTIALS');
        setMessage(t('login.invalidCredentials'));
      } else {
        setMessageCode(error instanceof AuthApiError ? (error.code ?? 'AUTH_ERROR') : 'AUTH_ERROR');
        setMessage(error instanceof Error ? error.message : t('login.connectError'));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate aria-busy={isSubmitting}>
      <FormField id="login-email" label={t('login.email')} error={emailError}>
        <Input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setEmailError('');
          }}
          aria-invalid={Boolean(emailError)}
          aria-describedby={emailError ? 'login-email-error' : undefined}
          disabled={isSubmitting}
          required
        />
      </FormField>

      <FormField id="login-password" label={t('login.password')} error={passwordError}>
        <PasswordInput
          id="login-password"
          name="password"
          autoComplete="current-password"
          value={password}
          aria-invalid={Boolean(passwordError)}
          aria-describedby={passwordError ? 'login-password-error' : undefined}
          onChange={(event) => {
            setPassword(event.target.value);
            setPasswordError('');
            setMessage('');
          }}
          disabled={isSubmitting}
          required
        />
      </FormField>

      {message && (
        <FormMessage
          title={messageCode === 'INVALID_CREDENTIALS' ? t('login.invalidTitle') : t('login.failedTitle')}
          message={message}
        />
      )}
      {isSubmitting && <LoadingStatus>{t('login.submitting')}</LoadingStatus>}
      <Button type="submit" size="auth" disabled={isSubmitting}>
        {isSubmitting ? t('login.submitting') : t('login.submit')}
      </Button>
      <p className="mt-0.5 text-center text-sm text-secondary-text">
        {t('login.noAccount')}{' '}
        <Button
          type="button"
          variant="link"
          size="authLink"
          onClick={onNavigateRegister}
          disabled={isSubmitting}
        >
          {t('login.createAccount')}
        </Button>
      </p>
    </form>
  );
}
