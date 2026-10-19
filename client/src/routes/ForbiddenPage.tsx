import { Link } from 'react-router';

export default function ForbiddenPage({ returnTo }: { returnTo: string }) {
  return (
    <section className="mx-auto max-w-2xl" aria-labelledby="forbidden-heading" role="alert">
      <div className="border-l-4 border-error-border bg-surface-error p-6 sm:p-8">
        <p className="text-sm font-medium text-error-text">Khu vực giới hạn quyền truy cập</p>
        <h1 id="forbidden-heading" className="mt-2 text-xl font-semibold text-error-strong">
          Bạn không có quyền mở trang này
        </h1>
        <p className="mt-2 text-sm leading-6 text-error-text">
          Hãy quay lại khu vực dành cho tài khoản của bạn. Dữ liệu quản trị không được hiển thị.
        </p>
        <Link
          to={returnTo}
          replace
          className="mt-4 inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Tiếp tục tới trang được phép
        </Link>
      </div>
    </section>
  );
}
