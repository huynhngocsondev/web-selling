import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PackageSearch } from 'lucide-react';
import { listOrdersInTransit } from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { readPositivePage } from '../lib/list-query';
import { formatVnd } from '../payments/admin-financial-utils';

export default function InventoryInTransitPage() {
  const [search, setSearch] = useSearchParams();
  const q = search.get('q') ?? '';
  const state = search.get('state') ?? 'UNRESOLVED';
  const page = readPositivePage(search.get('page'));
  const [draftQ, setDraftQ] = useState(q);
  const [draftState, setDraftState] = useState(state);
  const [data, setData] = useState<Awaited<ReturnType<typeof listOrdersInTransit>> | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setDraftQ(q);
    setDraftState(state);
  }, [q, state]);
  useEffect(() => {
    if (search.get('page') === String(page)) return;
    const next = new URLSearchParams(search);
    next.set('page', String(page));
    setSearch(next, { replace: true });
  }, [search, setSearch, page]);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    setData(null);
    const params = new URLSearchParams({ state, page: String(page), ...(q ? { q } : {}) });
    void listOrdersInTransit(params)
      .then((result) => {
        if (!current) return;
        setData(result);
        if (result.page !== page)
          setSearch(new URLSearchParams({ state, page: String(result.page), ...(q ? { q } : {}) }), {
            replace: true,
          });
      })
      .catch((caught: unknown) => {
        if (current) setError(caught instanceof Error ? caught.message : 'Chưa tải được hàng chờ đối chiếu.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [q, state, page, reload, setSearch]);
  function apply(event: FormEvent) {
    event.preventDefault();
    setSearch(
      new URLSearchParams({ state: draftState, page: '1', ...(draftQ.trim() ? { q: draftQ.trim() } : {}) }),
    );
  }
  function move(next: number) {
    setSearch(new URLSearchParams({ state, page: String(next), ...(q ? { q } : {}) }));
  }
  return (
    <section className="min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div>
          <SectionHeading
            icon={<PackageSearch className="size-4" />}
            level="h1"
            title="Hàng đã xuất chờ đối chiếu"
            description="Đối chiếu từ phiếu xuất và đơn hàng. Xác nhận mất hoặc tìm lại ở chi tiết đơn, không tạo phiếu vận chuyển mới."
            className="mb-0"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/inventory/costs"
            className="inline-flex min-h-11 items-center border border-line-hover bg-surface px-3 text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:border-forest hover:bg-surface-muted hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Giá vốn tồn kho
          </Link>
          <Button variant="outline" type="button" onClick={() => setReload((value) => value + 1)}>
            Tải lại
          </Button>
        </div>
      </header>
      <form
        className="mt-6 flex flex-wrap items-end gap-3 border border-border bg-surface p-4 sm:p-5"
        onSubmit={apply}
      >
        <label className="grid gap-1 text-sm text-ink">
          Mã đơn
          <Input value={draftQ} maxLength={100} onChange={(event) => setDraftQ(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm text-ink">
          Trạng thái đối chiếu
          <select
            className="min-h-11 rounded-md border border-line bg-surface px-3 focus-visible:outline-2 focus-visible:outline-ring"
            value={draftState}
            onChange={(event) => setDraftState(event.target.value)}
          >
            <option value="UNRESOLVED">Còn cần xử lý</option>
            <option value="RESOLVED">Đã đối chiếu</option>
            <option value="">Tất cả</option>
          </select>
        </label>
        <Button variant="outline" type="submit">
          Tìm kiếm
        </Button>
      </form>
      {loading && <LoadingStatus>Đang đối chiếu phiếu xuất…</LoadingStatus>}
      {error && (
        <FormMessage
          title="Chưa tải được"
          message={error}
          className="mt-4"
          action={
            <Button type="button" variant="outline" onClick={() => setReload((value) => value + 1)}>
              Thử lại
            </Button>
          }
        />
      )}
      {!loading && data && (
        <div aria-live="polite" className="mt-5">
          {data.items.length === 0 ? (
            <p role="status" className="border-y border-line py-4 text-sm text-secondary-text">
              Không có đơn phù hợp. Kiểm tra bộ lọc hoặc mã đơn.
            </p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {data.items.map((entry) => (
                <li
                  key={entry.orderId}
                  className="grid gap-2 py-4 text-sm md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]"
                >
                  <div>
                    <Link
                      to={`/admin/orders/${entry.orderId}`}
                      className="font-semibold text-forest underline underline-offset-4"
                    >
                      {entry.orderCode}
                    </Link>
                    <p className="mt-1 text-secondary-text">
                      Trạng thái:{' '}
                      {entry.status === 'CANCELLED'
                        ? 'Giao thất bại'
                        : entry.status === 'SHIPPING'
                          ? 'Đang giao'
                          : 'Đã giao'}
                    </p>
                  </div>
                  <ul className="grid gap-2">
                    {entry.items.map((item) => (
                      <li key={item.orderItemId} className="break-words border-l border-line pl-3">
                        <strong className="break-all">{item.sku}</strong>
                        <p>
                          Chưa đối chiếu: {item.unresolvedQty} · Còn mất: {item.lostQty}
                        </p>
                        <p>
                          Giá trị chưa đối chiếu:{' '}
                          {item.unresolvedCostVnd === null
                            ? 'Chưa đủ dữ liệu'
                            : formatVnd(item.unresolvedCostVnd)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {data.totalPages > 1 && (
            <nav aria-label="Phân trang hàng đang giao" className="mt-4 flex items-center gap-3 text-sm">
              <Button
                variant="outline"
                type="button"
                disabled={data.page <= 1}
                onClick={() => move(data.page - 1)}
              >
                Trước
              </Button>
              <span>
                Trang {data.page}/{data.totalPages}
              </span>
              <Button
                variant="outline"
                type="button"
                disabled={data.page >= data.totalPages}
                onClick={() => move(data.page + 1)}
              >
                Sau
              </Button>
            </nav>
          )}
        </div>
      )}
    </section>
  );
}
