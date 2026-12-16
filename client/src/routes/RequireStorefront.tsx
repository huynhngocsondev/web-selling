import { Navigate, Outlet } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { AuthRoutePending, AuthRouteUnavailable } from './RequireAuth';

export default function RequireStorefront() {
  const { status, user, message } = useAuth();

  if (status === 'loading') return <AuthRoutePending />;
  if (status === 'error') return <AuthRouteUnavailable message={message} />;
  if (status === 'signed-in' && user?.role === 'ADMIN') {
    return <Navigate to="/admin" replace state={{ storefrontDenied: true }} />;
  }

  return <Outlet />;
}
