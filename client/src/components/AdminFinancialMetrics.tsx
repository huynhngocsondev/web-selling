import { useTranslation } from 'react-i18next';

interface AdminFinancialMetric {
  label: string;
  value: string;
  description?: string;
  emphasis?: boolean;
}

export default function AdminFinancialMetrics({
  items,
  columns = 'three',
  label,
}: {
  items: AdminFinancialMetric[];
  columns?: 'three' | 'four';
  label?: string;
}) {
  const { t } = useTranslation('common');
  const resolvedLabel = label ?? t('financialMetrics.defaultLabel');
  const gridColumns = columns === 'four' ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3';

  return (
    <dl aria-label={resolvedLabel} className={`grid gap-3 ${gridColumns}`}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0 border border-line bg-surface-muted p-4">
          <dt className="text-xs leading-5 text-secondary-text">{item.label}</dt>
          <dd
            className={`mt-1 break-words text-lg tabular-nums ${item.emphasis ? 'font-semibold text-forest' : 'font-medium text-ink'}`}
          >
            {item.value}
          </dd>
          {item.description && (
            <p className="mt-1 text-xs leading-5 text-secondary-text">{item.description}</p>
          )}
        </div>
      ))}
    </dl>
  );
}
