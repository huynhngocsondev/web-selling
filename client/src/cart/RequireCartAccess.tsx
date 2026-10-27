import { Navigate, Outlet } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AuthRoutePending, AuthRouteUnavailable } from '../routes/RequireAuth';
import ForbiddenPage from '../routes/ForbiddenPage';

export default function RequireCartAccess() {
  const { status, user, message } = useAuth();
  if (status === 'loading') return <AuthRoutePending />;
  if (status === 'error') return <AuthRouteUnavailable message={message} />;
  if (status === 'signed-in' && user?.role === 'ADMIN') return <Navigate to="/admin" replace />;
  if (status === 'signed-in' && user?.role !== 'CUSTOMER') return <ForbiddenPage returnTo="/account" />;
  return <Outlet />;
}
