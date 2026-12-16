import { useState, type FormEvent } from 'react';
import { Boxes, KeyRound, LogOut } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthProvider';
import { AuthApiError, changeAccountPassword } from '../api';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';
import FormField from '../components/FormField';
import LoadingStatus from '../components/LoadingStatus';
import PasswordInput from '../components/PasswordInput';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/ui/dialog';
import { resolveLocale } from '../lib/format';

export default function AccountPanel() {
  const { t } = useTranslation('account');
  const toast = useToast();
  const { user, logout } = useAuth();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [passwordValues, setPasswordValues] = useState({ current: '', next: '', confirmation: '' });
  const [passwordErrors, setPasswordErrors] = useState<Partial<Record<keyof typeof passwordValues, string>>>(
    {},
  );
  const [passwordError, setPasswordError] = useState('');
  const [passwordNotice, setPasswordNotice] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  if (!user) return null;

  async function submitLogout() {
    setIsLoggingOut(true);
    try {
      await logout();
    } catch (caught) {
      toast.error({
        title: t('panel.logoutErrorTitle'),
        message: caught instanceof Error ? caught.message : t('panel.logoutErrorFallback'),
      });
    } finally {
      setIsLoggingOut(false);
    }
  }

  function updatePassword(field: keyof typeof passwordValues, value: string) {
    setPasswordValues((current) => ({ ...current, [field]: value }));
    setPasswordErrors((current) => ({ ...current, [field]: undefined }));
    setPasswordError('');
    setPasswordNotice(false);
  }

  function closePasswordDialog(open: boolean) {
    if (isChangingPassword) return;
    setPasswordDialogOpen(open);
    if (!open) {
      setPasswordValues({ current: '', next: '', confirmation: '' });
      setPasswordErrors({});
      setPasswordError('');
    }
  }

  async function submitPasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError('');
    const fieldErrors: typeof passwordErrors = {};
    if (!passwordValues.current || new TextEncoder().encode(passwordValues.current).length > 1024) {
      fieldErrors.current = t('passwordDialog.currentPasswordError');
    }
    if (!passwordValues.next || new TextEncoder().encode(passwordValues.next).length > 1024) {
      fieldErrors.next = t('passwordDialog.newPasswordError');
    }
    if (!passwordValues.confirmation || passwordValues.confirmation !== passwordValues.next) {
      fieldErrors.confirmation = t('passwordDialog.confirmPasswordError');
    }
    setPasswordErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;

    setIsChangingPassword(true);
    try {
      await changeAccountPassword({
        currentPassword: passwordValues.current,
        newPassword: passwordValues.next,
      });
      setPasswordValues({ current: '', next: '', confirmation: '' });
      setPasswordErrors({});
      setPasswordDialogOpen(false);
      setPasswordNotice(true);
      toast.success({ title: t('passwordDialog.successTitle'), message: t('passwordDialog.successMessage') });
    } catch (caught) {
      setPasswordError(caught instanceof Error ? caught.message : t('passwordDialog.submitErrorFallback'));
      if (caught instanceof AuthApiError && caught.status === 429) {
        setPasswordError(
          caught.retryAfter
            ? t('passwordDialog.rateLimited', { seconds: caught.retryAfter })
            : t('passwordDialog.rateLimitedNoRetry'),
        );
      }
    } finally {
      setIsChangingPassword(false);
    }
  }

  const roleLabel = t(`roles.${user.role}` as never);

  return (
    <Dialog open={passwordDialogOpen} onOpenChange={closePasswordDialog}>
      <section
        className="min-w-0 border border-line bg-surface p-5 sm:p-6"
        aria-labelledby="account-profile-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="grid size-14 shrink-0 place-items-center rounded-full border border-line-accent bg-surface-muted text-xl font-semibold text-forest"
              aria-hidden="true"
            >
              {user.displayName.slice(0, 1).toLocaleUpperCase(resolveLocale())}
            </span>
            <div className="min-w-0">
              <h2 id="account-profile-heading" className="m-0 text-lg font-semibold text-ink">
                {t('panel.profileHeading')}
              </h2>
              <p className="mt-1 break-words text-sm text-secondary-text">{user.displayName}</p>
            </div>
          </div>
          <Button
            className="min-h-11 shrink-0"
            type="button"
            variant="outline"
            onClick={() => void submitLogout()}
            disabled={isLoggingOut}
          >
            <LogOut aria-hidden="true" className="size-4" />
            {isLoggingOut ? t('panel.loggingOut') : t('panel.logout')}
          </Button>
        </div>
        <dl className="my-5 grid gap-4 border-y border-line py-4">
          <div className="min-w-0">
            <dt className="text-xs font-medium text-secondary-text">{t('panel.email')}</dt>
            <dd className="m-0 mt-1 break-all text-sm font-medium text-ink">{user.email}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-xs font-medium text-secondary-text">{t('panel.role')}</dt>
            <dd className="m-0 inline-flex min-h-7 items-center rounded-full bg-surface-muted px-2.5 py-1 text-xs font-semibold text-ink">
              {roleLabel}
            </dd>
          </div>
        </dl>
        <div className="flex flex-col items-start justify-between gap-3 border-b border-line pb-5 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <h3 className="m-0 text-sm font-semibold text-ink">{t('panel.passwordHeading')}</h3>
            <p className="mb-0 mt-1 text-sm leading-6 text-secondary-text">
              {t('panel.passwordDescription')}
            </p>
          </div>
          <DialogTrigger asChild>
            <Button type="button" variant="outline">
              <KeyRound aria-hidden="true" className="size-4" />
              {t('panel.changePassword')}
            </Button>
          </DialogTrigger>
        </div>
        {passwordNotice && (
          <div className="mt-4 border-b border-line pb-5">
            <FormMessage
              variant="info"
              title={t('panel.passwordUpdatedTitle')}
              message={t('panel.passwordUpdatedNotice')}
            />
          </div>
        )}
        {user.role === 'STAFF' && (
          <Link
            to="/staff/inventory"
            className="mb-4 inline-flex min-h-11 items-center gap-2 border border-line-hover bg-surface px-4 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:border-forest hover:bg-surface-muted hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Boxes aria-hidden="true" className="size-4" />
            {t('panel.manageInventory')}
          </Link>
        )}
        <DialogContent
          className="w-[min(34rem,calc(100vw-2rem))] gap-5 p-5 sm:p-6"
          onEscapeKeyDown={(event) => {
            if (isChangingPassword) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (isChangingPassword) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('passwordDialog.title')}</DialogTitle>
            <DialogDescription>{t('passwordDialog.description')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => void submitPasswordChange(event)}
            noValidate
            aria-busy={isChangingPassword}
          >
            <FormField
              id="account-current-password"
              label={t('passwordDialog.currentPassword')}
              error={passwordErrors.current}
            >
              <PasswordInput
                id="account-current-password"
                name="currentPassword"
                autoComplete="current-password"
                value={passwordValues.current}
                onChange={(event) => updatePassword('current', event.target.value)}
                aria-invalid={Boolean(passwordErrors.current)}
                aria-describedby={passwordErrors.current ? 'account-current-password-error' : undefined}
                disabled={isChangingPassword}
                required
              />
            </FormField>
            <FormField
              id="account-new-password"
              label={t('passwordDialog.newPassword')}
              error={passwordErrors.next}
            >
              <PasswordInput
                id="account-new-password"
                name="newPassword"
                autoComplete="new-password"
                value={passwordValues.next}
                onChange={(event) => updatePassword('next', event.target.value)}
                aria-invalid={Boolean(passwordErrors.next)}
                aria-describedby={passwordErrors.next ? 'account-new-password-error' : undefined}
                disabled={isChangingPassword}
                required
              />
            </FormField>
            <FormField
              id="account-confirm-password"
              label={t('passwordDialog.confirmPassword')}
              error={passwordErrors.confirmation}
            >
              <PasswordInput
                id="account-confirm-password"
                name="confirmPassword"
                autoComplete="new-password"
                value={passwordValues.confirmation}
                onChange={(event) => updatePassword('confirmation', event.target.value)}
                aria-invalid={Boolean(passwordErrors.confirmation)}
                aria-describedby={passwordErrors.confirmation ? 'account-confirm-password-error' : undefined}
                disabled={isChangingPassword}
                required
              />
            </FormField>
            {passwordError && (
              <FormMessage title={t('passwordDialog.submitErrorTitle')} message={passwordError} />
            )}
            {isChangingPassword && <LoadingStatus>{t('passwordDialog.updating')}</LoadingStatus>}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => closePasswordDialog(false)}
                disabled={isChangingPassword}
              >
                {t('passwordDialog.later')}
              </Button>
              <Button type="submit" disabled={isChangingPassword}>
                {isChangingPassword ? t('passwordDialog.saving') : t('passwordDialog.submit')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </section>
    </Dialog>
  );
}
