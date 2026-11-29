import { useEffect, useState, type FormEvent } from 'react';
import { Tag, Search, Plus, Pencil, Power } from 'lucide-react';
import { getAdminVouchers, createAdminVoucher, updateAdminVoucher, updateAdminVoucherStatus, type AdminVoucherDto } from '../api';
import FormMessage from '../components/FormMessage';
import FormField from '../components/FormField';
import AdminStatusBadge from '../components/AdminStatusBadge';
import AdminTableActions from '../components/AdminTableActions';
import ListPagination from '../components/ListPagination';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { useToast } from '../components/ToastProvider';
import { buildVoucherPayload, emptyVoucherDraft, normalizeVoucherCodeInput, voucherDraftFromDto, type VoucherFormDraft } from './voucher-form';

type VoucherStatusFilter = 'all' | 'ACTIVE' | 'INACTIVE' | 'EXPIRED';
type VoucherTypeFilter = 'all' | 'PERCENTAGE' | 'FIXED_AMOUNT';

// Select phải cùng chiều cao và viền với Input để hai cột form thẳng hàng.
const voucherSelectClass = 'h-12 w-full rounded-lg border border-input bg-surface px-3.5 text-base text-ink focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

export default function AdminVouchersPage() {
  const [vouchers, setVouchers] = useState<AdminVoucherDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const toast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<AdminVoucherDto | null>(null);
  const [draft, setDraft] = useState<VoucherFormDraft>(emptyVoucherDraft);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<VoucherStatusFilter>('all');
  const [appliedStatus, setAppliedStatus] = useState<VoucherStatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<VoucherTypeFilter>('all');
  const [appliedType, setAppliedType] = useState<VoucherTypeFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalItems, setTotalItems] = useState(0);
  const [busy, setBusy] = useState(false);

  function setField<K extends keyof VoucherFormDraft>(field: K, value: VoucherFormDraft[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  async function reload(nextPage = page) {
    setLoading(true);
    setError('');
    try {
      const result = await getAdminVouchers({
        q: appliedSearch || undefined,
        status: appliedStatus,
        type: appliedType,
        page: nextPage,
        limit: pageSize,
      });
      setVouchers(result.items);
      setPage(result.page);
      setTotalItems(result.totalItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa tải được voucher.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void reload(1); }, [appliedSearch, appliedStatus, appliedType, pageSize]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedSearch(search.trim());
    setAppliedStatus(statusFilter);
    setAppliedType(typeFilter);
    setPage(1);
  }

  function clearFilters() {
    setSearch('');
    setAppliedSearch('');
    setStatusFilter('all');
    setAppliedStatus('all');
    setTypeFilter('all');
    setAppliedType('all');
    setPage(1);
  }

  function openCreateDialog() {
    setEditingVoucher(null);
    setDraft({ ...emptyVoucherDraft });
    setFormError('');
    setDialogOpen(true);
  }

  function openEditDialog(voucher: AdminVoucherDto) {
    setEditingVoucher(voucher);
    setDraft(voucherDraftFromDto(voucher));
    setFormError('');
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const payload = buildVoucherPayload(draft);
      if (editingVoucher) {
        await updateAdminVoucher(editingVoucher.id, payload);
        toast.success({ title: 'Thành công', message: 'Đã cập nhật voucher.' });
      } else {
        await createAdminVoucher(payload);
        toast.success({ title: 'Thành công', message: 'Đã tạo voucher.' });
      }
      setDialogOpen(false);
      await reload(page);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Chưa lưu được voucher.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(voucher: AdminVoucherDto) {
    setBusy(true);
    setError('');
    try {
      await updateAdminVoucherStatus(voucher.id, voucher.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE');
      toast.success({ title: 'Thành công', message: 'Đã cập nhật trạng thái voucher.' });
      await reload(page);
    } catch (err) {
      toast.error({ title: 'Chưa cập nhật được voucher', message: err instanceof Error ? err.message : 'Thử lại sau.' });
    } finally {
      setBusy(false);
    }
  }

  const statusBadge = (voucher: AdminVoucherDto) => (
    <AdminStatusBadge tone={voucher.status === 'ACTIVE' ? 'positive' : voucher.status === 'EXPIRED' ? 'negative' : 'neutral'}>
      {voucher.status === 'ACTIVE' ? 'Hoạt động' : voucher.status === 'INACTIVE' ? 'Ngừng hoạt động' : 'Hết hạn'}
    </AdminStatusBadge>
  );

  const actions = (voucher: AdminVoucherDto) => (
    <AdminTableActions
      recordLabel={`voucher ${voucher.code}`}
      primary={
        <Button type="button" variant="outline" size="sm" onClick={() => openEditDialog(voucher)} disabled={busy}>
          <Pencil aria-hidden="true" /> Sửa
        </Button>
      }
      menuActions={[{
        label: voucher.status === 'ACTIVE' ? 'Vô hiệu hóa' : 'Kích hoạt',
        icon: <Power aria-hidden="true" />,
        onSelect: () => void toggleStatus(voucher),
        disabled: busy,
      }]}
    />
  );

  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Tag className="size-5 text-forest" />
          <h1 className="text-xl font-semibold text-ink">Voucher giảm giá</h1>
        </div>
        <Button type="button" onClick={openCreateDialog}><Plus className="size-4" aria-hidden="true" /> Tạo voucher</Button>
      </div>
      {error && <FormMessage title="Lỗi" message={error} />}

      <form onSubmit={handleSearch} className="grid gap-3 border border-line bg-surface p-4 sm:grid-cols-4">
        <FormField id="voucher-search" label="Tìm voucher">
          <Input id="voucher-search" placeholder="Tìm mã hoặc tên" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FormField>
        <FormField id="voucher-status-filter" label="Trạng thái">
          <select id="voucher-status-filter" className={voucherSelectClass} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as VoucherStatusFilter)}>
            <option value="all">Tất cả trạng thái</option>
            <option value="ACTIVE">Hoạt động</option>
            <option value="INACTIVE">Ngừng hoạt động</option>
            <option value="EXPIRED">Hết hạn</option>
          </select>
        </FormField>
        <FormField id="voucher-type-filter" label="Loại giảm giá">
          <select id="voucher-type-filter" className={voucherSelectClass} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as VoucherTypeFilter)}>
            <option value="all">Tất cả loại</option>
            <option value="PERCENTAGE">Giảm phần trăm</option>
            <option value="FIXED_AMOUNT">Giảm số tiền</option>
          </select>
        </FormField>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="outline"><Search className="size-4" aria-hidden="true" /> Tìm</Button>
          <Button type="button" variant="outline" onClick={clearFilters}>Xóa lọc</Button>
        </div>
      </form>

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open && !busy) setDialogOpen(false); }}>
        <DialogContent
          className="w-[min(42rem,calc(100vw-2rem))]"
          onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
          onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}
        >
          <DialogHeader>
            <DialogTitle>{editingVoucher ? 'Sửa voucher' : 'Tạo voucher mới'}</DialogTitle>
            <DialogDescription>
              {editingVoucher ? 'Cập nhật thông tin voucher. Thay đổi chỉ áp dụng cho đơn đặt sau này.' : 'Nhập thông tin voucher rồi lưu.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
            <FormField id="voucher-code" label="Mã voucher">
              <Input id="voucher-code" value={draft.code} onChange={(e) => setField('code', normalizeVoucherCodeInput(e.target.value))} required />
            </FormField>
            <FormField id="voucher-name" label="Tên voucher">
              <Input id="voucher-name" value={draft.name} onChange={(e) => setField('name', e.target.value)} required />
            </FormField>
            <FormField id="voucher-discount-type" label="Loại giảm giá">
              <select id="voucher-discount-type" className={voucherSelectClass} value={draft.discountType} onChange={(e) => setField('discountType', e.target.value as VoucherFormDraft['discountType'])}>
                <option value="PERCENTAGE">Giảm phần trăm</option>
                <option value="FIXED_AMOUNT">Giảm số tiền</option>
              </select>
            </FormField>
            <FormField id="voucher-discount-value" label="Giá trị giảm">
              <Input id="voucher-discount-value" value={draft.discountValue} onChange={(e) => setField('discountValue', e.target.value)} aria-describedby="voucher-discount-value-help" required />
              <p id="voucher-discount-value-help" className="text-sm leading-5 text-secondary-text">Nhập 1–100 cho phần trăm hoặc số tiền VND.</p>
            </FormField>
            <FormField id="voucher-max-discount" label="Giảm tối đa (VND)">
              <Input id="voucher-max-discount" value={draft.maxDiscountVnd} onChange={(e) => setField('maxDiscountVnd', e.target.value)} placeholder="Bỏ trống nếu không giới hạn" />
            </FormField>
            <FormField id="voucher-min-order" label="Đơn tối thiểu (VND)">
              <Input id="voucher-min-order" value={draft.minOrderVnd} onChange={(e) => setField('minOrderVnd', e.target.value)} placeholder="Bỏ trống nếu không giới hạn" />
            </FormField>
            <FormField id="voucher-applicability" label="Phạm vi áp dụng">
              <select id="voucher-applicability" className={voucherSelectClass} value={draft.applicability} onChange={(e) => setField('applicability', e.target.value as VoucherFormDraft['applicability'])}>
                <option value="ALL">Toàn đơn</option>
                <option value="CATEGORY">Danh mục</option>
                <option value="PRODUCT">Sản phẩm</option>
                <option value="MIXED">Kết hợp</option>
              </select>
            </FormField>
            <FormField id="voucher-customer-eligibility" label="Điều kiện khách hàng">
              <select id="voucher-customer-eligibility" className={voucherSelectClass} value={draft.customerEligibility} onChange={(e) => setField('customerEligibility', e.target.value as VoucherFormDraft['customerEligibility'])}>
                <option value="ALL">Mọi khách</option>
                <option value="NEW_CUSTOMER">Khách mới</option>
                <option value="SPECIFIC_CUSTOMERS">Khách chỉ định</option>
              </select>
            </FormField>
            <FormField id="voucher-usage-limit" label="Giới hạn lượt dùng">
              <Input id="voucher-usage-limit" value={draft.usageLimit} onChange={(e) => setField('usageLimit', e.target.value)} placeholder="Bỏ trống nếu không giới hạn" />
            </FormField>
            <FormField id="voucher-per-customer-limit" label="Giới hạn mỗi khách">
              <Input id="voucher-per-customer-limit" value={draft.perCustomerLimit} onChange={(e) => setField('perCustomerLimit', e.target.value)} placeholder="Bỏ trống nếu không giới hạn" />
            </FormField>
            <FormField id="voucher-starts-at" label="Ngày bắt đầu">
              <Input id="voucher-starts-at" type="datetime-local" value={draft.startsAt} onChange={(e) => setField('startsAt', e.target.value)} required />
            </FormField>
            <FormField id="voucher-ends-at" label="Ngày kết thúc">
              <Input id="voucher-ends-at" type="datetime-local" value={draft.endsAt} onChange={(e) => setField('endsAt', e.target.value)} required />
            </FormField>
            <FormField id="voucher-status" label="Trạng thái">
              <select id="voucher-status" className={voucherSelectClass} value={draft.status} onChange={(e) => setField('status', e.target.value as VoucherFormDraft['status'])}>
                <option value="ACTIVE">Hoạt động</option>
                <option value="INACTIVE">Ngừng hoạt động</option>
              </select>
            </FormField>
            {formError && <div className="sm:col-span-2"><FormMessage title={editingVoucher ? 'Chưa cập nhật được voucher' : 'Chưa tạo được voucher'} message={formError} /></div>}
            <DialogFooter className="sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={busy}>Hủy</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : editingVoucher ? 'Cập nhật voucher' : 'Tạo voucher'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <div className="border border-line bg-surface">
        {loading ? <p className="p-4 text-sm text-secondary-text">Đang tải…</p> : vouchers.length === 0 ? (
          <p className="p-4 text-sm text-secondary-text">Chưa có voucher nào.</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-line"><th className="p-3 text-left">Mã</th><th className="p-3 text-left">Tên</th><th className="p-3 text-left">Loại</th><th className="p-3 text-left">Giá trị</th><th className="p-3 text-left">Phạm vi</th><th className="p-3 text-left">Trạng thái</th><th className="p-3 text-left">Đã dùng</th><th className="p-3 text-left">Thao tác</th></tr></thead>
                <tbody>
                  {vouchers.map((voucher) => (
                    <tr key={voucher.id} className="border-b border-line">
                      <td className="p-3 font-medium">{voucher.code}</td>
                      <td className="p-3">{voucher.name}</td>
                      <td className="p-3">{voucher.discountType === 'PERCENTAGE' ? 'Giảm phần trăm' : 'Giảm số tiền'}</td>
                      <td className="p-3">{voucher.discountType === 'PERCENTAGE' ? `${voucher.discountValue}%` : `${new Intl.NumberFormat('vi-VN').format(BigInt(voucher.discountValue))} ₫`}</td>
                      <td className="p-3">{voucher.applicability === 'ALL' ? 'Toàn đơn' : voucher.applicability === 'CATEGORY' ? 'Danh mục' : voucher.applicability === 'PRODUCT' ? 'Sản phẩm' : 'Kết hợp'}</td>
                      <td className="p-3">{statusBadge(voucher)}</td>
                      <td className="p-3">{voucher.usedCount}{voucher.usageLimit ? `/${voucher.usageLimit}` : ''}</td>
                      <td className="p-3">{actions(voucher)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 p-3 md:hidden">
              {vouchers.map((voucher) => (
                <article key={voucher.id} className="grid gap-2 rounded-sm border border-line bg-surface-muted p-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-ink">{voucher.code}</span>
                    {statusBadge(voucher)}
                  </div>
                  <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1">
                    <dt className="text-secondary-text">Tên</dt><dd className="text-ink">{voucher.name}</dd>
                    <dt className="text-secondary-text">Giá trị</dt><dd className="text-ink">{voucher.discountType === 'PERCENTAGE' ? `${voucher.discountValue}%` : `${new Intl.NumberFormat('vi-VN').format(BigInt(voucher.discountValue))} ₫`}</dd>
                    <dt className="text-secondary-text">Phạm vi</dt><dd className="text-ink">{voucher.applicability === 'ALL' ? 'Toàn đơn' : voucher.applicability === 'CATEGORY' ? 'Danh mục' : voucher.applicability === 'PRODUCT' ? 'Sản phẩm' : 'Kết hợp'}</dd>
                    <dt className="text-secondary-text">Đã dùng</dt><dd className="text-ink">{voucher.usedCount}{voucher.usageLimit ? `/${voucher.usageLimit}` : ''}</dd>
                  </dl>
                  {actions(voucher)}
                </article>
              ))}
            </div>
            <div className="p-4">
              <ListPagination page={page} pageSize={pageSize} totalItems={totalItems} onPageChange={(p) => void reload(p)} label="voucher" pageSizeOptions={[10, 20, 50]} onPageSizeChange={setPageSize} alwaysShowControls />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
