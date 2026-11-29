import { useState } from 'react';
import AdminAccountsPanel from '../auth/AdminAccountsPanel';
import AdminStaffForm from '../auth/AdminStaffForm';
import FormMessage from '../components/FormMessage';
import { useToast } from '../components/ToastProvider';

export default function AdminAccountsPage() {
  const toast = useToast();
  const [refreshKey, setRefreshKey] = useState(0);
  const [staffCreatedNotice, setStaffCreatedNotice] = useState('');

  return (
    <section aria-labelledby="admin-accounts-heading" className="mx-auto max-w-screen-2xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="admin-accounts-heading" className="text-3xl font-semibold tracking-tight text-ink">Tài khoản khách hàng và nhân viên</h1>
          <p className="mt-2 text-sm leading-6 text-secondary-text">Quản lý CUSTOMER và STAFF hiện có. Quyền quản trị vẫn chỉ dành cho ADMIN.</p>
        </div>
        <AdminStaffForm onCreated={() => {
          setRefreshKey((value) => value + 1);
          setStaffCreatedNotice('Đã tạo tài khoản nhân viên. Hãy chuyển mật khẩu ban đầu cho nhân viên qua kênh riêng và nhắc nhân viên đổi mật khẩu sau khi đăng nhập.');
          toast.success({ title: 'Đã tạo nhân viên', message: 'Tài khoản nhân viên mới đã được tạo.' });
        }} />
      </header>
      {staffCreatedNotice && (
        <div className="mt-5">
          <FormMessage variant="info" title="Cần chuyển mật khẩu ban đầu" message={staffCreatedNotice} />
        </div>
      )}
      <div className="mt-7 min-w-0 border border-border bg-surface p-4 sm:p-6">
        <AdminAccountsPanel refreshKey={refreshKey} />
      </div>
    </section>
  );
}
