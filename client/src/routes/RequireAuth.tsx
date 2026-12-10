import { useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { createLoginRedirect } from './safeReturnTo';
import ServiceAlert from '../components/ServiceAlert';

export function AuthRoutePending() {
  const { t } = useTranslation('account');
  return (
    <div className="mx-auto max-w-screen-xl px-4 py-12 sm:px-6 lg:px-8">
      <p className="text-sm text-secondary-text" role="status" aria-live="polite">
        {t('routeAuth.checkingSession')}
      </p>
    </div>
  );
}

export function AuthRouteUnavailable({ message }: { message: string }) {
  const { t } = useTranslation('account');
  const { refreshCurrentAccount } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const retry = async () => {
    setRetrying(true);
    try {
      await refreshCurrentAccount();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="mx-auto max-w-screen-xl px-4 py-8 sm:px-6 lg:px-8">
      <ServiceAlert
        message={message || t('routeAuth.unavailableFallback')}
        onRetry={() => void retry()}
        retrying={retrying}
      />
    </div>
  );
}

export default function RequireAuth({ children }: { children?: ReactNode }) {
  const { status, user, message } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <AuthRoutePending />;
  if (status === 'error') return <AuthRouteUnavailable message={message} />;
  if (status !== 'signed-in' || !user) {
    const requested = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={createLoginRedirect(requested)} replace />;
  }

  return children ?? <Outlet />;
}
