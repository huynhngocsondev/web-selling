import { useState } from 'react';
import { ArrowLeft, Boxes, History, LogOut, PackageCheck, PackageMinus, PackagePlus } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';

const navigation = [
  { to: '/staff/inventory', label: 'Tồn kho', icon: <Boxes aria-hidden="true" className="size-4" />, end: true },
  { to: '/staff/inventory/receipts', label: 'Phiếu nhập', icon: <PackagePlus aria-hidden="true" className="size-4" /> },
  { to: '/staff/inventory/returns', label: 'Hàng trả', icon: <PackageCheck aria-hidden="true" className="size-4" /> },
  { to: '/staff/inventory/issues', label: 'Phiếu xuất', icon: <PackageMinus aria-hidden="true" className="size-4" /> },
  { to: '/staff/inventory/movements', label: 'Lịch sử', icon: <History aria-hidden="true" className="size-4" /> },
];

export default function StaffInventoryLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  async function signOut() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError('');
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : 'Chưa đăng xuất được. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="min-w-0">
            <Link to="/staff/inventory" className="inline-flex min-h-11 items-center gap-2 rounded-sm font-semibold text-forest underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <Boxes aria-hidden="true" className="size-5" />
              <span>Quản lý kho</span>
            </Link>
            <p className="mt-1 max-w-full truncate text-sm text-secondary-text">{user?.displayName} · Nhân viên kho</p>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/account" className="inline-flex min-h-11 items-center gap-2 rounded-sm px-3 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <ArrowLeft aria-hidden="true" className="size-4" />
              <span>Tài khoản</span>
            </Link>
            <Button type="button" variant="outline" disabled={loggingOut} onClick={() => void signOut()}>
              <LogOut aria-hidden="true" className="size-4" />
              {loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
            </Button>
          </div>
        </div>
        <nav aria-label="Điều hướng kho nhân viên" className="mx-auto max-w-screen-2xl px-4 pb-3 sm:px-6 lg:px-8">
          <ul className="flex flex-wrap items-center gap-1 border-t border-border pt-2">
            {navigation.map((item) => (
              <li key={item.label}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  aria-current={location.pathname === item.to || (item.to.endsWith('receipts') && location.pathname.startsWith('/staff/inventory/receipts')) ? 'page' : undefined}
                  className={({ isActive }) => `inline-flex min-h-11 items-center gap-2 rounded-sm px-3 text-sm underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActive ? 'bg-surface-muted font-semibold text-forest decoration-forest' : 'text-secondary-text hover:bg-surface-muted hover:text-ink'}`}
                >
                  {item.icon}<span>{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {logoutError && <FormMessage title="Chưa đăng xuất được" message={logoutError} className="mx-4 mb-3 sm:mx-6 lg:mx-8" action={<Button type="button" variant="outline" onClick={() => void signOut()} disabled={loggingOut}>Thử lại</Button>} />}
      </header>
      <main className="mx-auto min-w-0 max-w-screen-2xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}
