import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AuthRoutePending, AuthRouteUnavailable } from './RequireAuth';
import { createLoginRedirect, getRoleLanding, type AppRole } from './safeReturnTo';
import ForbiddenPage from './ForbiddenPage';

export default function RequireRole({ roles, children }: { roles: AppRole[]; children?: ReactNode }) {
  const { status, user, message } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <AuthRoutePending />;
  if (status === 'error') return <AuthRouteUnavailable message={message} />;
  if (status !== 'signed-in' || !user) {
    const requested = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={createLoginRedirect(requested)} replace />;
  }

  if (!roles.includes(user.role)) {
    const allowedLanding = getRoleLanding(user.role);
    return <ForbiddenPage returnTo={allowedLanding} />;
  }

  return children ?? <Outlet />;
}
