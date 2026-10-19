import { Outlet } from 'react-router';

// Route grouping only. RequireAuth/RequireRole in App and backend middleware own access control.
export default function AdminCatalogGate() {
  return <Outlet />;
}
