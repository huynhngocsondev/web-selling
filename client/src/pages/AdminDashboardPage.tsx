import { Link } from 'react-router';
import { ArrowUpRight, Boxes, PackageSearch, Tags, UsersRound } from 'lucide-react';

const shortcuts = [
  {
    to: '/admin/catalog/categories',
    label: 'Danh mục',
    description: 'Sắp xếp các nhóm sản phẩm đang có trên cửa hàng.',
    icon: <Tags aria-hidden="true" className="size-5" />,
  },
  {
    to: '/admin/catalog/products',
    label: 'Sản phẩm và SKU',
    description: 'Tìm sản phẩm, chỉnh thông tin và quản lý biến thể.',
    icon: <PackageSearch aria-hidden="true" className="size-5" />,
  },
  {
    to: '/admin/accounts',
    label: 'Tài khoản',
    description: 'Tạo nhân viên và quản lý khách hàng, nhân viên hiện có.',
    icon: <UsersRound aria-hidden="true" className="size-5" />,
  },
  {
    to: '/admin/inventory',
    label: 'Kho',
    description: 'Tra cứu số lượng theo SKU, lập phiếu và xem lịch sử kho.',
    icon: <Boxes aria-hidden="true" className="size-5" />,
  },
];

export default function AdminDashboardPage() {
  return (
    <section aria-labelledby="admin-dashboard-heading" className="max-w-5xl">
      <header className="border-b border-border pb-6">
        <h1 id="admin-dashboard-heading" className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Tổng quan quản trị</h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-secondary-text">Chọn một khu vực để tiếp tục công việc. Trang này chỉ liên kết tới chức năng đang có.</p>
      </header>
      <nav aria-label="Lối tắt quản trị" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shortcuts.map((shortcut) => (
          <Link key={shortcut.to} to={shortcut.to} className="group flex min-h-44 min-w-0 flex-col items-start border border-line bg-surface p-5 transition-colors hover:border-forest hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-6">
            <span className="grid size-11 shrink-0 place-items-center border border-line-accent text-forest">{shortcut.icon}</span>
            <span className="mt-4 min-w-0 flex-1">
              <span className="block text-base font-semibold text-ink group-hover:text-forest">{shortcut.label}</span>
              <span className="mt-1 block text-sm leading-6 text-secondary-text">{shortcut.description}</span>
            </span>
            <span className="mt-4 inline-flex min-h-11 items-center gap-2 border border-line-hover px-3 text-sm font-medium text-forest">Mở <ArrowUpRight aria-hidden="true" className="size-4" /></span>
          </Link>
        ))}
      </nav>
      <p className="mt-5 max-w-2xl text-sm leading-6 text-secondary-text">Chỉ số tổng hợp chưa thuộc khu vực này. Mọi chức năng chưa triển khai sẽ được bổ sung sau khi có phạm vi riêng.</p>
    </section>
  );
}
