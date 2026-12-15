import { Armchair, Layers2, Truck } from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { CatalogCategory } from '../api';

const footerLinkClass =
  'inline-flex min-h-11 max-w-full items-center rounded-sm text-sm text-forest underline decoration-line-accent underline-offset-4 [overflow-wrap:anywhere] hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=page]:font-semibold';
const FOOTER_CATEGORY_LIMIT = 4;

export default function StorefrontFooter({
  categories,
  accountPath,
  registerPath,
  canShop,
  isCustomer,
}: {
  categories: CatalogCategory[];
  accountPath: string;
  registerPath: string | null;
  canShop: boolean;
  isCustomer: boolean;
}) {
  const { t } = useTranslation(['layout', 'common', 'account']);
  const { pathname, search } = useLocation();
  const catalogActive = pathname === '/products';
  const currentCategory = new URLSearchParams(search).get('categoryId');
  const footerCategories = categories
    .filter((category) => category.children.length > 0)
    .slice(0, FOOTER_CATEGORY_LIMIT);

  return (
    <footer className="mt-16 border-t border-line bg-surface-muted">
      <div className="mx-auto max-w-screen-xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-x-10 gap-y-8 py-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:py-12">
          <div>
            <div className="flex items-center gap-3 text-2xl font-semibold tracking-tight text-ink">
              <span className="grid size-12 shrink-0 place-items-center rounded-md border border-line bg-surface text-forest">
                <Armchair aria-hidden="true" className="size-7" strokeWidth={1.6} />
              </span>
              {t('common:appName')}
            </div>
            <p className="mt-3 max-w-sm text-sm leading-6 text-secondary-text">
              {t('storefront.footer.description')}
            </p>
          </div>
          <nav
            aria-label={t('storefront.footer.navLabel')}
            className={`grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-x-8 ${footerCategories.length ? 'sm:grid-cols-3' : ''}`}
          >
            {footerCategories.length > 0 && (
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <h2 className="text-sm font-semibold text-ink">{t('storefront.category')}</h2>
                <ul className="mt-1 grid grid-cols-2 gap-x-4 sm:grid-cols-1">
                  {footerCategories.map((category) => (
                    <li key={category.id} className="min-w-0">
                      <Link
                        to={`/products?categoryId=${encodeURIComponent(category.id)}`}
                        aria-current={catalogActive && currentCategory === category.id ? 'page' : undefined}
                        className={footerLinkClass}
                      >
                        {category.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-ink">{t('storefront.footer.explore')}</h2>
              <ul className="mt-1">
                <li>
                  <NavLink to="/" end className={footerLinkClass}>
                    {t('storefront.footer.home')}
                  </NavLink>
                </li>
                <li>
                  <Link
                    to="/products"
                    aria-current={catalogActive && !currentCategory ? 'page' : undefined}
                    className={footerLinkClass}
                  >
                    {t('storefront.allProducts')}
                  </Link>
                </li>
                {canShop && (
                  <li>
                    <NavLink to="/cart" end className={footerLinkClass}>
                      {t('storefront.footer.cart')}
                    </NavLink>
                  </li>
                )}
              </ul>
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-ink">{t('storefront.account')}</h2>
              <ul className="mt-1">
                <li>
                  <NavLink to={accountPath} end className={footerLinkClass}>
                    {t(registerPath ? 'storefront.login' : 'storefront.account')}
                  </NavLink>
                </li>
                {registerPath && (
                  <li>
                    <NavLink to={registerPath} end className={footerLinkClass}>
                      {t('storefront.register')}
                    </NavLink>
                  </li>
                )}
                {isCustomer && (
                  <>
                    <li>
                      <NavLink to="/orders" end className={footerLinkClass}>
                        {t('account:page.links.orders')}
                      </NavLink>
                    </li>
                    <li>
                      <NavLink to="/wishlist" end className={footerLinkClass}>
                        {t('account:page.links.wishlist')}
                      </NavLink>
                    </li>
                    <li>
                      <NavLink to="/recently-viewed" end className={footerLinkClass}>
                        {t('account:page.links.recentlyViewed')}
                      </NavLink>
                    </li>
                  </>
                )}
              </ul>
            </div>
          </nav>
        </div>
        <div className="grid gap-x-10 gap-y-5 border-t border-line py-6 sm:grid-cols-2">
          <div className="flex min-w-0 items-start gap-3">
            <Layers2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-forest" />
            <div>
              <p className="text-sm font-semibold text-ink">{t('storefront.footer.productHeading')}</p>
              <p className="mt-1 text-sm leading-6 text-secondary-text">
                {t('storefront.footer.productNote')}
              </p>
            </div>
          </div>
          <div className="flex min-w-0 items-start gap-3">
            <Truck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-forest" />
            <div>
              <p className="text-sm font-semibold text-ink">{t('storefront.footer.shippingHeading')}</p>
              <p className="mt-1 text-sm leading-6 text-secondary-text">
                {t('storefront.footer.shippingNote')}
              </p>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
