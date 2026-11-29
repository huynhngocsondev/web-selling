import { useState } from 'react';
import { Armchair, LogOut, Menu } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/ui/button';
import FormMessage from '../components/FormMessage';
import { adminNavigation } from './admin-navigation';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/ui/dialog';

function routeBreadcrumbs(pathname: string): Array<{ label: string; to?: string }> {
  if (pathname === '/admin') return [{ label: 'Tổng quan' }];
  if (pathname === '/admin/accounts') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Tài khoản' }];
  if (pathname === '/admin/shipping') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Vận chuyển' }];
  if (pathname === '/admin/orders') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Đơn hàng' }];
  if (/^\/admin\/orders\/[^/]+$/.test(pathname)) return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Đơn hàng', to: '/admin/orders' }, { label: 'Chi tiết đơn' }];
  if (pathname === '/admin/payments') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Thanh toán' }];
  if (/^\/admin\/payments\/[^/]+$/.test(pathname)) return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Thanh toán', to: '/admin/payments' }, { label: 'Chi tiết thanh toán' }];
  if (pathname === '/admin/refunds') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Trả hàng và hoàn tiền' }];
  if (/^\/admin\/refunds\/returns\/[^/]+$/.test(pathname)) return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Trả hàng và hoàn tiền', to: '/admin/refunds' }, { label: 'Chi tiết yêu cầu' }];
  if (/^\/admin\/refunds\/orphan-obligations\/[^/]+$/.test(pathname)) return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Trả hàng và hoàn tiền', to: '/admin/refunds' }, { label: 'Nghĩa vụ thiếu liên kết' }];
  if (/^\/admin\/refunds\/[^/]+$/.test(pathname)) return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Trả hàng và hoàn tiền', to: '/admin/refunds' }, { label: 'Chi tiết hồ sơ hoàn' }];
  if (pathname === '/admin/catalog/categories') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Danh mục' }];
  if (pathname === '/admin/catalog/products') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Sản phẩm' }];
  if (pathname === '/admin/inventory') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho' }];
  if (pathname === '/admin/inventory/costs') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Giá vốn tồn kho' }];
  if (pathname === '/admin/inventory/in-transit') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Hàng đang đối chiếu' }];
  if (pathname === '/admin/reports/business') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Báo cáo kinh doanh' }];
  if (pathname === '/admin/inventory/returns') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Hàng trả' }];
  if (pathname === '/admin/inventory/movements') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Lịch sử kho' }];
  if (pathname === '/admin/inventory/opening') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Tồn đầu kỳ' }];
  if (pathname === '/admin/inventory/receipts') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Phiếu nhập' }];
  if (pathname === '/admin/inventory/receipts/new') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Phiếu nhập', to: '/admin/inventory/receipts' }, { label: 'Tạo phiếu' }];
  if (/^\/admin\/inventory\/receipts\/[^/]+$/.test(pathname)) return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Phiếu nhập', to: '/admin/inventory/receipts' }, { label: 'Chi tiết phiếu' }];
  if (pathname === '/admin/inventory/issues') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Phiếu xuất' }];
  if (pathname === '/admin/inventory/issues/new') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Phiếu xuất', to: '/admin/inventory/issues' }, { label: 'Tạo phiếu' }];
  if (/^\/admin\/inventory\/issues\/[^/]+$/.test(pathname)) return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Phiếu xuất', to: '/admin/inventory/issues' }, { label: 'Chi tiết phiếu' }];
  if (pathname === '/admin/inventory/adjustments') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Kho', to: '/admin/inventory' }, { label: 'Điều chỉnh và đảo' }];
  if (pathname === '/admin/catalog/products/new') return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Sản phẩm', to: '/admin/catalog/products' }, { label: 'Tạo sản phẩm' }];
  if (/^\/admin\/catalog\/products\/[^/]+$/.test(pathname)) return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Sản phẩm', to: '/admin/catalog/products' }, { label: 'Sửa sản phẩm' }];
  return [{ label: 'Tổng quan', to: '/admin' }, { label: 'Trang quản trị' }];
}

