import { useState } from 'react';
import AdminAccountsPanel from '../auth/AdminAccountsPanel';
import AdminStaffForm from '../auth/AdminStaffForm';
import FormMessage from '../components/FormMessage';

export default function AdminAccountsPage() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [message, setMessage] = useState('');

  return (
    <section aria-labelledby="admin-accounts-heading" className="mx-auto max-w-screen-2xl">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 id="admin-accounts-heading" className="text-3xl font-semibold tracking-tight text-ink">Tài khoản khách hàng và nhân viên</h1>
          <p className="mt-2 text-sm leading-6 text-secondary-text">Quản lý CUSTOMER và STAFF hiện có. Quyền quản trị vẫn chỉ dành cho ADMIN.</p>
        </div>
        <AdminStaffForm onCreated={() => { setRefreshKey((value) => value + 1); setMessage('Đã tạo tài khoản nhân viên. Hãy chuyển mật khẩu ban đầu cho nhân viên qua kênh riêng.'); }} />
      </header>
      {message && <div className="mt-5"><FormMessage title="Đã tạo nhân viên" message={message} variant="success" /></div>}
      <div className="mt-7 min-w-0 border border-border bg-surface p-4 sm:p-6">
        <AdminAccountsPanel refreshKey={refreshKey} />
      </div>
    </section>
  );
}
