import type { ReactNode } from 'react';
import { Armchair } from 'lucide-react';

interface AuthLayoutProps {
  children: ReactNode;
  notice?: ReactNode;
}

export default function AuthLayout({ children, notice }: AuthLayoutProps) {
  return (
    <main className="page-shell">
      <div className="auth-layout">
        <section className="auth-panel">
          <a className="store-mark" href="/" aria-label="Trang chủ nội thất">
            <span className="store-mark-icon" aria-hidden="true"><Armchair size={21} strokeWidth={1.5} /></span>
            <span>Nội thất</span>
          </a>
          {notice}
          {children}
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
