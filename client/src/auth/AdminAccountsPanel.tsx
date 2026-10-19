import { Fragment, useEffect, useState } from 'react';
import { Eye, EyeOff, UsersRound } from 'lucide-react';
import {
  AuthApiError,
  getManagedAccounts,
  setManagedAccountStatus,
  type ManagedAccount,
} from '../api';
import { Button } from '../components/ui/button';
import FormMessage from '../components/FormMessage';
import FormField from '../components/FormField';
import SectionHeading from '../components/SectionHeading';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';

type RoleFilter = 'all' | 'CUSTOMER' | 'STAFF';
type StatusFilter = 'all' | 'true' | 'false';

function roleLabel(role: ManagedAccount['role']): string {
  return role === 'CUSTOMER' ? 'Khách hàng' : 'Nhân viên';
}

function StatusConfirmation({
  account,
  rowError,
  pending,
  onConfirm,
  onCancel,
}: {
  account: ManagedAccount;
  rowError: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mt-3 border-t border-line pt-3" role="group" aria-label={`Xác nhận ${account.isActive ? 'vô hiệu hóa' : 'kích hoạt'} ${account.displayName}`}>
      <p className="mb-2.5 text-sm leading-6 text-ink">
        {account.isActive ? 'Vô hiệu hóa' : 'Kích hoạt'} {account.displayName} ({roleLabel(account.role)})?
      </p>
      {rowError && <FormMessage title="Chưa cập nhật được trạng thái" message={rowError} className="mb-3" />}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="status" variant={account.isActive ? 'destructive' : 'default'} onClick={onConfirm} disabled={pending}>
          {pending ? 'Đang cập nhật…' : `Xác nhận ${account.isActive ? 'vô hiệu hóa' : 'kích hoạt'}`}
        </Button>
        <Button type="button" size="status" variant="outline" onClick={onCancel} disabled={pending}>Giữ nguyên</Button>
      </div>
    </div>
  );
}

