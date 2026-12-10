import type { ReactNode } from 'react';
import { Armchair } from 'lucide-react';
import { Link, Outlet } from 'react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import ServiceAlert from './ServiceAlert';
import LanguageSwitcher from './LanguageSwitcher';
import ThemeToggle from './ThemeToggle';

interface AuthLayoutProps {
  children?: ReactNode;
  notice?: ReactNode;
}

export default function AuthLayout({ children, notice }: AuthLayoutProps) {
  const { t } = useTranslation(['auth', 'layout', 'common']);
  const { status, message, refreshCurrentAccount } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const retrySession = async () => {
    setRetrying(true);
    try {
      await refreshCurrentAccount();
    } finally {
      setRetrying(false);
    }
  };

  const defaultNotice =
    status === 'error' && message ? (
      <ServiceAlert message={message} onRetry={() => void retrySession()} retrying={retrying} />
    ) : message && status === 'signed-out' ? (
      <p className="session-notice" role="status">
        {message}
      </p>
    ) : null;

  return (
    <main className="page-shell">
      <div className="auth-layout">
        <section className="auth-panel">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <Link className="store-mark" to="/" aria-label={t('layout:storefront.homeAria')}>
              <span className="store-mark-icon" aria-hidden="true">
                <Armchair size={21} strokeWidth={1.5} />
              </span>
              <span>{t('common:appName')}</span>
            </Link>
            <div className="flex items-center gap-1">
              <LanguageSwitcher compact />
              <ThemeToggle compact />
            </div>
          </div>
          {notice ?? defaultNotice}
          {children ?? <Outlet />}
          <p className="auth-footnote">{t('auth:layout.footnote')}</p>
        </section>

        <aside className="interior-art" aria-hidden="true">
          <div className="art-caption">
            <span className="caption-rule" />
            <p>{t('auth:layout.artCaption')}</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
