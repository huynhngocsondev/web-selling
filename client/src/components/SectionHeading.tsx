import type { ReactNode } from 'react';

interface SectionHeadingProps {
  icon: ReactNode;
  title: string;
  titleId?: string;
  description?: string;
  className?: string;
  level?: 'h1' | 'h2';
}

export default function SectionHeading({
  icon,
  title,
  titleId,
  description,
  className = '',
  level = 'h2',
}: SectionHeadingProps) {
  const Heading = level;
  return (
    <div className={`mb-4 flex items-start gap-3 ${className}`}>
      <span
        className="grid size-8 shrink-0 place-items-center rounded-full border border-line-accent text-forest"
        aria-hidden="true"
      >
        {icon}
      </span>
      <div className="min-w-0">
        <Heading
          id={titleId}
          className={
            level === 'h1'
              ? 'm-0 text-3xl font-semibold tracking-tight text-ink sm:text-4xl'
              : 'm-0 text-lg font-semibold leading-snug text-ink'
          }
        >
          {title}
        </Heading>
        {description && <p className="mt-1.5 text-xs leading-5 text-secondary-text">{description}</p>}
      </div>
    </div>
  );
}
