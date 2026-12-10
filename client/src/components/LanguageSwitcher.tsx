import * as React from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AppLanguage } from '../i18n';
import { cn } from '../lib/utils';
import { Button } from './ui/button';

function LanguageFlag({ language }: { language: AppLanguage }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 16"
      className="h-4 w-6 shrink-0 overflow-hidden rounded-sm shadow-sm"
    >
      {language === 'vi' ? (
        <React.Fragment>
          <path fill="#DA251D" d="M0 0h24v16H0z" />
          <path
            fill="#FFFF00"
            d="m12 2.5 1.3 3.9h4.1l-3.3 2.4 1.3 3.9L12 10.3l-3.4 2.4 1.3-3.9-3.3-2.4h4.1z"
          />
        </React.Fragment>
      ) : (
        <React.Fragment>
          <path fill="#012169" d="M0 0h24v16H0z" />
          <path stroke="#FFF" strokeWidth="5" d="m-1-1 26 18M25-1-1 17" />
          <path stroke="#C8102E" strokeWidth="2" d="m-1-1 26 18M25-1-1 17" />
          <path fill="#FFF" d="M9 0h6v16H9zM0 5h24v6H0z" />
          <path fill="#C8102E" d="M10.5 0h3v16h-3zM0 6.5h24v3H0z" />
        </React.Fragment>
      )}
    </svg>
  );
}

export default function LanguageSwitcher({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { i18n, t } = useTranslation('common');
  const current: AppLanguage = i18n.resolvedLanguage?.startsWith('en') ? 'en' : 'vi';
  const next: AppLanguage = current === 'vi' ? 'en' : 'vi';
  const switchLabel = t('language.switchTo', { language: t(`language.${next}`) });

  return (
    <Button
      type="button"
      variant="outline"
      size={compact ? 'icon' : 'default'}
      className={cn('shrink-0', className)}
      aria-label={switchLabel}
      title={switchLabel}
      onClick={() => void i18n.changeLanguage(next)}
    >
      <LanguageFlag language={current} />
      {!compact && (
        <React.Fragment>
          <span aria-hidden="true">{t(`language.${current}`)}</span>
          <ArrowLeftRight aria-hidden="true" className="size-3.5 text-secondary-text" />
        </React.Fragment>
      )}
    </Button>
  );
}
