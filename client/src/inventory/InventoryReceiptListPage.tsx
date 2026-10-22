import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { AuthApiError, getInventoryReceipts, type InventoryReceiptVoucher, type InventoryVoucherStatus } from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';

const statusLabels: Record<InventoryVoucherStatus, string> = { DRAFT: 'Bản nháp', POSTED: 'Đã ghi sổ', CANCELLED: 'Đã hủy' };

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(new Date(value));
}

export default function InventoryReceiptListPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const scope = isAdmin ? 'admin' : 'staff';
  const basePath = `/${scope}/inventory/receipts`;
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<InventoryVoucherStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [vouchers, setVouchers] = useState<InventoryReceiptVoucher[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const loadReceipts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getInventoryReceipts(scope, { q: query, status: status === 'all' ? undefined : status, page });
      setVouchers(result.items);
      setTotalPages(result.totalPages);
    } catch (caught) {
      setVouchers([]);
      setTotalPages(0);
      setError(caught instanceof AuthApiError ? caught.message : 'Chưa tải được danh sách phiếu nhập. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setLoading(false);
    }
  }, [page, query, scope, status]);

  useEffect(() => { void loadReceipts(); }, [loadReceipts, reloadKey]);

  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setQuery(queryInput.trim());
  }

  function openVoucher(voucher: InventoryReceiptVoucher): string {
    return `${basePath}/${encodeURIComponent(voucher.id)}`;
  }

  return (
    <section aria-labelledby="inventory-receipts-heading" className="min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <SectionHeading level="h1" icon={<ClipboardList className="size-4" />} titleId="inventory-receipts-heading" title="Phiếu nhập kho" description="Bản nháp chưa thay đổi số dư. Chỉ ghi sổ mới cập nhật tồn kho." className="mb-0" />
        <Link to={`${basePath}/new`} className="inline-flex min-h-11 items-center gap-2 border border-forest bg-primary px-3 text-sm font-medium text-primary-foreground underline underline-offset-4 hover:bg-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><Plus aria-hidden="true" className="size-4" />Tạo phiếu nhập</Link>
      </header>

      <form onSubmit={submitFilters} className="mt-6 grid gap-4 border border-border bg-surface p-4 sm:grid-cols-[minmax(16rem,1fr)_minmax(12rem,0.4fr)_auto] sm:items-end sm:p-5">
        <FormField id="receipt-search" label="Tìm mã phiếu hoặc SKU">
          <Input id="receipt-search" type="search" value={queryInput} maxLength={100} onChange={(event) => setQueryInput(event.target.value)} placeholder="Nhập mã phiếu hoặc SKU" />
        </FormField>
        <div className="grid gap-2">
          <label htmlFor="receipt-status" className="text-sm font-medium text-ink">Trạng thái</label>
          <Select value={status} onValueChange={(value) => { setPage(1); setStatus(value as InventoryVoucherStatus | 'all'); }}>
            <SelectTrigger id="receipt-status" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả</SelectItem>
              <SelectItem value="DRAFT">Bản nháp</SelectItem>
              <SelectItem value="POSTED">Đã ghi sổ</SelectItem>
              {isAdmin && <SelectItem value="CANCELLED">Đã hủy</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={loading}>Tìm phiếu</Button>
      </form>

      <div className="mt-5">
        {loading && <><LoadingStatus>Đang tải phiếu nhập…</LoadingStatus><p role="status" className="border border-border bg-surface px-4 py-6 text-sm text-secondary-text">Đang tải phiếu nhập…</p></>}
        {!loading && error && <FormMessage title="Chưa tải được phiếu nhập" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>Thử lại</Button>} />}
        {!loading && !error && vouchers.length === 0 && <div className="border border-border bg-surface px-4 py-8 text-center sm:px-6"><p className="font-semibold text-ink">Chưa có phiếu nhập phù hợp</p><p className="mt-2 text-sm text-secondary-text">Tạo bản nháp để bắt đầu ghi nhận hàng nhập.</p></div>}
        {!loading && !error && vouchers.length > 0 && (
          <>
            <div className="hidden overflow-x-auto border border-border bg-surface lg:block">
              <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-xs font-semibold text-secondary-text"><tr><th scope="col" className="px-4 py-3">Mã phiếu / SKU</th><th scope="col" className="px-4 py-3">Trạng thái</th><th scope="col" className="px-4 py-3">Ngày nhập</th><th scope="col" className="px-4 py-3 text-right">Số dòng</th><th scope="col" className="px-4 py-3">Thao tác</th></tr></thead>
                <tbody className="divide-y divide-border">{vouchers.map((voucher) => <tr key={voucher.id}>
                  <th scope="row" className="px-4 py-4 font-semibold text-ink"><span className="block">{voucher.receiptCode}</span><span className="mt-1 block font-normal text-secondary-text">{voucher.lines.map((line) => line.skuSnapshot).join(', ')}</span></th>
                  <td className="px-4 py-4"><span className="inline-flex min-h-8 items-center border border-line px-2.5 text-xs font-medium text-ink">{statusLabels[voucher.status]}</span></td>
                  <td className="px-4 py-4">{dateLabel(voucher.receivedAt)}</td>
                  <td className="px-4 py-4 text-right tabular-nums">{voucher.lines.length}</td>
                  <td className="px-4 py-4"><Link to={openVoucher(voucher)} className="inline-flex min-h-10 items-center text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Mở phiếu</Link></td>
                </tr>)}</tbody>
              </table>
            </div>
            <ul className="divide-y divide-border border border-border bg-surface lg:hidden">
              {vouchers.map((voucher) => <li key={voucher.id} className="grid gap-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-ink">{voucher.receiptCode}</p><p className="mt-1 text-sm text-secondary-text">{dateLabel(voucher.receivedAt)}</p></div><span className="inline-flex min-h-8 items-center border border-line px-2.5 text-xs font-medium text-ink">{statusLabels[voucher.status]}</span></div>
                <dl className="grid gap-2 text-sm"><div><dt className="text-xs text-secondary-text">SKU</dt><dd className="mt-0.5 break-words">{voucher.lines.map((line) => line.skuSnapshot).join(', ')}</dd></div><div><dt className="text-xs text-secondary-text">Số dòng</dt><dd className="mt-0.5">{voucher.lines.length}</dd></div></dl>
                <Link to={openVoucher(voucher)} className="inline-flex min-h-11 items-center font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Mở phiếu</Link>
              </li>)}
            </ul>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-secondary-text">Trang {page} / {Math.max(totalPages, 1)}</p><div className="flex gap-2"><Button type="button" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Trang trước</Button><Button type="button" variant="outline" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)}>Trang sau</Button></div></div>
          </>
        )}
      </div>
    </section>
  );
}
