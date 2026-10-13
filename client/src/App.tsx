import { useEffect, useState } from 'react';
import {
  getApiHealth,
  getDatabaseReadiness,
  getDemoResponse,
  type ApiResult,
  type ApiHealthResponse,
  type DatabaseReadinessResponse,
  type DemoResponse,
} from './api';

interface DashboardState {
  demo: ApiResult<DemoResponse>;
  api: ApiResult<ApiHealthResponse>;
  database: ApiResult<DatabaseReadinessResponse>;
}

export default function App() {
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);

  useEffect(() => {
    let mounted = true;

    void Promise.all([getDemoResponse(), getApiHealth(), getDatabaseReadiness()]).then(
      ([demo, api, database]) => {
      if (mounted) {
          setDashboard({ demo, api, database });
        }
      }
    );

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <main className="page-shell">
      <section className="welcome-card" aria-labelledby="page-title">
        <div className="eyebrow">NỀN TẢNG PHÁT TRIỂN</div>
        <h1 id="page-title">Website bán nội thất</h1>
        <p className="intro">
          Trang khởi đầu để kiểm tra frontend và backend trên môi trường Windows.
        </p>

        <section className="result-panel" aria-live="polite">
          <h2>Kết quả gọi backend</h2>
          {dashboard === null ? (
            <p className="muted">Đang gọi backend…</p>
          ) : dashboard.demo.ok ? (
            <>
              <p className="status status-ok">Backend đã phản hồi</p>
              <p>{dashboard.demo.data.message}</p>
              <small>Thời điểm phản hồi: {dashboard.demo.data.checkedAt}</small>
            </>
          ) : (
            <p className="status status-error" role="alert">
              {dashboard.demo.message}
            </p>
          )}
        </section>

        <div className="health-grid" aria-live="polite">
          <section className="health-panel">
            <h2>API liveness</h2>
            {dashboard === null ? (
              <p className="muted">Đang kiểm tra…</p>
            ) : dashboard.api.ok ? (
              <p className="status status-ok">API đang hoạt động</p>
            ) : (
              <p className="status status-error" role="alert">{dashboard.api.message}</p>
            )}
          </section>

          <section className="health-panel">
            <h2>MongoDB readiness</h2>
            {dashboard === null ? (
              <p className="muted">Đang kiểm tra…</p>
            ) : dashboard.database.ok && dashboard.database.data.status === 'connected' ? (
              <p className="status status-ok">MongoDB đã kết nối</p>
            ) : (
              <>
                <p className="status status-error">
                  {dashboard.database.data?.status ?? 'unavailable'}
                </p>
                <p role="alert">
                  {dashboard.database.data?.error?.message ?? (
                    dashboard.database.ok ? 'MongoDB chưa sẵn sàng.' : dashboard.database.message
                  )}
                </p>
              </>
            )}
          </section>
        </div>
      </section>
    </main>
  );
}
