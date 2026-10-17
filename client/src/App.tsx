import { useState } from 'react';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import AccountPanel from './auth/AccountPanel';
import AdminAccountsPanel from './auth/AdminAccountsPanel';
import AdminStaffForm from './auth/AdminStaffForm';
import LoginForm from './auth/LoginForm';
import RegisterForm from './auth/RegisterForm';
import AuthLayout from './components/AuthLayout';
import ServiceAlert from './components/ServiceAlert';

function AuthExperience() {
  const [view, setView] = useState<'login' | 'register'>('login');
  const [adminAccountsVersion, setAdminAccountsVersion] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const { status, user, message, login, register, refreshCurrentAccount } = useAuth();
  const isRegistering = view === 'register';

  const retryService = async () => {
    setIsRetrying(true);
    try {
      await refreshCurrentAccount();
    } finally {
      setIsRetrying(false);
    }
  };

  const notice = status === 'loading'
    ? <p className="session-notice" role="status">Đang kiểm tra phiên đăng nhập…</p>
    : status === 'error' && message
      ? <ServiceAlert message={message} onRetry={() => void retryService()} retrying={isRetrying} />
      : message && status === 'signed-out'
        ? <p className="session-notice" role="status">{message}</p>
        : null;

  return (
    <AuthLayout notice={notice}>
      {status === 'signed-in' && user ? (
        <div className={user.role === 'ADMIN' ? 'grid gap-[30px]' : 'grid gap-[34px]'}>
          <AccountPanel />
          {user.role === 'ADMIN' && (
            <>
              <AdminStaffForm onCreated={() => setAdminAccountsVersion((value) => value + 1)} />
              <AdminAccountsPanel refreshKey={adminAccountsVersion} />
            </>
          )}
        </div>
      ) : (
        <>
          <div className="auth-heading">
            <p className="auth-kicker">Không gian của bạn</p>
            <h1 id="auth-title">
              {isRegistering ? 'Tạo tài khoản mới' : 'Chào bạn, mời đăng nhập'}
            </h1>
            <p className="auth-description">
              {isRegistering
                ? 'Lưu lại những lựa chọn phù hợp với ngôi nhà của bạn.'
                : 'Đăng nhập để tiếp tục hành trình chăm chút cho tổ ấm.'}
            </p>
          </div>

          {isRegistering ? (
            <RegisterForm
              onRegister={async (input) => { await register(input); }}
              onNavigateLogin={() => setView('login')}
            />
          ) : (
            <LoginForm
              onLogin={login}
              onNavigateRegister={() => setView('register')}
            />
          )}
        </>
      )}
    </AuthLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthExperience />
    </AuthProvider>
  );
}
