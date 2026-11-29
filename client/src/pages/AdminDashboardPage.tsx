import { useEffect, useState } from 'react';
import { ArrowUpRight, LayoutDashboard, Package, ShoppingCart, Users, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { getAdminDashboard, type AdminDashboardData } from '../api';
import SectionHeading from '../components/SectionHeading';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';




function StatCard({ kpi }: { kpi: AdminDashboardData['kpis'][number] }) {
  const icons = { 'Tổng đơn hàng': ShoppingCart, 'Doanh thu': Wallet, 'Khách hàng mới': Users, 'Sản phẩm bán ra': Package };
  const Icon = icons[kpi.label as keyof typeof icons] ?? ShoppingCart;
  const colors = { 'Tổng đơn hàng': 'text-blue-600', 'Doanh thu': 'text-emerald-600', 'Khách hàng mới': 'text-violet-600', 'Sản phẩm bán ra': 'text-orange-600' };
  return (
    <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-secondary-text">{kpi.label}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{kpi.value}</p>
          <p className={`mt-2 text-sm font-medium ${kpi.positive ? 'text-emerald-600' : 'text-red-600'}`}>{kpi.change} so với kỳ trước</p>
        </div>
        <span className={`grid size-11 shrink-0 place-items-center rounded-xl bg-surface-muted ${colors[kpi.label as keyof typeof colors] ?? 'text-blue-600'}`}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
      </div>
    </article>
  );
}

function shortLabel(label: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(label)) return `${label.slice(8, 10)}/${label.slice(5, 7)}`;
  return label;
}

function RevenueChart({ data }: { data: AdminDashboardData['revenue'] }) {
  const width = 560;
  const height = 240;
  const padding = 28;
  const bottom = 34;
  const max = Math.max(...data.flatMap((item) => [item.current, item.previous]), 1);
  const x = (index: number) => padding + (index * (width - padding * 2)) / Math.max(data.length - 1, 1);
  const y = (value: number) => height - bottom - (value / max) * (height - padding - bottom);
  const currentPath = data.map((item, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(item.current)}`).join(' ');
  const previousPath = data.map((item, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(item.previous)}`).join(' ');
  const labelStep = Math.max(1, Math.ceil(data.length / 8));
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-64 w-full" role="img" aria-label="Biểu đồ doanh thu">
      <line x1={padding} y1={height - bottom} x2={width - padding} y2={height - bottom} stroke="currentColor" className="text-line" />
      <line x1={padding} y1={padding} x2={padding} y2={height - bottom} stroke="currentColor" className="text-line" />
      <path d={previousPath} fill="none" stroke="#93c5fd" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d={currentPath} fill="none" stroke="#2563eb" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {data.map((item, index) => (
        <text key={item.label} x={x(index)} y={height - 8} textAnchor="middle" className={`fill-secondary-text text-[10px] ${index % labelStep === 0 ? '' : 'opacity-0'}`}>
          {shortLabel(item.label)}
        </text>
      ))}
    </svg>
  );
}

