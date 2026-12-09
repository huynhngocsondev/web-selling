import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

export default function ForbiddenPage({ returnTo }: { returnTo: string }) {
  const { t } = useTranslation('account');
  return (
    <section className="mx-auto max-w-2xl" aria-labelledby="forbidden-heading" role="alert">
      <div className="border-l-4 border-error-border bg-surface-error p-6 sm:p-8">
         <p className="text-sm font-medium text-error-text">{t('forbidden.eyebrow')}</p>
        <h1 id="forbidden-heading" className="mt-2 text-xl font-semibold text-error-strong">
           {t('forbidden.title')}
        </h1>
        <p className="mt-2 text-sm leading-6 text-error-text">
           {t('forbidden.description')}
        </p>
        <Link
          to={returnTo}
          replace
          className="mt-4 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
           {t('forbidden.action')}
        </Link>
      </div>
    </section>
  );
}
