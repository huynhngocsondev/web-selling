import { useEffect, useState } from 'react';
import { ArrowUpRight, LayoutDashboard, Package, ShoppingCart, Users, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { getAdminDashboard, type AdminDashboardData } from '../api';
import SectionHeading from '../components/SectionHeading';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import { Button } from '../components/ui/button';
import { formatNumber, formatVnd } from '../lib/format';
import i18n from '../i18n';
const kpiKeyByLabel = {
  'Tổng đơn hàng': 'totalOrders',
  'Doanh thu': 'revenue',
  'Khách hàng mới': 'newCustomers',
  'Sản phẩm bán ra': 'productsSold',
} as const;

function statusLabel(code: string): string {
  const known = [
    'PENDING_PAYMENT',
    'CONFIRMED',
    'PROCESSING',
    'SHIPPING',
    'COMPLETED',
    'CANCELLED',
    'EXPIRED',
  ];
  return known.includes(code) ? i18n.t(`admin:dashboard.statusLabel.${code}` as never) : code;
}

function formatMoneyLabel(value: string): string {
  return /^(?:\d{1,3}(?:\.\d{3})*|\d+) ₫$/.test(value) ? formatVnd(value.replace(/[. ₫]/g, '')) : value;
}

function StatCard({ kpi }: { kpi: AdminDashboardData['kpis'][number] }) {
  const { t } = useTranslation('admin');
  const icons = {
    'Tổng đơn hàng': ShoppingCart,
    'Doanh thu': Wallet,
    'Khách hàng mới': Users,
    'Sản phẩm bán ra': Package,
  };
  const Icon = icons[kpi.label as keyof typeof icons] ?? ShoppingCart;
  const colors = {
    'Tổng đơn hàng': 'text-chart-revenue',
    'Doanh thu': 'text-success',
    'Khách hàng mới': 'text-violet-600 dark:text-role-ink',
    'Sản phẩm bán ra': 'text-orange-600 dark:text-warning',
  };
  const key = kpiKeyByLabel[kpi.label as keyof typeof kpiKeyByLabel];
  const label = key ? t(`dashboard.kpi.${key}` as never) : kpi.label;
  const numeric = /^(?:\d{1,3}(?:\.\d{3})*|\d+)$/.test(kpi.value);
  const value =
    key === 'revenue'
      ? formatMoneyLabel(kpi.value)
      : numeric
        ? formatNumber(kpi.value.replace(/\./g, ''))
        : kpi.value;
  return (
    <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-secondary-text">{label}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{value}</p>
          <p className={`mt-2 text-sm font-medium ${kpi.positive ? 'text-success' : 'text-error'}`}>
            {t('dashboard.vsPrevious', { change: kpi.change })}
          </p>
        </div>
        <span
          className={`grid size-11 shrink-0 place-items-center rounded-xl bg-surface-muted ${colors[kpi.label as keyof typeof colors] ?? 'text-chart-revenue'}`}
        >
          <Icon className="size-5" aria-hidden="true" />
        </span>
      </div>
    </article>
  );
}

function shortLabel(label: string, locale: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(label)) {
    return new Date(`${label}T00:00:00.000Z`).toLocaleDateString(locale, {
      day: '2-digit',
      month: '2-digit',
    });
  }
  return label;
}

function RevenueChart({ data }: { data: AdminDashboardData['revenue'] }) {
  const { t, i18n } = useTranslation('admin');
  const locale = i18n.language.startsWith('en') ? 'en-US' : 'vi-VN';
  const width = 560;
  const height = 240;
  const padding = 28;
  const bottom = 34;
  const max = Math.max(...data.flatMap((item) => [item.current, item.previous]), 1);
  const x = (index: number) => padding + (index * (width - padding * 2)) / Math.max(data.length - 1, 1);
  const y = (value: number) => height - bottom - (value / max) * (height - padding - bottom);
  const currentPath = data
    .map((item, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(item.current)}`)
    .join(' ');
  const previousPath = data
    .map((item, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(item.previous)}`)
    .join(' ');
  const labelStep = Math.max(1, Math.ceil(data.length / 8));
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-64 w-full"
      role="img"
      aria-label={t('dashboard.revenueChartAria')}
    >
      <line
        x1={padding}
        y1={height - bottom}
        x2={width - padding}
        y2={height - bottom}
        stroke="currentColor"
        className="text-line"
      />
      <line
        x1={padding}
        y1={padding}
        x2={padding}
        y2={height - bottom}
        stroke="currentColor"
        className="text-line"
      />
      <path
        d={previousPath}
        fill="none"
        className="stroke-chart-previous"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={currentPath}
        fill="none"
        className="stroke-chart-revenue"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {data.map((item, index) => (
        <text
          key={item.label}
          x={x(index)}
          y={height - 8}
          textAnchor="middle"
          className={`fill-secondary-text text-[10px] ${index % labelStep === 0 ? '' : 'opacity-0'}`}
        >
          {shortLabel(item.label, locale)}
        </text>
      ))}
    </svg>
  );
}