function OrderStatusChart({ slices, total }: { slices: AdminDashboardData['orderStatus']; total: number }) {
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <svg viewBox="0 0 120 120" className="size-40 shrink-0" role="img" aria-label="Tỷ lệ đơn hàng">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="#e5e7eb" strokeWidth="14" />
        {slices.map((slice) => {
          const length = (slice.value / Math.max(total, 1)) * circumference;
          const circle = <circle key={slice.label} cx="60" cy="60" r={radius} fill="none" stroke={slice.color} strokeWidth="14"
            strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} transform="rotate(-90 60 60)" />;
          offset += length;
          return circle;
        })}
        <text x="60" y="56" textAnchor="middle" className="fill-ink text-lg font-semibold">{total.toLocaleString('vi-VN')}</text>
        <text x="60" y="72" textAnchor="middle" className="fill-secondary-text text-[10px]">đơn</text>
      </svg>
      <ul className="grid w-full gap-2 text-sm">
        {slices.map((slice) => (
          <li key={slice.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><span className="size-3 rounded-full" style={{ backgroundColor: slice.color }} />{slice.label}</span>
            <span className="tabular-nums text-secondary-text">{slice.value.toLocaleString('vi-VN')} ({Math.round((slice.value / Math.max(total, 1)) * 100)}%)</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const statusTone: Record<string, string> = {
  'COMPLETED': 'bg-emerald-50 text-emerald-700',
  'PROCESSING': 'bg-blue-50 text-blue-700',
  'SHIPPING': 'bg-amber-50 text-amber-700',
  'CANCELLED': 'bg-red-50 text-red-700',
  'PENDING_PAYMENT': 'bg-slate-50 text-slate-700',
};

export default function AdminDashboardPage() {
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(); thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);
  const [customFrom, setCustomFrom] = useState(thirtyDaysAgo.toISOString().slice(0, 10));
  const [customTo, setCustomTo] = useState(today);
  const [appliedFrom, setAppliedFrom] = useState(thirtyDaysAgo.toISOString().slice(0, 10));
  const [appliedTo, setAppliedTo] = useState(today);
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    const bounds = { from: appliedFrom, to: appliedTo };
    void getAdminDashboard(bounds).then((result) => {
      if (current) setData(result);
    }).catch((caught: unknown) => {
      if (current) setError(caught instanceof Error ? caught.message : 'Chưa tải được dữ liệu tổng quan.');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [appliedFrom, appliedTo]);

  return (
    <section aria-labelledby="admin-dashboard-heading" className="grid min-w-0 gap-6">
      <header className="flex flex-col gap-4 border-b border-border pb-6">
        <div>
          <SectionHeading level="h1" icon={<LayoutDashboard className="size-4" />} titleId="admin-dashboard-heading"
            title="Thống kê tổng quan" description="Tổng hợp tình hình kinh doanh của cửa hàng." className="mb-0" />
          <p className="mt-2 text-sm text-secondary-text">Dữ liệu thật từ backend, cập nhật theo kỳ đã chọn.</p>
        </div>
        <form className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-line bg-surface p-4 shadow-sm" onSubmit={(event) => {
          event.preventDefault();
          setAppliedFrom(customFrom);
          setAppliedTo(customTo);
        }}>
          <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => {
            const to = new Date().toISOString().slice(0, 10);
            const from = to;
            setCustomFrom(from); setCustomTo(to); setAppliedFrom(from); setAppliedTo(to);
          }}>Hôm nay</Button>
          <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => {
            const now = new Date();
            const to = now.toISOString().slice(0, 10);
            const from = new Date(now); from.setDate(from.getDate() - 6);
            setCustomFrom(from.toISOString().slice(0, 10)); setCustomTo(to); setAppliedFrom(from.toISOString().slice(0, 10)); setAppliedTo(to);
          }}>7 ngày</Button>
          <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => {
            const now = new Date();
            const to = now.toISOString().slice(0, 10);
            const from = new Date(now); from.setDate(from.getDate() - 29);
            setCustomFrom(from.toISOString().slice(0, 10)); setCustomTo(to); setAppliedFrom(from.toISOString().slice(0, 10)); setAppliedTo(to);
          }}>30 ngày</Button>
          <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => {
            const now = new Date();
            const from = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
            const to = now.toISOString().slice(0, 10);
            setCustomFrom(from.toISOString().slice(0, 10)); setCustomTo(to); setAppliedFrom(from.toISOString().slice(0, 10)); setAppliedTo(to);
          }}>Tháng này</Button>
          <Button type="button" variant="outline" size="sm" className="min-h-10" onClick={() => {
            const now = new Date();
            const from = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
            const toLast = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 0));
            setCustomFrom(from.toISOString().slice(0, 10)); setCustomTo(toLast.toISOString().slice(0, 10)); setAppliedFrom(from.toISOString().slice(0, 10)); setAppliedTo(toLast.toISOString().slice(0, 10));
          }}>Tháng trước</Button>
          </div>
          <span aria-hidden="true" className="hidden self-center text-slate-300 sm:inline">|</span>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm text-ink">Từ ngày<input type="date" className="min-h-10 rounded-md border border-line bg-surface px-3" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} /></label>
            <label className="grid gap-1 text-sm text-ink">Đến ngày<input type="date" className="min-h-10 rounded-md border border-line bg-surface px-3" value={customTo} onChange={(event) => setCustomTo(event.target.value)} /></label>
          </div>
          <Button type="submit" variant="outline" className="min-h-10">Tìm kiếm</Button>
        </form>
      </header>

      {error && <FormMessage title="Chưa tải được dữ liệu" message={error} />}
      {loading && <LoadingStatus>Đang tải dữ liệu tổng quan…</LoadingStatus>}

      {!loading && data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {data.kpis.map((kpi) => <StatCard key={kpi.label} kpi={kpi} />)}
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(20rem,0.85fr)]">
            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-ink">Biểu đồ doanh thu</h2>
                <span className="text-sm text-secondary-text">Kỳ hiện tại và kỳ trước</span>
              </div>
              <RevenueChart data={data.revenue} />
              <div className="mt-3 flex flex-wrap gap-4 text-sm text-secondary-text">
                <span className="flex items-center gap-2"><span className="size-3 rounded-full bg-blue-600" />Kỳ hiện tại</span>
                <span className="flex items-center gap-2"><span className="size-3 rounded-full bg-blue-300" />Kỳ trước</span>
              </div>
            </article>
            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-ink">Tỷ lệ đơn hàng</h2>
              <p className="mt-1 text-sm text-secondary-text">Tổng {data.totalOrders.toLocaleString('vi-VN')} đơn</p>
              <div className="mt-4"><OrderStatusChart slices={data.orderStatus} total={data.totalOrders} /></div>
            </article>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-ink">Đơn hàng gần đây</h2>
                <Link to="/admin/orders" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-forest underline underline-offset-4">Xem tất cả <ArrowUpRight className="size-4" /></Link>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
                  <thead><tr className="border-b border-line text-secondary-text">
                    <th className="py-2 pr-3 font-medium">Mã đơn</th>
                    <th className="py-2 px-3 font-medium">Khách hàng</th>
                    <th className="py-2 px-3 text-right font-medium">Tổng tiền</th>
                    <th className="py-2 px-3 font-medium">Trạng thái</th>
                    <th className="py-2 pl-3 text-right font-medium">Thời gian</th>
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.recentOrders.map((order) => (
                      <tr key={order.id}>
                        <th scope="row" className="py-3 pr-3 font-medium text-ink">{order.id}</th>
                        <td className="py-3 px-3 text-secondary-text">{order.customer}</td>
                        <td className="py-3 px-3 text-right tabular-nums text-ink">{order.total}</td>
                        <td className="py-3 px-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusTone[order.status] ?? 'bg-slate-50 text-slate-700'}`}>{order.status}</span></td>
                        <td className="py-3 pl-3 text-right text-secondary-text">{order.time}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-ink">Sản phẩm bán chạy</h2>
                <Link to="/admin/catalog/products" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-forest underline underline-offset-4">Quản lý sản phẩm <ArrowUpRight className="size-4" /></Link>
              </div>
              <ol className="mt-4 grid gap-4">
                {data.bestSellers.map((product) => (
                  <li key={product.rank} className="grid gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-muted text-sm font-semibold text-forest">{product.rank}</span>
                        <span className="truncate font-medium text-ink">{product.name}</span>
                      </div>
                      <span className="shrink-0 text-sm tabular-nums text-secondary-text">{product.sold} đã bán</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
                      <div className="h-full rounded-full bg-blue-600" style={{ width: `${product.progress}%` }} />
                    </div>
                  </li>
                ))}
              </ol>
            </article>
          </div>
        </>
      )}
    </section>
  );
}
