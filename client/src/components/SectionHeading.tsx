import type { ReactNode } from 'react';

interface SectionHeadingProps {
  icon: ReactNode;
  title: string;
  titleId?: string;
  description?: string;
  className?: string;
}

export default function SectionHeading({ icon, title, titleId, description, className = '' }: SectionHeadingProps) {
  return (
    <div className={`mb-4 flex items-start gap-3 ${className}`}>
      <span className="grid size-8 shrink-0 place-items-center rounded-full border border-line-accent text-forest" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <h2 id={titleId} className="m-0 text-lg font-semibold leading-snug text-ink">{title}</h2>
        {description && <p className="mt-1.5 text-xs leading-5 text-secondary-text">{description}</p>}
      </div>
    </div>
  );
}
