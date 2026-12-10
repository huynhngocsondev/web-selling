import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthProvider';
import LoginForm from './LoginForm';
import LoadingStatus from '../components/LoadingStatus';
import { getRoleLanding, getSafeReturnCandidate, sanitizeReturnTo } from '../routes/safeReturnTo';

export default function LoginRoute() {
  const { t } = useTranslation('auth');
  const { status, user, login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnCandidate = getSafeReturnCandidate(searchParams.get('returnTo'));

  if (status === 'loading') {
    return (
      <div className="grid min-h-40 place-items-center">
        <LoadingStatus>{t('login.checkingSession')}</LoadingStatus>
      </div>
    );
  }

  if (status === 'signed-in' && user) {
    return (
      <Navigate to={sanitizeReturnTo(returnCandidate, user.role) ?? getRoleLanding(user.role)} replace />
    );
  }

  const registerParams = new URLSearchParams();
  if (returnCandidate) registerParams.set('returnTo', returnCandidate);
  const registerPath = `/register${registerParams.size ? `?${registerParams.toString()}` : ''}`;

  return (
    <>
      <div className="auth-heading">
        <p className="auth-kicker">{t('login.kicker')}</p>
        <h1 id="auth-title">{t('login.title')}</h1>
        <p className="auth-description">{t('login.description')}</p>
      </div>
      <LoginForm onLogin={login} onNavigateRegister={() => navigate(registerPath)} />
      <Link
        to="/"
        className="mt-4 inline-flex min-h-11 items-center text-sm text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t('login.backToStore')}
      </Link>
    </>
  );
}
