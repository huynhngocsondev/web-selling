import { useEffect, useState } from 'react';
import { UsersRound } from 'lucide-react';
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
    <section className="min-w-0 border-t border-border pt-[22px]" aria-labelledby="accounts-title">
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
            <SelectTrigger id="filter-role" className="h-11 w-full rounded-lg border-input bg-surface text-sm text-ink" aria-label="Lọc theo vai trò">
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
            <SelectTrigger id="filter-status" className="h-11 w-full rounded-lg border-input bg-surface text-sm text-ink" aria-label="Lọc theo trạng thái">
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
        <ul className="m-0 grid list-none gap-2.5 p-0">
          {accounts.map((account) => (
            <li className="min-w-0 border border-border bg-surface p-3.5 max-[420px]:p-3" key={account.id}>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 max-[420px]:gap-2">
                <div className="grid min-w-0 gap-1">
                  <span className="text-sm font-semibold text-ink">{account.displayName}</span>
                  <span className="break-all text-[13px] text-secondary-text">{account.email}</span>
                </div>
                <div className="col-start-1 flex flex-wrap items-center gap-2">
                  <span className="inline-flex min-h-[26px] items-center rounded-full bg-role px-2.5 py-0.5 text-[11px] font-medium text-role-ink">{roleLabel(account.role)}</span>
                  <span className={`inline-flex min-h-[26px] items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${account.isActive ? 'bg-surface-success text-success' : 'bg-status-inactive text-status-inactive-ink'}`}>
                    {account.isActive ? 'Đang hoạt động' : 'Đã vô hiệu hóa'}
                  </span>
                </div>
                <Button
                  className="col-start-2 row-span-2"
                  type="button"
                  size="status"
                  variant={account.isActive ? 'destructive' : 'outline'}
                  onClick={() => { setConfirming(account); setRowError(''); }}
                  disabled={pendingId !== null}
                >
                  {account.isActive ? 'Vô hiệu hóa' : 'Kích hoạt'}
                </Button>
              </div>
              {confirming?.id === account.id && (
                <div className="mt-3 border-t border-border pt-3" role="group" aria-label={`Xác nhận ${account.isActive ? 'vô hiệu hóa' : 'kích hoạt'} ${account.displayName}`}>
                  <p className="mb-2.5 text-[13px] leading-relaxed text-ink">
                    {account.isActive ? 'Vô hiệu hóa' : 'Kích hoạt'} {account.displayName} ({roleLabel(account.role)})?
                  </p>
                  {rowError && <FormMessage title="Chưa cập nhật được trạng thái" message={rowError} className="mb-3" />}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" size="status" variant={account.isActive ? 'destructive' : 'default'} onClick={() => void confirmStatusChange()} disabled={pendingId !== null}>
                      {pendingId === account.id ? 'Đang cập nhật…' : `Xác nhận ${account.isActive ? 'vô hiệu hóa' : 'kích hoạt'}`}
                    </Button>
                    <Button type="button" size="status" variant="outline" onClick={() => setConfirming(null)} disabled={pendingId !== null}>
                      Giữ nguyên
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
