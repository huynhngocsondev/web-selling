import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from './AuthProvider';
import RegisterForm from './RegisterForm';
import LoadingStatus from '../components/LoadingStatus';
import { getRoleLanding, getSafeReturnCandidate, sanitizeReturnTo, createLoginRedirect } from '../routes/safeReturnTo';

export default function RegisterRoute() {
  const { status, user, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnCandidate = getSafeReturnCandidate(searchParams.get('returnTo'));

  if (status === 'loading') {
    return <div className="grid min-h-40 place-items-center"><LoadingStatus>Đang kiểm tra phiên đăng nhập…</LoadingStatus></div>;
  }

  if (status === 'signed-in' && user) {
    return <Navigate to={sanitizeReturnTo(returnCandidate, user.role) ?? getRoleLanding(user.role)} replace />;
  }

  return (
    <>
      <div className="auth-heading">
        <p className="auth-kicker">Không gian của bạn</p>
        <h1 id="auth-title">Tạo tài khoản mới</h1>
        <p className="auth-description">Lưu lại những lựa chọn phù hợp với ngôi nhà của bạn.</p>
      </div>
      <RegisterForm onRegister={register} onNavigateLogin={() => navigate(createLoginRedirect(returnCandidate))} />
      <Link to="/" className="mt-4 inline-flex min-h-11 items-center text-sm text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Quay lại cửa hàng</Link>
    </>
  );
}
