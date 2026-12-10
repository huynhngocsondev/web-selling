import type { BusinessReportDto } from '../api';
import { useTranslation } from 'react-i18next';
import { formatVnd } from '../payments/admin-financial-utils';
import { resolveLocale } from '../lib/format';

type Chart = BusinessReportDto['chart'];
type GroupBy = Chart['groupBy'];

function displayLabel(key: string, groupBy: GroupBy): string {
  if (groupBy === 'day')
    return resolveLocale() === 'en-US'
      ? `${key.slice(5, 7)}/${key.slice(8, 10)}`
      : `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  if (groupBy === 'month') return `${key.slice(5, 7)}/${key.slice(2, 4)}`;
  return key;
}

export default function BusinessReportChart({ chart }: { chart: Chart }) {
  const { t } = useTranslation('report');
  const period = t(`chart.period.${chart.groupBy}`);
  const items = chart.items.map((item) => ({
    ...item,
    revenue: BigInt(item.allNetRevenueVnd),
    profit: BigInt(item.knownCostGrossProfitVnd),
  }));
  const max = items.reduce((largest, item) => {
    for (const value of [item.revenue, item.profit]) {
      const magnitude = value < 0n ? -value : value;
      if (magnitude > largest) largest = magnitude;
    }
    return largest;
  }, 1n);
  const min = items.reduce((smallest, item) => {
    for (const value of [item.revenue, item.profit]) {
      if (value < smallest) smallest = value;
    }
    return smallest;
  }, 0n);
  const range = max - (min < 0n ? min : 0n) || 1n;
  const width = 640;
  const height = 260;
  const padding = 32;
  const bottom = 36;
  const x = (index: number) => padding + (index * (width - padding * 2)) / Math.max(items.length - 1, 1);
  const y = (value: bigint) =>
    height - bottom - (Number(value - (min < 0n ? min : 0n)) / Number(range)) * (height - padding - bottom);
  const revenuePath = items
    .map((item, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(item.revenue)}`)
    .join(' ');
  const profitPath = items
    .map((item, index) => `${index === 0 ? 'M' : 'L'} ${x(index)} ${y(item.profit)}`)
    .join(' ');
  const labelStep = Math.max(1, Math.ceil(items.length / 10));

  return (
    <section className="border border-line bg-surface p-4 sm:p-5" aria-labelledby="report-chart-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="report-chart-heading" className="font-semibold text-ink">
          {t('chart.title', { period })}
        </h2>
        <p className="text-xs text-secondary-text">{t('chart.description')}</p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-secondary-text">
        <span className="inline-flex items-center gap-2">
          <span className="size-3 rounded-full bg-chart-revenue" aria-hidden="true" />
          {t('chart.netRevenue')}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="size-3 rounded-full bg-chart-profit" aria-hidden="true" />
          {t('chart.knownCostProfit')}
        </span>
      </div>
      {items.length === 0 ? (
        <p role="status" className="mt-4 border-y border-line py-4 text-sm text-secondary-text">
          {t('chart.empty')}
        </p>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="mt-4 h-64 w-full"
            role="img"
            aria-label={t('chart.ariaLabel')}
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
              d={revenuePath}
              fill="none"
              className="stroke-chart-revenue"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={profitPath}
              fill="none"
              className="stroke-chart-profit"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {items.map((item, index) => (
              <text
                key={item.key}
                x={x(index)}
                y={height - 8}
                textAnchor="middle"
                className={`fill-secondary-text text-[10px] ${index % labelStep === 0 ? '' : 'opacity-0'}`}
              >
                {displayLabel(item.key, chart.groupBy)}
              </text>
            ))}
          </svg>
          <p className="mt-2 text-xs text-secondary-text">
            {t('chart.maxScale', { value: formatVnd(max.toString()) })}
          </p>
          <table className="sr-only">
            <caption>{t('chart.caption', { period })}</caption>
            <thead>
              <tr>
                <th scope="col">{t('chart.periodColumn')}</th>
                <th scope="col">{t('chart.netRevenue')}</th>
                <th scope="col">{t('chart.knownCostProfit')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.key}>
                  <th scope="row">{item.label}</th>
                  <td>{formatVnd(item.allNetRevenueVnd)}</td>
                  <td>{formatVnd(item.knownCostGrossProfitVnd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
