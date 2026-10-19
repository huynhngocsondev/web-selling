import type { ReactNode } from 'react';
import { Armchair } from 'lucide-react';
import { Link, Outlet } from 'react-router';
import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import ServiceAlert from './ServiceAlert';

interface AuthLayoutProps {
  children?: ReactNode;
  notice?: ReactNode;
}

export default function AuthLayout({ children, notice }: AuthLayoutProps) {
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

  const defaultNotice = status === 'error' && message
    ? <ServiceAlert message={message} onRetry={() => void retrySession()} retrying={retrying} />
    : message && status === 'signed-out'
      ? <p className="session-notice" role="status">{message}</p>
      : null;

  return (
    <main className="page-shell">
      <div className="auth-layout">
        <section className="auth-panel">
          <Link className="store-mark" to="/" aria-label="Trang chủ nội thất">
            <span className="store-mark-icon" aria-hidden="true"><Armchair size={21} strokeWidth={1.5} /></span>
            <span>Nội thất</span>
          </Link>
          {notice ?? defaultNotice}
          {children ?? <Outlet />}
          <p className="auth-footnote">Một không gian được sắp đặt theo cách của bạn.</p>
        </section>

        <aside className="interior-art" aria-hidden="true">
          <div className="art-caption">
            <span className="caption-rule" />
            <p>Chạm vào chất liệu, cảm nhận sự an yên.</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
