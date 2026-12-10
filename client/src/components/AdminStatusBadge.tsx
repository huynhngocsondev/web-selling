import type { ReactNode } from 'react';

type BadgeTone = 'neutral' | 'positive' | 'attention' | 'negative';

const toneClass: Record<BadgeTone, string> = {
  neutral: 'border-line-accent bg-surface-muted text-ink',
  positive: 'border-line-success bg-surface-success text-success',
  attention: 'border-line-accent bg-walnut-light/30 text-ink',
  negative: 'border-line-error bg-status-inactive text-status-inactive-ink',
};

export default function AdminStatusBadge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: BadgeTone;
}) {
  return (
    <span
      data-slot="admin-status-badge"
      className={`inline-flex min-h-7 items-center rounded-full border px-2.5 py-1 text-xs font-medium ${toneClass[tone]}`}
    >
      {children}
    </span>
  );
}
