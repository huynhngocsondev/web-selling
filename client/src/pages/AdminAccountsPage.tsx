import { useState } from 'react';
import AdminAccountsPanel from '../auth/AdminAccountsPanel';
import AdminStaffForm from '../auth/AdminStaffForm';

export default function AdminAccountsPage() {
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <section aria-labelledby="admin-accounts-heading" className="mx-auto max-w-screen-2xl">
      <header className="border-b border-border pb-5">
        <h1 id="admin-accounts-heading" className="text-3xl font-semibold tracking-tight text-ink">Tài khoản khách hàng và nhân viên</h1>
        <p className="mt-2 text-sm leading-6 text-secondary-text">Quản lý CUSTOMER và STAFF hiện có. Quyền quản trị vẫn chỉ dành cho ADMIN.</p>
      </header>
      <div className="mt-7 grid min-w-0 gap-6 2xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]">
        <div className="min-w-0 border border-border bg-surface p-4 sm:p-6">
          <AdminStaffForm onCreated={() => setRefreshKey((value) => value + 1)} />
        </div>
        <div className="min-w-0 border border-border bg-surface p-4 sm:p-6">
          <AdminAccountsPanel refreshKey={refreshKey} />
        </div>
      </div>
    </section>
  );
}
