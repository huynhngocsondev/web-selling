import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PackageMinus } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { AuthApiError, getInventoryIssues, type InventoryIssueVoucher, type InventoryVoucherStatus } from '../api';
import { useAuth } from '../auth/AuthProvider';
import FormField from '../components/FormField';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import ListPagination from '../components/ListPagination';
import ListSearchForm from '../components/ListSearchForm';
import useListFilterDraft from '../lib/useListFilterDraft';
import { ADMIN_PAGE_SIZE_OPTIONS, patchListQuery, readAdminPageSize, readPositivePage } from '../lib/list-query';

const statusLabels: Record<InventoryVoucherStatus, string> = { DRAFT: 'Bản nháp', POSTED: 'Đã ghi sổ', CANCELLED: 'Đã hủy' };

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' }).format(new Date(value));
}

export default function InventoryIssueListPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const scope = isAdmin ? 'admin' : 'staff';
  const basePath = `/${scope}/inventory/issues`;
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const statusValue = searchParams.get('status') ?? 'all';
  const status = ['DRAFT', 'POSTED', 'CANCELLED'].includes(statusValue) ? statusValue as InventoryVoucherStatus : 'all';
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const page = readPositivePage(searchParams.get('page'));
  const requestedSize = isAdmin ? readAdminPageSize(searchParams.get('limit')) : undefined;
  const [filterDraft, setFilterDraft] = useListFilterDraft({ q: query, status, from, to });
  const [vouchers, setVouchers] = useState<InventoryIssueVoucher[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const loadIssues = useCallback(async (isCurrent: () => boolean) => {
    setLoading(true);
    setError('');
    try {
      const result = await getInventoryIssues(scope, { q: query || undefined, status: status === 'all' ? undefined : status, from: from || undefined, to: to || undefined, page, limit: requestedSize });
      if (!isCurrent()) return;
      setVouchers(result.items);
      setTotalItems(result.totalItems);
      setPageSize(result.pageSize);
      if (result.page !== page) patchListQuery(setSearchParams, { page: result.page }, null);
    } catch (caught) {
      if (!isCurrent()) return;
      setVouchers([]);
      setTotalItems(0);
      setError(caught instanceof AuthApiError ? caught.message : 'Chưa tải được danh sách phiếu xuất. Kiểm tra kết nối rồi thử lại.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [page, query, from, to, scope, status, requestedSize, setSearchParams]);

  useEffect(() => { let current = true; void loadIssues(() => current); return () => { current = false; }; }, [loadIssues, reloadKey]);

  const clearFilters = () => {
    setFilterDraft({ q: '', status: 'all', from: '', to: '' });
    if (!query && status === 'all' && !from && !to && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: undefined, status: undefined, from: undefined, to: undefined });
  };

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = { ...filterDraft, q: filterDraft.q.trim() };
    setFilterDraft(next);
    if (next.q === query && next.status === status && next.from === from && next.to === to && page === 1 && !searchParams.has('page')) return;
    patchListQuery(setSearchParams, { q: next.q || undefined, status: next.status === 'all' ? undefined : next.status, from: next.from || undefined, to: next.to || undefined });
  };

  return (
    <section aria-labelledby="inventory-issues-heading" className="min-w-0">
      <header className={`flex flex-wrap items-start justify-between gap-4${isAdmin ? '' : ' border-b border-border pb-5'}`}>
        <SectionHeading level="h1" icon={<PackageMinus className="size-4" />} titleId="inventory-issues-heading" title="Phiếu xuất kho" description="Chỉ xuất trong phạm vi lượng có thể bán; hàng đang giữ không được lấy cho phiếu xuất độc lập." className="mb-0" />
        <Link to={`${basePath}/new${location.search}`} className="inline-flex min-h-11 items-center gap-2 border border-forest bg-primary px-3 text-sm font-medium text-primary-foreground underline underline-offset-4 hover:bg-forest-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Tạo phiếu xuất</Link>
      </header>

      <ListSearchForm id="issue-search" label="Tìm mã phiếu hoặc SKU" value={filterDraft.q} onChange={(q) => setFilterDraft((current) => ({ ...current, q }))} placeholder="Nhập mã phiếu hoặc SKU" onSubmit={applyFilters} onClear={clearFilters} clearDisabled={!filterDraft.q && filterDraft.status === 'all' && !filterDraft.from && !filterDraft.to && !query && status === 'all' && !from && !to} className="mt-6 border border-border bg-surface p-4 sm:p-5" fieldsClassName="sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1fr)_minmax(10rem,.5fr)_minmax(10rem,.45fr)_minmax(10rem,.45fr)]">
        <div className="grid gap-2">
          <label htmlFor="issue-status" className="text-sm font-medium text-ink">Trạng thái</label>
          <Select value={filterDraft.status} onValueChange={(status) => setFilterDraft((current) => ({ ...current, status }))}>
            <SelectTrigger id="issue-status" className="w-full min-w-0"><SelectValue className="min-w-0 truncate" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Tất cả</SelectItem><SelectItem value="DRAFT">Bản nháp</SelectItem><SelectItem value="POSTED">Đã ghi sổ</SelectItem>{isAdmin && <SelectItem value="CANCELLED">Đã hủy</SelectItem>}</SelectContent>
          </Select>
        </div>
        <FormField id="issue-from" label="Ngày xuất từ"><Input id="issue-from" type="date" value={filterDraft.from} onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))} /></FormField>
        <FormField id="issue-to" label="Ngày xuất đến"><Input id="issue-to" type="date" value={filterDraft.to} onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))} /></FormField>
      </ListSearchForm>

      <div className={isAdmin ? 'mt-5 min-w-0 border border-border bg-surface p-4 sm:p-6' : 'mt-5'}>
        {!isAdmin && loading && <><LoadingStatus>Đang tải phiếu xuất…</LoadingStatus><p role="status" className="border border-border bg-surface px-4 py-6 text-sm text-secondary-text">Đang tải phiếu xuất…</p></>}
        {!isAdmin && !loading && error && <FormMessage title="Chưa tải được phiếu xuất" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>Thử lại</Button>} />}
        {!isAdmin && !loading && !error && vouchers.length === 0 && <div className="border border-border bg-surface px-4 py-8 text-center sm:px-6"><p className="font-semibold text-ink">{query || status !== 'all' || from || to ? 'Không tìm thấy phiếu xuất phù hợp' : 'Chưa có phiếu xuất'}</p><p className="mt-2 text-sm text-secondary-text">Tạo bản nháp để chuẩn bị xuất hàng.</p></div>}
        {(isAdmin || (!loading && !error && vouchers.length > 0)) && (
          <>
            <div className={isAdmin ? 'w-full overflow-x-auto border border-border bg-surface' : 'hidden overflow-x-auto border border-border bg-surface lg:block'}>
              <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-xs font-semibold text-secondary-text"><tr><th scope="col" className="px-4 py-3">Mã phiếu / SKU</th><th scope="col" className="px-4 py-3">Trạng thái</th><th scope="col" className="px-4 py-3">Ngày xuất</th><th scope="col" className="px-4 py-3 text-right">Số dòng</th><th scope="col" className="px-4 py-3">Thao tác</th></tr></thead>
                <tbody className="divide-y divide-border">{loading ? <tr><td colSpan={5} className="p-4"><LoadingStatus>Đang tải phiếu xuất…</LoadingStatus></td></tr> : error ? <tr><td colSpan={5} className="p-4"><FormMessage title="Chưa tải được phiếu xuất" message={error} action={<Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>Thử lại</Button>} /></td></tr> : vouchers.length === 0 ? <tr><td colSpan={5} className="p-4 text-secondary-text">{query || status !== 'all' || from || to ? 'Không tìm thấy phiếu xuất phù hợp' : 'Chưa có phiếu xuất'}</td></tr> : vouchers.map((voucher) => <tr key={voucher.id}>
                  <th scope="row" className="px-4 py-4 font-semibold text-ink"><span className="block">{voucher.issueCode}</span><span className="mt-1 block font-normal text-secondary-text">{voucher.lines.map((line) => line.skuSnapshot).join(', ')}</span></th>
                  <td className="px-4 py-4"><span className="inline-flex min-h-8 items-center border border-line px-2.5 text-xs font-medium text-ink">{statusLabels[voucher.status]}</span></td>
                  <td className="px-4 py-4">{dateLabel(voucher.issuedAt)}</td>
                  <td className="px-4 py-4 text-right tabular-nums">{voucher.lines.length}</td>
                  <td className="px-4 py-4"><Link to={`${basePath}/${encodeURIComponent(voucher.id)}${location.search}`} className="inline-flex min-h-10 items-center text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Mở phiếu</Link></td>
                </tr>)}</tbody>
              </table>
            </div>
            {!isAdmin && <ul className="divide-y divide-border border border-border bg-surface lg:hidden">
              {vouchers.map((voucher) => <li key={voucher.id} className="grid gap-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-ink">{voucher.issueCode}</p><p className="mt-1 text-sm text-secondary-text">{dateLabel(voucher.issuedAt)}</p></div><span className="inline-flex min-h-8 items-center border border-line px-2.5 text-xs font-medium text-ink">{statusLabels[voucher.status]}</span></div>
                <dl className="grid gap-2 text-sm"><div><dt className="text-xs text-secondary-text">SKU</dt><dd className="mt-0.5 break-words">{voucher.lines.map((line) => line.skuSnapshot).join(', ')}</dd></div><div><dt className="text-xs text-secondary-text">Số dòng</dt><dd className="mt-0.5">{voucher.lines.length}</dd></div></dl>
                <Link to={`${basePath}/${encodeURIComponent(voucher.id)}${location.search}`} className="inline-flex min-h-11 items-center font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Mở phiếu</Link>
              </li>)}
            </ul>}
          </>
        )}
        {!loading && !error && <ListPagination page={page} pageSize={pageSize} totalItems={totalItems} label="phiếu xuất" alwaysShowControls={isAdmin} pageSizeOptions={isAdmin ? ADMIN_PAGE_SIZE_OPTIONS : undefined} onPageSizeChange={(limit) => patchListQuery(setSearchParams, { limit })} onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)} />}
      </div>
    </section>
  );
}
