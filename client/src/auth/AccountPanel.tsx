import { useState } from 'react';
import { useAuth } from './AuthProvider';
import FormMessage from '../components/FormMessage';
import { Button } from '../components/ui/button';

export default function AccountPanel() {
  const { user, logout } = useAuth();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [error, setError] = useState('');

  if (!user) return null;

  async function submitLogout() {
    setError('');
    setIsLoggingOut(true);
    try {
      await logout();
    } catch (caught) {
      setError(caught instanceof Error
        ? caught.message
        : 'Chưa đăng xuất được. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <section className="account-panel flex flex-col items-start gap-4" aria-labelledby="auth-title">
      <span className="grid size-12 place-items-center rounded-full bg-surface-muted text-xl font-semibold text-forest" aria-hidden="true">{user.displayName.slice(0, 1).toLocaleUpperCase('vi-VN')}</span>
      <h1 id="auth-title">Chào mừng trở lại, {user.displayName}</h1>
      <p className="auth-description -mt-1 break-words">Bạn đang đăng nhập bằng {user.email}.</p>
      <dl className="my-1 w-full border-y border-border py-3.5">
        <div className="flex items-center justify-between gap-4">
          <dt className="text-sm text-secondary-text">Vai trò</dt>
          <dd className="m-0 text-sm font-semibold text-ink">{user.role}</dd>
        </div>
      </dl>
      {error && <FormMessage title="Chưa thể đăng xuất" message={error} />}
      <Button className="h-12 px-5 text-base" type="button" size="lg" onClick={() => void submitLogout()} disabled={isLoggingOut}>
        {isLoggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
      </Button>
    </section>
  );
}
