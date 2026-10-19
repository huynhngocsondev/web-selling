import { useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { createLoginRedirect } from './safeReturnTo';
import ServiceAlert from '../components/ServiceAlert';

export function AuthRoutePending() {
  return (
    <div className="mx-auto max-w-screen-xl px-4 py-12 sm:px-6 lg:px-8">
      <p className="text-sm text-secondary-text" role="status" aria-live="polite">Đang kiểm tra phiên đăng nhập…</p>
    </div>
  );
}

export function AuthRouteUnavailable({ message }: { message: string }) {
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
      <ServiceAlert message={message || 'Chưa tải được trạng thái đăng nhập. Vui lòng thử lại.'} onRetry={() => void retry()} retrying={retrying} />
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