export default function AdminAccountsPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [role, setRole] = useState<RoleFilter>('all');
  const [active, setActive] = useState<StatusFilter>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ManagedAccount | null>(null);
  const [error, setError] = useState('');
  const [rowError, setRowError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    let current = true;
    setIsLoading(true);
    setError('');
    void getManagedAccounts({
      role: role === 'all' ? undefined : role,
      isActive: active === 'all' ? undefined : active === 'true',
    }).then((result) => {
      if (current) setAccounts(result);
    }).catch((caught: unknown) => {
      if (!current) return;
      setError(caught instanceof AuthApiError && caught.status === 403
        ? 'Bạn không có quyền thực hiện thao tác này.'
        : caught instanceof Error
          ? caught.message
          : 'Chưa tải được danh sách tài khoản.');
    }).finally(() => {
      if (current) setIsLoading(false);
    });
    return () => { current = false; };
  }, [role, active, refreshKey]);

  async function confirmStatusChange() {
    if (!confirming) return;
    setPendingId(confirming.id);
    setRowError('');
    try {
      const updated = await setManagedAccountStatus(confirming.id, !confirming.isActive);
      setAccounts((current) => current.map((account) => account.id === updated.id ? updated : account));
      setSuccessMessage(`${updated.displayName} đã ${updated.isActive ? 'được kích hoạt' : 'được vô hiệu hóa'}.`);
      setConfirming(null);
    } catch (caught) {
      setRowError(caught instanceof Error ? caught.message : 'Chưa cập nhật được trạng thái.');
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="min-w-0" aria-labelledby="accounts-title">
      <SectionHeading
        className="mb-5"
        icon={<UsersRound size={18} />}
        titleId="accounts-title"
        title="Tài khoản khách hàng và nhân viên"
        description="Chỉ CUSTOMER và STAFF xuất hiện trong danh sách này."
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField id="filter-role" label="Vai trò" className="gap-1.5">
          <Select value={role} onValueChange={(value) => setRole(value as RoleFilter)}>
            <SelectTrigger id="filter-role" className="h-11 w-full rounded-lg bg-surface text-sm text-ink" aria-label="Lọc theo vai trò">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả</SelectItem>
              <SelectItem value="CUSTOMER">Khách hàng</SelectItem>
              <SelectItem value="STAFF">Nhân viên</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField id="filter-status" label="Trạng thái" className="gap-1.5">
          <Select value={active} onValueChange={(value) => setActive(value as StatusFilter)}>
            <SelectTrigger id="filter-status" className="h-11 w-full rounded-lg bg-surface text-sm text-ink" aria-label="Lọc theo trạng thái">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả</SelectItem>
              <SelectItem value="true">Đang hoạt động</SelectItem>
              <SelectItem value="false">Đã vô hiệu hóa</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      </div>

      {successMessage && <FormMessage variant="success" title="Đã cập nhật trạng thái" message={successMessage} className="mb-3" />}

      {isLoading ? (
        <p className="py-5 text-sm text-secondary-text" role="status">Đang tải danh sách tài khoản…</p>
      ) : error ? (
        <FormMessage title="Chưa tải được danh sách" message={error} />
      ) : accounts.length === 0 ? (
        <p className="py-5 text-sm text-secondary-text">Chưa có tài khoản phù hợp với bộ lọc.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto border-y border-border lg:block">
            <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
              <thead className="bg-surface-muted text-secondary-text">
                <tr>
                  <th scope="col" className="w-[20%] px-4 py-3 font-medium">Tên</th>
                  <th scope="col" className="w-[31%] px-4 py-3 font-medium">Email</th>
                  <th scope="col" className="w-[16%] px-4 py-3 font-medium">Vai trò</th>
                  <th scope="col" className="w-[17%] px-4 py-3 font-medium">Trạng thái</th>
                  <th scope="col" className="w-[16%] px-4 py-3 text-right font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {accounts.map((account) => (
                  <Fragment key={account.id}>
                    <tr>
                      <td className="px-4 py-4 font-semibold text-ink">{account.displayName}</td>
                      <td className="break-all px-4 py-4 text-secondary-text">{account.email}</td>
                      <td className="px-4 py-4"><span className="inline-flex min-h-7 items-center rounded-full bg-role px-2.5 py-1 text-xs font-medium text-role-ink">{roleLabel(account.role)}</span></td>
                      <td className="px-4 py-4"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${account.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{account.isActive ? 'Đang hoạt động' : 'Đã vô hiệu hóa'}</span></td>
                      <td className="px-4 py-3 text-right">
                        <Button type="button" size="status" variant="outline" onClick={() => { setConfirming(account); setRowError(''); setSuccessMessage(''); }} disabled={pendingId !== null}>
                          {account.isActive ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                          {account.isActive ? 'Vô hiệu hóa' : 'Kích hoạt'}
                        </Button>
                      </td>
                    </tr>
                    {confirming?.id === account.id && (
                      <tr>
                        <td colSpan={5} className="bg-surface-muted px-4 py-4">
                          <StatusConfirmation account={account} rowError={rowError} pending={pendingId !== null} onConfirm={() => void confirmStatusChange()} onCancel={() => setConfirming(null)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="m-0 grid list-none gap-3 p-0 lg:hidden">
            {accounts.map((account) => (
              <li key={account.id} className="min-w-0 border border-border bg-surface p-4">
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0"><dt className="text-xs text-secondary-text">Tên</dt><dd className="mt-1 break-words text-sm font-semibold text-ink">{account.displayName}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-secondary-text">Email</dt><dd className="mt-1 break-all text-sm text-ink">{account.email}</dd></div>
                  <div><dt className="text-xs text-secondary-text">Vai trò</dt><dd className="mt-1"><span className="inline-flex min-h-7 items-center rounded-full bg-role px-2.5 py-1 text-xs font-medium text-role-ink">{roleLabel(account.role)}</span></dd></div>
                  <div><dt className="text-xs text-secondary-text">Trạng thái</dt><dd className="mt-1"><span className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-1 text-xs font-medium ${account.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>{account.isActive ? 'Đang hoạt động' : 'Đã vô hiệu hóa'}</span></dd></div>
                </dl>
                <div className="mt-4 border-t border-line pt-3">
                  <p className="mb-2 text-xs font-medium text-secondary-text">Thao tác</p>
                  <Button type="button" size="status" variant="outline" onClick={() => { setConfirming(account); setRowError(''); setSuccessMessage(''); }} disabled={pendingId !== null}>
                    {account.isActive ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                    {account.isActive ? 'Vô hiệu hóa' : 'Kích hoạt'}
                  </Button>
                </div>
                {confirming?.id === account.id && <StatusConfirmation account={account} rowError={rowError} pending={pendingId !== null} onConfirm={() => void confirmStatusChange()} onCancel={() => setConfirming(null)} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
