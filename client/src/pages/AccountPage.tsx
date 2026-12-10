import { ClipboardList, Heart, UserRound, Eye } from 'lucide-react';
import { NavLink } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import AccountPanel from '../auth/AccountPanel';
import CustomerAddressPanel from '../auth/CustomerAddressPanel';
import AccountOrdersPanel from './AccountOrdersPanel';
import AccountSavedProductsPanel from './AccountSavedProductsPanel';

const customerAccountLinks = [
  { to: '/account', labelKey: 'profile', icon: UserRound, end: true },
  { to: '/orders', labelKey: 'orders', icon: ClipboardList },
  { to: '/recently-viewed', labelKey: 'recentlyViewed', icon: Eye },
  { to: '/wishlist', labelKey: 'wishlist', icon: Heart },
];

export default function AccountPage() {
  const { t } = useTranslation('account');
  const { user } = useAuth();
  const isCustomer = user?.role === 'CUSTOMER';

  return (
    <div className="mx-auto w-full max-w-screen-xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8 lg:py-12">
      <header className="mb-6 flex items-start gap-3 border-b border-line pb-5 sm:mb-8">
        <span
          className="grid size-10 shrink-0 place-items-center rounded-full border border-line-accent bg-surface text-forest"
          aria-hidden="true"
        >
          <UserRound className="size-5" />
        </span>
        <div className="min-w-0">
          <h1 className="m-0 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {t('page.title')}
          </h1>
          <p className="mt-2 text-sm leading-6 text-secondary-text">{t('page.description')}</p>
        </div>
      </header>
      {isCustomer ? (
        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-6">
          <nav
            aria-label={t('page.navLabel')}
            className="min-w-0 border border-line bg-surface-muted p-3 sm:p-4"
          >
            <h2 className="mb-2 px-3 text-base font-semibold text-ink lg:mb-3">{t('page.navHeading')}</h2>
            <ul className="grid grid-cols-2 gap-1 lg:grid-cols-1">
              {customerAccountLinks.map(({ to, labelKey, icon: Icon, end }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      `flex min-h-11 items-center gap-2 border-l-2 px-3 text-sm underline decoration-line-accent underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActive ? 'border-l-forest bg-surface font-semibold text-forest' : 'border-l-transparent text-secondary-text hover:bg-surface hover:text-forest hover:decoration-forest'}`
                    }
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    <span>{t(`page.links.${labelKey}` as never)}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(17rem,0.8fr)] xl:gap-6">
            <div className="grid min-w-0 content-start gap-5">
              <AccountPanel />
              <CustomerAddressPanel />
            </div>
            <div className="grid min-w-0 content-start gap-5">
              <AccountSavedProductsPanel />
              <AccountOrdersPanel />
            </div>
          </div>
        </div>
      ) : (
        <div className="max-w-2xl">
          <AccountPanel />
        </div>
      )}
    </div>
  );
}
