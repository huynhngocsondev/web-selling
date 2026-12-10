import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AuthRoutePending, AuthRouteUnavailable } from './RequireAuth';
import { getRoleLanding, getSafeReturnCandidate, sanitizeReturnTo } from './safeReturnTo';

export default function RequireGuest() {
  const { status, user, message } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <AuthRoutePending />;
  if (status === 'error') return <AuthRouteUnavailable message={message} />;
  if (status === 'signed-in' && user) {
    const returnCandidate = getSafeReturnCandidate(new URLSearchParams(location.search).get('returnTo'));
    return (
      <Navigate to={sanitizeReturnTo(returnCandidate, user.role) ?? getRoleLanding(user.role)} replace />
    );
  }

  return <Outlet />;
}
