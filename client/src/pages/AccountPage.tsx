import { UserRound } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import AccountPanel from '../auth/AccountPanel';
import CustomerAddressPanel from '../auth/CustomerAddressPanel';
import AccountOrdersPanel from './AccountOrdersPanel';

export default function AccountPage() {
  const { user } = useAuth();
  const isCustomer = user?.role === 'CUSTOMER';

  return (
    <div className="mx-auto w-full max-w-screen-xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8 lg:py-12">
      <header className="mb-6 flex items-start gap-3 border-b border-line pb-5 sm:mb-8">
        <span className="grid size-10 shrink-0 place-items-center rounded-full border border-line-accent bg-surface text-forest" aria-hidden="true">
          <UserRound className="size-5" />
        </span>
        <div className="min-w-0">
          <h1 className="m-0 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Tài khoản của tôi</h1>
          <p className="mt-2 text-sm leading-6 text-secondary-text">Quản lý thông tin cá nhân và các đơn hàng của bạn.</p>
        </div>
      </header>
      {isCustomer ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-6">
          <div className="grid min-w-0 content-start gap-5">
            <AccountPanel />
            <CustomerAddressPanel />
          </div>
          <AccountOrdersPanel />
        </div>
      ) : <div className="max-w-2xl"><AccountPanel /></div>}
    </div>
  );
}