function NavigationItems({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const location = useLocation();

  return (
    <nav aria-label={mobile ? 'Menu quản trị trên thiết bị di động' : 'Điều hướng quản trị'} className="grid gap-1">
      {adminNavigation.map((item) => {
        const link = (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            aria-current={!adminNavigation.some((other) => other !== item && other.to !== '/admin' && (other.to === location.pathname || location.pathname.startsWith(`${other.to}/`))) && (location.pathname === item.to || (item.to === '/admin/catalog/products' && location.pathname.startsWith('/admin/catalog/products')) || (item.to === '/admin/inventory' && location.pathname.startsWith('/admin/inventory')) || (item.to === '/admin/orders' && location.pathname.startsWith('/admin/orders')) || (item.to === '/admin/payments' && location.pathname.startsWith('/admin/payments')) || (item.to === '/admin/refunds' && location.pathname.startsWith('/admin/refunds'))) ? 'page' : undefined}
            onClick={onNavigate}
            className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-sm px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActive || (item.to === '/admin/catalog/products' && location.pathname.startsWith('/admin/catalog/products')) || (item.to === '/admin/inventory' && location.pathname.startsWith('/admin/inventory')) || (item.to === '/admin/orders' && location.pathname.startsWith('/admin/orders')) || (item.to === '/admin/payments' && location.pathname.startsWith('/admin/payments')) || (item.to === '/admin/refunds' && location.pathname.startsWith('/admin/refunds')) ? 'bg-surface-muted font-semibold text-forest' : 'text-ink hover:bg-surface-muted'}`}
          >
            <item.icon aria-hidden="true" className="size-5" />
            <span>{item.label}</span>
          </NavLink>
        );
        return mobile ? <DialogClose asChild key={item.to}>{link}</DialogClose> : link;
      })}
    </nav>
  );
}

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const breadcrumbs = routeBreadcrumbs(location.pathname);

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
    <div className="admin-workspace min-h-screen bg-background text-foreground lg:flex">
      {user?.role === 'ADMIN' && (
        <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-surface lg:flex">
          <Link to="/admin" aria-label="Nội thất — tổng quan quản trị" className="flex min-h-16 items-center gap-3 border-b border-border px-6 font-semibold text-forest focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-ring">
            <Armchair aria-hidden="true" className="size-5" strokeWidth={1.6} />
            <span>Nội thất</span>
          </Link>
          <p className="px-6 pb-2 pt-6 text-xs font-medium text-secondary-text">KHU QUẢN TRỊ</p>
          <div className="px-3"><NavigationItems /></div>
        </aside>
      )}

      <div className="min-w-0 flex-1">
        <header className="border-b border-border bg-surface">
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              {user?.role === 'ADMIN' && (
                <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
                  <DialogTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="min-h-11 min-w-11 shrink-0 lg:hidden"
                      aria-label="Mở menu quản trị"
                      title="Mở menu quản trị"
                      aria-expanded={menuOpen}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setMenuOpen(true);
                        }
                      }}
                    >
                      <Menu aria-hidden="true" />
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="inset-y-0 left-0 top-0 h-dvh max-h-dvh w-[min(22rem,calc(100vw-1rem))] translate-x-0 translate-y-0 gap-5 overflow-y-auto rounded-none border-y-0 border-l-0 p-5 sm:w-80 lg:hidden">
                    <DialogHeader className="flex flex-row items-start justify-between gap-3 text-left">
                      <div className="grid gap-1.5">
                        <DialogTitle>Menu quản trị</DialogTitle>
                        <DialogDescription>Chọn khu vực cần quản lý.</DialogDescription>
                      </div>
                      <DialogClose asChild>
                        <Button type="button" variant="outline" size="icon" className="min-h-11 min-w-11 shrink-0" aria-label="Đóng menu quản trị" title="Đóng menu quản trị">×</Button>
                      </DialogClose>
                    </DialogHeader>
                    <NavigationItems mobile onNavigate={() => setMenuOpen(false)} />
                  </DialogContent>
                </Dialog>
              )}
              <div className="min-w-0">
                <nav aria-label="Đường dẫn" className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                  {breadcrumbs.map((item, index) => (
                    <span key={`${item.label}-${index}`} className="flex min-w-0 items-center gap-2">
                      {index > 0 && <span aria-hidden="true" className="text-line-hover">/</span>}
                      {item.to ? <Link to={item.to} className="truncate text-secondary-text underline decoration-line-accent underline-offset-4 hover:text-forest hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{item.label}</Link> : <span aria-current="page" className="truncate font-semibold text-ink">{item.label}</span>}
                    </span>
                  ))}
                </nav>
                <p className="mt-1 max-w-[38vw] truncate text-xs text-secondary-text sm:max-w-[32rem]">{user ? `${user.displayName} · ${user.email}` : 'Khu quản trị'}</p>
              </div>
            </div>
            <Button type="button" variant="ghost" disabled={loggingOut} onClick={() => void signOut()} className="min-h-11 shrink-0 gap-2 px-2 text-sm font-medium text-forest hover:bg-surface-muted sm:px-3">
              <LogOut aria-hidden="true" className="size-4" />
              <span>{loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}</span>
            </Button>
          </div>
          {logoutError && (
            <FormMessage
              title="Chưa đăng xuất được."
              message={logoutError}
              className="mx-4 my-3 sm:mx-6 lg:mx-8"
              action={<Button type="button" variant="outline" size="sm" onClick={() => void signOut()} disabled={loggingOut} className="min-h-11 shrink-0">Thử lại</Button>}
            />
          )}
        </header>

        <main className="min-w-0 px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
          <div className="mx-auto w-full max-w-screen-2xl"><Outlet /></div>
        </main>
      </div>
    </div>
  );
}
