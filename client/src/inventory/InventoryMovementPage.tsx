import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { History } from 'lucide-react';
import { AuthApiError, getAdminInventoryMovements, getStaffInventoryMovements, type InventoryMovementItem, type InventoryMovementKind } from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';

const kindLabels: Record<InventoryMovementKind, string> = {
  OPENING_BALANCE: 'Tồn đầu kỳ',
  RECEIPT: 'Nhập kho',
  ISSUE: 'Xuất kho',
  ADJUSTMENT: 'Điều chỉnh',
  REVERSAL: 'Đảo phiếu',
};

function displayDate(value: string): string {
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function InventoryMovementPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [skuInput, setSkuInput] = useState('');
  const [kindInput, setKindInput] = useState('all');
  const [filters, setFilters] = useState<{ sku?: string; kind?: InventoryMovementKind }>({});
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<InventoryMovementItem[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const loadMovements = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = { ...filters, page };
      const result = isAdmin ? await getAdminInventoryMovements(query) : await getStaffInventoryMovements(query);
      setItems(result.items);
      setTotalPages(result.totalPages);
    } catch (caught) {
      setItems([]);
      setTotalPages(0);
      setError(caught instanceof AuthApiError ? caught.message : 'Chưa tải được lịch sử kho. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setLoading(false);
    }
  }, [filters, isAdmin, page]);

  useEffect(() => { void loadMovements(); }, [loadMovements, reloadKey]);

  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setFilters({
      sku: skuInput.trim() || undefined,
      kind: kindInput === 'all' ? undefined : kindInput as InventoryMovementKind,
    });
  }

  return (
    <section aria-labelledby="inventory-movement-heading" className="min-w-0">
      <header className="border-b border-border pb-5">
        <SectionHeading level="h1" icon={<History className="size-4" />} titleId="inventory-movement-heading" title="Lịch sử kho" description="Các biến động đã ghi sổ, kèm SKU, người thao tác và số dư sau giao dịch." className="mb-0" />
      </header>

      <form onSubmit={submitFilters} className="mt-6 grid gap-4 border border-border bg-surface p-4 sm:grid-cols-[minmax(16rem,1fr)_minmax(13rem,0.45fr)_auto] sm:items-end sm:p-5">
        <FormField id="movement-sku" label="Lọc theo SKU">
          <Input id="movement-sku" type="search" value={skuInput} maxLength={100} placeholder="Nhập SKU" onChange={(event) => setSkuInput(event.target.value)} />
        </FormField>
        <div className="grid gap-2">
          <label htmlFor="movement-kind" className="text-sm font-medium text-ink">Loại biến động</label>
          <Select value={kindInput} onValueChange={setKindInput}>
            <SelectTrigger id="movement-kind" className="w-full min-w-0"><SelectValue className="min-w-0 truncate" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả</SelectItem>
              {Object.entries(kindLabels).map(([kind, label]) => <SelectItem key={kind} value={kind}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" className="min-h-11" disabled={loading}>Lọc lịch sử</Button>
      </form>

      <div className="mt-5">
        {loading && <><LoadingStatus>Đang tải lịch sử kho…</LoadingStatus><p role="status" className="border border-border bg-surface px-4 py-6 text-sm text-secondary-text">Đang tải lịch sử kho…</p></>}
        {!loading && error && <FormMessage title="Chưa tải được lịch sử kho" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>Thử lại</Button>} />}
        {!loading && !error && items.length === 0 && <div className="border border-border bg-surface px-4 py-8 text-center sm:px-6"><p className="font-semibold text-ink">Chưa có biến động phù hợp</p><p className="mt-2 text-sm leading-6 text-secondary-text">Thử đổi SKU hoặc loại biến động.</p><Button type="button" variant="outline" className="mt-4" onClick={() => setReloadKey((key) => key + 1)}>Tải lại</Button></div>}
        {!loading && !error && items.length > 0 && (
          <>
            <div className="hidden overflow-x-auto border border-border bg-surface lg:block">
              <table className="w-full min-w-[62rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-xs font-semibold text-secondary-text">
                  <tr><th scope="col" className="px-4 py-3">SKU</th><th scope="col" className="px-4 py-3">Biến động</th><th scope="col" className="px-4 py-3 text-right">Tồn sau</th><th scope="col" className="px-4 py-3">Người thao tác</th><th scope="col" className="px-4 py-3">Thời điểm</th><th scope="col" className="px-4 py-3">Phiếu nguồn</th><th scope="col" className="px-4 py-3">Lý do / ghi chú</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((item) => <tr key={item.id}>
                    <th scope="row" className="px-4 py-4 font-semibold text-ink">{item.sku}</th>
                    <td className="px-4 py-4"><span className="block">{kindLabels[item.kind]}</span><span className="text-secondary-text">{item.deltaOnHand.startsWith('-') ? '' : '+'}{item.deltaOnHand}</span></td>
                    <td className="px-4 py-4 text-right tabular-nums">{item.onHandAfter} <span className="text-xs text-secondary-text">(giữ {item.reservedAfter})</span></td>
                    <td className="px-4 py-4">{item.actor.displayName}</td>
                    <td className="px-4 py-4">{displayDate(item.createdAt)}</td>
                    <td className="px-4 py-4 font-mono text-xs text-secondary-text">{item.voucherId}</td>
                    <td className="max-w-64 px-4 py-4 text-sm text-secondary-text">{item.reason || '—'}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-border border border-border bg-surface lg:hidden">
              {items.map((item) => <li key={item.id} className="grid gap-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-ink">{item.sku}</p><p className="mt-1 text-sm text-secondary-text">{kindLabels[item.kind]}</p></div><span className="font-semibold tabular-nums text-ink">{item.deltaOnHand.startsWith('-') ? '' : '+'}{item.deltaOnHand}</span></div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm"><div><dt className="text-xs text-secondary-text">Tồn sau</dt><dd className="mt-0.5 tabular-nums">{item.onHandAfter}</dd></div><div><dt className="text-xs text-secondary-text">Đang giữ</dt><dd className="mt-0.5 tabular-nums">{item.reservedAfter}</dd></div><div><dt className="text-xs text-secondary-text">Người thao tác</dt><dd className="mt-0.5">{item.actor.displayName}</dd></div><div><dt className="text-xs text-secondary-text">Thời điểm</dt><dd className="mt-0.5">{displayDate(item.createdAt)}</dd></div><div className="col-span-2"><dt className="text-xs text-secondary-text">Phiếu nguồn</dt><dd className="mt-0.5 break-all font-mono text-xs">{item.voucherId}</dd></div><div className="col-span-2"><dt className="text-xs text-secondary-text">Lý do / ghi chú</dt><dd className="mt-0.5 break-words">{item.reason || '—'}</dd></div></dl>
              </li>)}
            </ul>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-secondary-text">Trang {page} / {Math.max(totalPages, 1)}</p><div className="flex gap-2"><Button type="button" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Trang trước</Button><Button type="button" variant="outline" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)}>Trang sau</Button></div></div>
          </>
        )}
      </div>
    </section>
  );
}
