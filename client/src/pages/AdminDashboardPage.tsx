import { Link } from 'react-router';
import { ArrowUpRight } from 'lucide-react';
import SectionHeading from '../components/SectionHeading';
import { adminOverview, adminSections } from '../layouts/admin-navigation';

export default function AdminDashboardPage() {
  return (
    <section aria-labelledby="admin-dashboard-heading" className="max-w-5xl">
      <header className="border-b border-border pb-6">
        <SectionHeading level="h1" icon={<adminOverview.icon className="size-4" />} titleId="admin-dashboard-heading" title="Tổng quan quản trị" description="Chọn một khu vực để tiếp tục công việc. Trang này chỉ liên kết tới chức năng đang có." className="mb-0" />
      </header>
      <nav aria-label="Lối tắt quản trị" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {adminSections.map((shortcut) => (
          <Link key={shortcut.to} to={shortcut.to} className="group flex min-h-44 min-w-0 flex-col items-start border border-line bg-surface p-5 transition-colors hover:border-forest hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-6">
            <span className="grid size-11 shrink-0 place-items-center border border-line-accent text-forest"><shortcut.icon aria-hidden="true" className="size-5" /></span>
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
