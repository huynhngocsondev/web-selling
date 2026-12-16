import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  getCatalogCategories,
  getCatalogProducts,
  type CatalogCategory,
  type CatalogPage,
  type CatalogProductSummary,
} from '../api';
import { CatalogEmpty, CatalogError, CatalogLoading } from './CatalogStates';
import ProductCard from './ProductCard';
import ListPagination from '../components/ListPagination';
import { patchListQuery, readPositivePage } from '../lib/list-query';
import { Button } from '../components/ui/button';

export default function CustomerCatalogPage() {
  const { t } = useTranslation(['catalog', 'common']);
  const [searchParams, setSearchParams] = useSearchParams();
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [pageData, setPageData] = useState<CatalogPage<CatalogProductSummary> | null>(null);
  const query = searchParams.get('q') ?? '';
  const categoryId = searchParams.get('categoryId') ?? '';
  const sort = 'price';
  const directionValue = searchParams.get('direction') ?? 'asc';
  const direction = directionValue === 'desc' ? 'desc' : 'asc';
  const page = readPositivePage(searchParams.get('page'));
  const [draftDirection, setDraftDirection] = useState(direction);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [openCategories, setOpenCategories] = useState<Set<string>>(() => new Set());
  const [mobileCategoriesOpen, setMobileCategoriesOpen] = useState(Boolean(categoryId));
  const lastAutoOpened = useRef('');

  useEffect(() => {
    const parent = categories.find(
      (category) =>
        category.children.length > 0 &&
        (category.id === categoryId || category.children.some((child) => child.id === categoryId)),
    );
    const selection = parent ? `${categoryId}:${parent.id}` : '';
    if (parent && selection !== lastAutoOpened.current) {
      setOpenCategories((current) => new Set(current).add(parent.id));
      setMobileCategoriesOpen(true);
    }
    lastAutoOpened.current = selection;
  }, [categories, categoryId]);

  useEffect(() => {
    setDraftDirection(direction);
  }, [direction]);

  function toggleCategory(id: string) {
    setOpenCategories((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void Promise.all([
      getCatalogCategories(),
      getCatalogProducts({ q: query, categoryId, sort, direction, page }),
    ])
      .then(([nextCategories, nextPage]) => {
        if (!current) return;
        setCategories(nextCategories);
        setPageData(nextPage);
        if (nextPage.page !== page) patchListQuery(setSearchParams, { page: nextPage.page }, null);
      })
      .catch((reason: unknown) => {
        if (current) setError(reason instanceof AuthApiError ? reason.message : t('common:status.loadError'));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [t, query, categoryId, sort, direction, page, reload, setSearchParams]);

  const categoryTarget = useCallback(
    (id: string) => {
      const next = new URLSearchParams(searchParams);
      if (id) next.set('categoryId', id);
      else next.delete('categoryId');
      next.delete('page');
      return `/products${next.size ? `?${next.toString()}` : ''}`;
    },
    [searchParams],
  );

  return (
    <section className="mx-auto max-w-screen-xl px-4 pb-10 pt-8 sm:px-6 lg:px-8 lg:pt-10">
      <div className="max-w-3xl">
        <p className="text-sm font-medium text-walnut">{t('catalog:list.kicker')}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          {t('catalog:list.title')}
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-secondary-text">
          {t('catalog:list.description')}
        </p>
      </div>

      <div className="mt-8 grid gap-7 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
        <aside
          aria-label={t('catalog:list.categoryAria')}
          className="self-start border-b border-line pb-5 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-7"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">{t('catalog:list.categories')}</h2>
            <Button
              type="button"
              variant="outline"
              className="gap-2 lg:hidden"
              aria-expanded={mobileCategoriesOpen}
              aria-controls="catalog-category-tree"
              onClick={() => setMobileCategoriesOpen((open) => !open)}
            >
              {mobileCategoriesOpen ? t('catalog:list.collapse') : t('catalog:list.showCategories')}
              <ChevronDown
                aria-hidden="true"
                className={`size-4 motion-safe:transition-transform ${mobileCategoriesOpen ? 'rotate-180' : ''}`}
              />
            </Button>
          </div>
          <nav
            id="catalog-category-tree"
            aria-label={t('catalog:list.treeAria')}
            className={`mt-2 ${mobileCategoriesOpen ? '' : 'hidden lg:block'}`}
          >
            <ul className="grid gap-1">
              {categories.map((category) => (
                <li key={category.id}>
                  <div className="flex items-center gap-1">
                    <Link
                      to={categoryTarget(category.id)}
                      aria-current={categoryId === category.id ? 'page' : undefined}
                      className={`flex min-h-11 min-w-0 flex-1 items-center rounded-sm px-3 text-sm font-semibold no-underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${categoryId === category.id ? 'bg-secondary text-forest' : 'text-ink hover:bg-surface-muted hover:text-forest'}`}
                    >
                      {category.name}
                    </Link>
                    {category.children.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="min-h-11 min-w-11 shrink-0 border-transparent bg-transparent text-forest hover:border-transparent hover:bg-surface-muted aria-expanded:border-transparent aria-expanded:bg-transparent"
                        aria-expanded={openCategories.has(category.id)}
                        aria-controls={`catalog-category-${category.id}`}
                        aria-label={
                          openCategories.has(category.id)
                            ? t('catalog:list.collapseNamed', { name: category.name })
                            : t('catalog:list.expandNamed', { name: category.name })
                        }
                        title={
                          openCategories.has(category.id)
                            ? t('catalog:list.collapseNamed', { name: category.name })
                            : t('catalog:list.expandNamed', { name: category.name })
                        }
                        onClick={() => toggleCategory(category.id)}
                      >
                        <ChevronDown
                          aria-hidden="true"
                          className={`size-4 motion-safe:transition-transform ${openCategories.has(category.id) ? 'rotate-180' : ''}`}
                        />
                      </Button>
                    )}
                  </div>
                  {category.children.length > 0 && (
                    <ul
                      id={`catalog-category-${category.id}`}
                      hidden={!openCategories.has(category.id)}
                      className="ml-4 space-y-1 border-l border-line-accent py-1 pl-2"
                    >
                      {category.children.map((child) => (
                        <li key={child.id}>
                          <Link
                            to={categoryTarget(child.id)}
                            aria-current={categoryId === child.id ? 'page' : undefined}
                            className={`flex min-h-10 items-center rounded-sm px-3 text-sm no-underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${categoryId === child.id ? 'bg-secondary font-semibold text-forest' : 'text-secondary-text hover:bg-surface-muted hover:text-forest'}`}
                          >
                            {child.name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        </aside>

        <div className="min-w-0">
          <div className="mt-5 flex flex-wrap items-end gap-3 border-b border-border pb-4">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                patchListQuery(setSearchParams, { sort, direction: draftDirection });
              }}
            >
              <div>
                <label htmlFor="catalog-direction" className="mb-2 block text-sm font-medium">
                  {t('catalog:list.sortLabel')}
                </label>
                <select
                  id="catalog-direction"
                  value={draftDirection}
                  onChange={(event) => setDraftDirection(event.target.value === 'desc' ? 'desc' : 'asc')}
                  className="min-h-11 rounded-md border border-input bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <option value="asc">{t('catalog:list.priceAsc')}</option>
                  <option value="desc">{t('catalog:list.priceDesc')}</option>
                </select>
              </div>
              <Button type="submit">{t('common:actions.apply')}</Button>
            </form>
            {pageData && (
              <p className="ml-auto pb-2 text-sm text-secondary-text" aria-live="polite">
                {t('catalog:list.productCount', { count: pageData.totalItems })}
              </p>
            )}
          </div>

          {loading ? (
            <CatalogLoading />
          ) : error ? (
            <div className="mt-6">
              <CatalogError message={error} onRetry={() => setReload((value) => value + 1)} />
            </div>
          ) : !pageData?.items.length ? (
            <div className="mt-6">
              <CatalogEmpty>{t('catalog:list.notFound')}</CatalogEmpty>
            </div>
          ) : (
            <>
              <ul className="product-card-grid mt-6">
                {pageData.items.map((product) => (
                  <ProductCard key={product.id} product={product} categories={categories} />
                ))}
              </ul>
              <div className="mt-10">
                <ListPagination
                  page={pageData.page}
                  pageSize={pageData.pageSize}
                  totalItems={pageData.totalItems}
                  label={t('catalog:list.publicProductsLabel')}
                  onPageChange={(nextPage) => patchListQuery(setSearchParams, { page: nextPage }, null)}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