function OrderStatusChart({ slices, total }: { slices: AdminDashboardData['orderStatus']; total: number }) {
  const { t, i18n } = useTranslation('admin');
  const locale = i18n.language.startsWith('en') ? 'en-US' : 'vi-VN';
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const slicesWithColors = slices.map((slice) => ({
    ...slice,
    color: `color-mix(in srgb, ${slice.color} var(--chart-status-strength), var(--ink))`,
  }));
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <svg
        viewBox="0 0 120 120"
        className="size-40 shrink-0"
        role="img"
        aria-label={t('dashboard.orderStatusAria')}
      >
        <circle cx="60" cy="60" r={radius} fill="none" className="stroke-chart-track" strokeWidth="14" />
        {slicesWithColors.map((slice) => {
          const length = (slice.value / Math.max(total, 1)) * circumference;
          const circle = (
            <circle
              key={slice.label}
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={slice.color}
              strokeWidth="14"
              strokeDasharray={`${length} ${circumference - length}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 60 60)"
            />
          );
          offset += length;
          return circle;
        })}
        <text x="60" y="56" textAnchor="middle" className="fill-ink text-lg font-semibold">
          {total.toLocaleString(locale)}
        </text>
        <text x="60" y="72" textAnchor="middle" className="fill-secondary-text text-[10px]">
          {t('dashboard.ordersUnit')}
        </text>
      </svg>
      <ul className="grid w-full gap-2 text-sm">
        {slicesWithColors.map((slice) => (
          <li key={slice.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span className="size-3 rounded-full" style={{ backgroundColor: slice.color }} />
              {statusLabel(slice.label)}
            </span>
            <span className="tabular-nums text-secondary-text">
              {slice.value.toLocaleString(locale)} ({Math.round((slice.value / Math.max(total, 1)) * 100)}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const statusTone: Record<string, string> = {
  COMPLETED: 'bg-emerald-50 text-emerald-700 dark:bg-surface-success dark:text-success',
  PROCESSING: 'bg-blue-50 text-blue-700 dark:bg-surface-muted dark:text-chart-revenue',
  SHIPPING: 'bg-amber-50 text-amber-700 dark:bg-surface-warning dark:text-warning',
  CANCELLED: 'bg-red-50 text-red-700 dark:bg-surface-error dark:text-error',
};
const neutralStatusTone = 'bg-slate-50 text-slate-700 dark:bg-surface-muted dark:text-secondary-text';

export default function AdminDashboardPage() {
  const { t, i18n } = useTranslation('admin');
  const locale = i18n.language.startsWith('en') ? 'en-US' : 'vi-VN';
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);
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
    void getAdminDashboard(bounds)
      .then((result) => {
        if (current) setData(result);
      })
      .catch((caught: unknown) => {
        if (current) setError(caught instanceof Error ? caught.message : t('dashboard.loadErrorFallback'));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [t, appliedFrom, appliedTo]);

  return (
    <section aria-labelledby="admin-dashboard-heading" className="grid min-w-0 gap-6">
      <header className="flex flex-col gap-4 border-b border-border pb-6">
        <div>
          <SectionHeading
            level="h1"
            icon={<LayoutDashboard className="size-4" />}
            titleId="admin-dashboard-heading"
            title={t('dashboard.title')}
            description={t('dashboard.description')}
            className="mb-0"
          />
          <p className="mt-2 text-sm text-secondary-text">{t('dashboard.live')}</p>
        </div>
        <form
          className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-line bg-surface p-4 shadow-sm"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedFrom(customFrom);
            setAppliedTo(customTo);
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              onClick={() => {
                const to = new Date().toISOString().slice(0, 10);
                const from = to;
                setCustomFrom(from);
                setCustomTo(to);
                setAppliedFrom(from);
                setAppliedTo(to);
              }}
            >
              {t('dashboard.today')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              onClick={() => {
                const now = new Date();
                const to = now.toISOString().slice(0, 10);
                const from = new Date(now);
                from.setDate(from.getDate() - 6);
                setCustomFrom(from.toISOString().slice(0, 10));
                setCustomTo(to);
                setAppliedFrom(from.toISOString().slice(0, 10));
                setAppliedTo(to);
              }}
            >
              {t('dashboard.last7')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              onClick={() => {
                const now = new Date();
                const to = now.toISOString().slice(0, 10);
                const from = new Date(now);
                from.setDate(from.getDate() - 29);
                setCustomFrom(from.toISOString().slice(0, 10));
                setCustomTo(to);
                setAppliedFrom(from.toISOString().slice(0, 10));
                setAppliedTo(to);
              }}
            >
              {t('dashboard.last30')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              onClick={() => {
                const now = new Date();
                const from = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
                const to = now.toISOString().slice(0, 10);
                setCustomFrom(from.toISOString().slice(0, 10));
                setCustomTo(to);
                setAppliedFrom(from.toISOString().slice(0, 10));
                setAppliedTo(to);
              }}
            >
              {t('dashboard.thisMonth')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              onClick={() => {
                const now = new Date();
                const from = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
                const toLast = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 0));
                setCustomFrom(from.toISOString().slice(0, 10));
                setCustomTo(toLast.toISOString().slice(0, 10));
                setAppliedFrom(from.toISOString().slice(0, 10));
                setAppliedTo(toLast.toISOString().slice(0, 10));
              }}
            >
              {t('dashboard.lastMonth')}
            </Button>
          </div>
          <span aria-hidden="true" className="hidden self-center text-line sm:inline">
            |
          </span>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm text-ink">
              {t('dashboard.fromDate')}
              <input
                type="date"
                className="min-h-10 rounded-md border border-line bg-surface px-3"
                value={customFrom}
                onChange={(event) => setCustomFrom(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm text-ink">
              {t('dashboard.toDate')}
              <input
                type="date"
                className="min-h-10 rounded-md border border-line bg-surface px-3"
                value={customTo}
                onChange={(event) => setCustomTo(event.target.value)}
              />
            </label>
          </div>
          <Button type="submit" variant="outline" className="min-h-10">
            {t('dashboard.search')}
          </Button>
        </form>
      </header>

      {error && <FormMessage title={t('dashboard.loadErrorTitle')} message={error} />}
      {loading && <LoadingStatus>{t('dashboard.loading')}</LoadingStatus>}

      {!loading && data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {data.kpis.map((kpi) => (
              <StatCard key={kpi.label} kpi={kpi} />
            ))}
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(20rem,0.85fr)]">
            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-ink">{t('dashboard.revenueChart')}</h2>
                <span className="text-sm text-secondary-text">
                  {t('dashboard.currentPeriod')} · {t('dashboard.previousPeriod')}
                </span>
              </div>
              <RevenueChart data={data.revenue} />
              <div className="mt-3 flex flex-wrap gap-4 text-sm text-secondary-text">
                <span className="flex items-center gap-2">
                  <span className="size-3 rounded-full bg-chart-revenue" />
                  {t('dashboard.currentPeriod')}
                </span>
                <span className="flex items-center gap-2">
                  <span className="size-3 rounded-full bg-chart-previous" />
                  {t('dashboard.previousPeriod')}
                </span>
              </div>
            </article>
            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              <h2 className="text-lg font-semibold text-ink">{t('dashboard.orderStatusChart')}</h2>
              <p className="mt-1 text-sm text-secondary-text">
                {t('dashboard.totalOrders', { count: data.totalOrders.toLocaleString(locale) })}
              </p>
              <div className="mt-4">
                <OrderStatusChart slices={data.orderStatus} total={data.totalOrders} />
              </div>
            </article>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-ink">{t('dashboard.recentOrders')}</h2>
                <Link
                  to="/admin/orders"
                  className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-forest underline underline-offset-4"
                >
                  {t('dashboard.viewAll')} <ArrowUpRight className="size-4" />
                </Link>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-secondary-text">
                      <th className="py-2 pr-3 font-medium">{t('dashboard.orderCode')}</th>
                      <th className="py-2 px-3 font-medium">{t('dashboard.customer')}</th>
                      <th className="py-2 px-3 text-right font-medium">{t('dashboard.total')}</th>
                      <th className="py-2 px-3 font-medium">{t('dashboard.status')}</th>
                      <th className="py-2 pl-3 text-right font-medium">{t('dashboard.time')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.recentOrders.map((order) => (
                      <tr key={order.id}>
                        <th scope="row" className="py-3 pr-3 font-medium text-ink">
                          {order.id}
                        </th>
                        <td className="py-3 px-3 text-secondary-text">{order.customer}</td>
                        <td className="py-3 px-3 text-right tabular-nums text-ink">
                          {formatMoneyLabel(order.total)}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusTone[order.status] ?? neutralStatusTone}`}
                          >
                            {statusLabel(order.status)}
                          </span>
                        </td>
                        <td className="py-3 pl-3 text-right text-secondary-text">{order.time}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-ink">{t('dashboard.bestSellers')}</h2>
                <Link
                  to="/admin/catalog/products"
                  className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-forest underline underline-offset-4"
                >
                  {t('dashboard.manageProducts')} <ArrowUpRight className="size-4" />
                </Link>
              </div>
              <ol className="mt-4 grid gap-4">
                {data.bestSellers.map((product) => (
                  <li key={product.rank} className="grid gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-muted text-sm font-semibold text-forest">
                          {product.rank}
                        </span>
                        <span className="truncate font-medium text-ink">{product.name}</span>
                      </div>
                      <span className="shrink-0 text-sm tabular-nums text-secondary-text">
                        {t('dashboard.sold', { count: product.sold.toLocaleString(locale) })}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full bg-chart-revenue"
                        style={{ width: `${product.progress}%` }}
                      />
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
