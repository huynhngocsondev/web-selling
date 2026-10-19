import { Link, Outlet } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import CatalogLayout from '../CatalogLayout';
import { CatalogLoading } from '../CatalogStates';

export default function AdminCatalogGate() {
  const { status, user } = useAuth();
  if (status === 'loading') return <CatalogLayout><CatalogLoading>Đang kiểm tra quyền quản trị…</CatalogLoading></CatalogLayout>;
  if (status !== 'signed-in' || user?.role !== 'ADMIN') {
    return (
      <CatalogLayout>
        <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
          <div role="alert" className="rounded-md border border-line-error bg-surface-error p-6">
            <h1 className="text-xl font-semibold">Không thể mở quản lý catalog</h1>
            <p className="mt-2 text-sm leading-6">Bạn cần đăng nhập bằng tài khoản ADMIN đang hoạt động.</p>
            <Link to="/" className="mt-4 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Đăng nhập</Link>
          </div>
        </main>
      </CatalogLayout>
    );
  }
  return <Outlet />;
}
