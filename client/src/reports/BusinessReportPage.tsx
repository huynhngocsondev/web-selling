import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChartNoAxesCombined, FileDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AuthApiError,
  getAdminCatalogCategories,
  getAdminCatalogProducts,
  getBusinessReport,
  getMissingCostOrders,
  type BusinessReportDto,
  type CatalogCategory,
  type CatalogProduct,
} from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { readPositivePage } from '../lib/list-query';
import { formatVnd } from '../payments/admin-financial-utils';
import { normalizeReportChartGroupParam, vietnamReportDefaults } from './report-defaults';
import BusinessReportChart from './BusinessReportChart';
import ReportFilterPickerDialog from './ReportFilterPickerDialog';
import { formatDateTime } from '../lib/format';
import i18n from '../i18n';
import { reportDocument } from '../exports/document-data';
import DocumentPreviewDialog from '../exports/DocumentPreviewDialog';
import { loadReportForExport } from '../exports/report-export';

const groupOptions = ['day', 'product', 'category', 'sku'] as const;
const chartOptions = ['day', 'month', 'year'] as const;

function flattenCategories(nodes: CatalogCategory[], result: CatalogCategory[] = []): CatalogCategory[] {
  for (const node of nodes) {
    result.push(node);
    flattenCategories(node.children ?? [], result);
  }
  return result;
}

interface ReportFilters {
  from: string;
  to: string;
  groupBy: string;
  chartGroupBy: string;
  categoryId: string;
  productId: string;
  skuId: string;
  q: string;
}

export default function BusinessReportPage() {
  const { t } = useTranslation('report');
  const money = (value: string | null) => (value === null ? t('noData') : formatVnd(value));
  const [search, setSearch] = useSearchParams();
  const defaults = vietnamReportDefaults();
  const from = search.get('from') ?? defaults.from;
  const to = search.get('to') ?? defaults.to;
  const groupBy = search.get('groupBy') ?? 'day';
  const rawChartGroupBy = search.get('chartGroupBy');
  const chartGroupBy = normalizeReportChartGroupParam(rawChartGroupBy);
  const categoryId = search.get('categoryId') ?? '';
  const productId = search.get('productId') ?? '';
  const skuId = search.get('skuId') ?? '';
  const q = search.get('q') ?? '';
  const page = String(readPositivePage(search.get('page')));
  const missingPage = String(readPositivePage(search.get('missingPage')));
  const [draft, setDraft] = useState<ReportFilters>({
    from,
    to,
    groupBy,
    chartGroupBy,
    categoryId,
    productId,
    skuId,
    q,
  });
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [skuPickerOpen, setSkuPickerOpen] = useState(false);
  const categoryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const productTriggerRef = useRef<HTMLButtonElement | null>(null);
  const skuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const reportFilterFallbackRef = useRef<HTMLFormElement | null>(null);
  const [catalog, setCatalog] = useState<{ categories: CatalogCategory[]; products: CatalogProduct[] }>({
    categories: [],
    products: [],
  });
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [report, setReport] = useState<BusinessReportDto | null>(null);
  const [missing, setMissing] = useState<Awaited<ReturnType<typeof getMissingCostOrders>> | null>(null);
  const [error, setError] = useState('');
  const [sourceTooLarge, setSourceTooLarge] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [preparingPreview, setPreparingPreview] = useState(false);
  const [preview, setPreview] = useState<{
    document: ReturnType<typeof reportDocument>;
    filenameBase: string;
  } | null>(null);
  const previewRequestVersion = useRef(0);
  const previewAbortRef = useRef<AbortController | null>(null);
  const [exportError, setExportError] = useState('');

  const categoryOptions = useMemo(() => flattenCategories(catalog.categories), [catalog.categories]);
  const productOptions = useMemo(() => {
    if (!draft.categoryId) return catalog.products;
    return catalog.products.filter((product) => product.categoryId === draft.categoryId);
  }, [catalog.products, draft.categoryId]);
  const skuOptions = useMemo(() => {
    let products = catalog.products;
    if (draft.productId) products = products.filter((product) => product.id === draft.productId);
    else if (draft.categoryId)
      products = products.filter((product) => product.categoryId === draft.categoryId);
    return products.flatMap((product) =>
      product.variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        productName: product.name,
      })),
    );
  }, [catalog.products, draft.categoryId, draft.productId]);

  useEffect(() => {
    let current = true;
    void Promise.all([getAdminCatalogCategories(), getAdminCatalogProducts({ limit: 50 })])
      .then(([categories, products]) => {
        if (current) setCatalog({ categories, products: products.items });
      })
      .catch(() => {
        if (current) setCatalog({ categories: [], products: [] });
      })
      .finally(() => {
        if (current) setCatalogLoaded(true);
      });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    setDraft({ from, to, groupBy, chartGroupBy, categoryId, productId, skuId, q });
  }, [from, to, groupBy, chartGroupBy, categoryId, productId, skuId, q]);

  useEffect(() => {
    previewRequestVersion.current += 1;
    previewAbortRef.current?.abort();
    setPreview(null);
    setPreparingPreview(false);
    return () => previewAbortRef.current?.abort();
  }, [from, to, groupBy, chartGroupBy, categoryId, productId, skuId, q, refresh]);

  useEffect(() => {
    if (search.get('page') === page && search.get('missingPage') === missingPage && !search.has('scope'))
      return;
    const next = new URLSearchParams(search);
    next.delete('scope'); // Old bookmarks must not carry obsolete report filters.
    next.set('page', page);
    next.set('missingPage', missingPage);
    setSearch(next, { replace: true });
  }, [search, setSearch, page, missingPage]);

  useEffect(() => {
    if (rawChartGroupBy === null || rawChartGroupBy === chartGroupBy) return;
    const next = new URLSearchParams(search);
    next.set('chartGroupBy', chartGroupBy);
    setSearch(next, { replace: true });
  }, [rawChartGroupBy, chartGroupBy, search, setSearch]);

  const reportParams = useCallback(
    (pageValue: string) => {
      const params = new URLSearchParams({ from, to, groupBy, chartGroupBy, page: pageValue });
      for (const [key, value] of Object.entries({ categoryId, productId, skuId, q })) {
        if (value) params.set(key, value);
      }
      return params;
    },
    [from, to, groupBy, chartGroupBy, categoryId, productId, skuId, q],
  );

  useEffect(() => {
    let current = true;
    const missingParams = new URLSearchParams({ from, to, page: missingPage });
    if (q) missingParams.set('q', q);
    setLoading(true);
    setReport(null);
    setMissing(null);
    setError('');
    setSourceTooLarge(false);
    void getBusinessReport(reportParams(page))
      .then(async (data) => {
        if (!current) return;
        setReport(data);
        const missingResult = await getMissingCostOrders(missingParams);
        if (!current) return;
        setMissing(missingResult);
        if (data.page !== Number(page) || missingResult.page !== Number(missingPage)) {
          const next = new URLSearchParams({
            from,
            to,
            groupBy,
            chartGroupBy,
            page: String(data.page),
            missingPage: String(missingResult.page),
          });
          for (const [key, value] of Object.entries({ categoryId, productId, skuId, q })) {
            if (value) next.set(key, value);
          }
          setSearch(next, { replace: true });
        }
      })
      .catch((caught: unknown) => {
        if (!current) return;
        if (caught instanceof AuthApiError && caught.code === 'REPORT_SOURCE_TOO_LARGE') {
          // The API deliberately does not return a partial period report. Never keep an
          // earlier period's numbers on screen alongside the "no partial report" notice.
          setReport(null);
          setMissing(null);
          setSourceTooLarge(true);
        } else {
          setError(caught instanceof Error ? caught.message : i18n.t('report:loadError.fallback'));
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [
    from,
    to,
    groupBy,
    chartGroupBy,
    categoryId,
    productId,
    skuId,
    q,
    page,
    missingPage,
    reportParams,
    refresh,
    setSearch,
  ]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams({
      from: draft.from,
      to: draft.to,
      groupBy: draft.groupBy,
      chartGroupBy: draft.chartGroupBy,
      page: '1',
      missingPage: '1',
    });
    for (const key of ['categoryId', 'productId', 'skuId'] as const) {
      const value = draft[key].trim();
      if (value) next.set(key, value);
    }
    if (draft.q.trim()) next.set('q', draft.q.trim());
    setSearch(next);
  }

  function changePage(next: number) {
    const params = reportParams(String(next));
    params.set('missingPage', missingPage);
    setSearch(params);
  }

  function changeMissingPage(next: number) {
    const params = reportParams(page);
    params.set('missingPage', String(next));
    setSearch(params);
  }

  async function previewReport() {
    if (loading || !report || preparingPreview) return;
    const requestVersion = ++previewRequestVersion.current;
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setPreparingPreview(true);
    setExportError('');
    try {
      const latest = await loadReportForExport(reportParams('1'), getBusinessReport, controller.signal);
      if (requestVersion === previewRequestVersion.current)
        setPreview({
          document: reportDocument(latest),
          filenameBase: `bao-cao-kinh-doanh_${latest.from}_${latest.to}`,
        });
    } catch (reason) {
      if (requestVersion === previewRequestVersion.current)
        setExportError(reason instanceof Error ? reason.message : t('export.error'));
    } finally {
      if (requestVersion === previewRequestVersion.current) {
        setPreparingPreview(false);
        previewAbortRef.current = null;
      }
    }
  }

  const total = report?.summary;
  const applied = report?.appliedFilters;
  const appliedName = (kind: 'category' | 'product' | 'sku', id: string | null) => {
    if (!id) return '';
    if (kind === 'category') return categoryOptions.find((item) => item.id === id)?.name ?? id;
    if (kind === 'product') return productOptions.find((item) => item.id === id)?.name ?? id;
    return skuOptions.find((item) => item.id === id)?.sku ?? id;
  };
  const appliedLabels = applied
    ? [
        applied.q ? t('applied.keyword', { value: applied.q }) : '',
        applied.categoryId
          ? t('applied.category', { value: appliedName('category', applied.categoryId) })
          : '',
        applied.productId ? t('applied.product', { value: appliedName('product', applied.productId) }) : '',
        applied.skuId ? t('applied.sku', { value: appliedName('sku', applied.skuId) }) : '',
        report?.chart ? t('applied.chart', { value: t(`chartGroupBy.${report.chart.groupBy}`) }) : '',
        t('applied.page', { page: applied.page, total: report?.totalPages ?? 1 }),
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div className="grid min-w-0 gap-6">
      <header className="border-b border-line pb-5">
        <SectionHeading
          level="h1"
          icon={<ChartNoAxesCombined className="size-4" />}
          title={t('title')}
          description={t('description')}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/inventory/costs"
            className="mr-auto inline-flex min-h-11 items-center text-sm text-forest underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
          >
            {t('costComparisonLink')}
          </Link>
          <Button
            ref={previewTriggerRef}
            type="button"
            variant="outline"
            disabled={loading || !report || preparingPreview}
            onClick={() => void previewReport()}
          >
            <FileDown aria-hidden="true" className="size-4" />
            {preparingPreview ? t('export.working') : t('export.action')}
          </Button>
        </div>
      </header>
      {preparingPreview && (
        <p role="status" className="text-sm text-secondary-text">
          {t('export.working')}
        </p>
      )}
      {exportError && <FormMessage variant="error" title={t('export.errorTitle')} message={exportError} />}
      <DocumentPreviewDialog
        data={preview?.document ?? null}
        filenameBase={preview?.filenameBase ?? ''}
        onClose={() => setPreview(null)}
        returnFocusRef={previewTriggerRef}
        allowCsv
        labels={{
          title: t('export.previewTitle'),
          preparing: t('export.rendering'),
          error: t('export.renderError'),
          errorDetail: t('export.renderErrorDetail'),
          csv: t('export.csv'),
          close: t('export.close'),
          retry: t('export.retry'),
          downloadError: t('export.downloadError'),
        }}
      />
      <details className="group border border-line bg-surface" open>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <span>{t('filters.title')}</span>
          <span className="text-sm font-normal text-secondary-text">
            {appliedLabels || t('filters.summaryEmpty')}
          </span>
        </summary>
        <form
          ref={reportFilterFallbackRef}
          onSubmit={apply}
          className="grid gap-4 border-t border-line p-4 sm:grid-cols-2 lg:grid-cols-4"
          aria-label={t('filters.ariaLabel')}
        >
          <label className="grid gap-1 text-sm text-ink">
            {t('filters.from')}
            <Input
              type="date"
              value={draft.from}
              onChange={(event) => setDraft({ ...draft, from: event.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-ink">
            {t('filters.to')}
            <Input
              type="date"
              value={draft.to}
              onChange={(event) => setDraft({ ...draft, to: event.target.value })}
              required
            />
          </label>
          <label className="grid gap-1 text-sm text-ink">
            {t('filters.groupBy')}
            <select
              className="min-h-11 rounded-md border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-ring"
              value={draft.groupBy}
              onChange={(event) => setDraft({ ...draft, groupBy: event.target.value })}
            >
              {groupOptions.map((value) => (
                <option key={value} value={value}>
                  {t(`groupBy.${value}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm text-ink">
            {t('filters.chartGroupBy')}
            <select
              className="min-h-11 rounded-md border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-ring"
              value={draft.chartGroupBy}
              onChange={(event) => setDraft({ ...draft, chartGroupBy: event.target.value })}
            >
              {chartOptions.map((value) => (
                <option key={value} value={value}>
                  {t(`chartGroupBy.${value}`)}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-1 text-sm text-ink">
            <span>{t('filters.category')}</span>
            <Button
              type="button"
              ref={categoryTriggerRef}
              variant="outline"
              className="min-h-11 w-full justify-start truncate"
              onClick={() => setCategoryPickerOpen(true)}
            >
              {categoryOptions.find((item) => item.id === draft.categoryId)?.name ??
                (draft.categoryId || t('filters.selectCategory'))}
            </Button>
          </div>
          <div className="grid gap-1 text-sm text-ink">
            <span>{t('filters.product')}</span>
            <Button
              type="button"
              ref={productTriggerRef}
              variant="outline"
              className="min-h-11 w-full justify-start truncate"
              onClick={() => setProductPickerOpen(true)}
            >
              {productOptions.find((item) => item.id === draft.productId)?.name ??
                (draft.productId || t('filters.selectProduct'))}
            </Button>
          </div>
          <div className="grid gap-1 text-sm text-ink">
            <span>SKU</span>
            <Button
              type="button"
              ref={skuTriggerRef}
              variant="outline"
              className="min-h-11 w-full justify-start truncate"
              onClick={() => setSkuPickerOpen(true)}
            >
              {skuOptions.find((item) => item.id === draft.skuId)?.sku ??
                (draft.skuId || t('filters.selectSku'))}
            </Button>
          </div>
          <label className="grid gap-1 text-sm text-ink sm:col-span-2 lg:col-span-3">
            {t('filters.keyword')}
            <Input
              value={draft.q}
              maxLength={100}
              onChange={(event) => setDraft({ ...draft, q: event.target.value })}
            />
          </label>
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-1">
            <Button type="submit" variant="outline" disabled={loading}>
              {t('filters.search')}
            </Button>
            <Button type="button" variant="outline" onClick={() => setRefresh((value) => value + 1)}>
              {t('filters.reload')}
            </Button>
          </div>
          <datalist id="report-category-options">
            {categoryOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </datalist>
          <datalist id="report-product-options">
            {productOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </datalist>
          <datalist id="report-sku-options">
            {skuOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.sku} — {item.productName}
              </option>
            ))}
          </datalist>
        </form>
        <ReportFilterPickerDialog
          open={categoryPickerOpen}
          title={t('filters.selectCategory')}
          description={t('filters.categoryPickerDescription')}
          options={[
            { id: '', label: t('filters.allCategories') },
            ...categoryOptions.map((item) => ({ id: item.id, label: item.name })),
          ]}
          selectedId={draft.categoryId}
          triggerRef={categoryTriggerRef}
          fallbackFocusRef={reportFilterFallbackRef}
          onClose={() => setCategoryPickerOpen(false)}
          onSelect={(id) =>
            setDraft((current) => {
              const next = { ...current, categoryId: id };
              if (id && current.productId) {
                const product = catalog.products.find((item) => item.id === current.productId);
                if (!product || product.categoryId !== id) {
                  next.productId = '';
                  next.skuId = '';
                }
              }
              if (!id) {
                next.productId = '';
                next.skuId = '';
              }
              return next;
            })
          }
        />
        <ReportFilterPickerDialog
          open={productPickerOpen}
          title={t('filters.selectProduct')}
          description={t('filters.productPickerDescription')}
          options={[
            { id: '', label: t('filters.allProducts') },
            ...productOptions.map((item) => ({ id: item.id, label: item.name })),
          ]}
          selectedId={draft.productId}
          triggerRef={productTriggerRef}
          fallbackFocusRef={reportFilterFallbackRef}
          onClose={() => setProductPickerOpen(false)}
          onSelect={(id) =>
            setDraft((current) => {
              const product = catalog.products.find((item) => item.id === id);
              const next = {
                ...current,
                productId: id,
                categoryId: product ? product.categoryId : current.categoryId,
              };
              if (id) {
                if (current.skuId) {
                  const skuProduct = catalog.products.find((item) =>
                    item.variants.some((variant) => variant.id === current.skuId),
                  );
                  if (!skuProduct || skuProduct.id !== id) next.skuId = '';
                }
              } else {
                next.skuId = '';
              }
              return next;
            })
          }
        />
        <ReportFilterPickerDialog
          open={skuPickerOpen}
          title={t('filters.selectSku')}
          description={t('filters.skuPickerDescription')}
          options={[
            { id: '', label: t('filters.allSkus') },
            ...skuOptions.map((item) => ({ id: item.id, label: `${item.sku} — ${item.productName}` })),
          ]}
          selectedId={draft.skuId}
          triggerRef={skuTriggerRef}
          fallbackFocusRef={reportFilterFallbackRef}
          onClose={() => setSkuPickerOpen(false)}
          onSelect={(id) =>
            setDraft((current) => {
              if (!id) return { ...current, skuId: '' };
              const product = catalog.products.find((item) =>
                item.variants.some((variant) => variant.id === id),
              );
              return {
                ...current,
                skuId: id,
                productId: product?.id ?? current.productId,
                categoryId: product?.categoryId ?? current.categoryId,
              };
            })
          }
        />
      </details>
      {!catalogLoaded && (
        <p role="status" className="text-sm text-secondary-text">
          {t('filters.loadingSuggestions')}
        </p>
      )}
      {sourceTooLarge && (
        <FormMessage
          title={t('sourceTooLarge.title')}
          action={
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const day = /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : vietnamReportDefaults().to;
                const next = new URLSearchParams({
                  from: day,
                  to: day,
                  groupBy,
                  chartGroupBy,
                  page: '1',
                  missingPage: '1',
                });
                for (const [key, value] of Object.entries({ categoryId, productId, skuId, q })) {
                  if (value) next.set(key, value);
                }
                setSearch(next);
              }}
            >
              {t('sourceTooLarge.action')}
            </Button>
          }
          message={t('sourceTooLarge.message')}
        />
      )}
      {error && (
        <FormMessage
          title={t('loadError.title')}
          message={error}
          action={
            <Button type="button" variant="outline" onClick={() => setRefresh((value) => value + 1)}>
              {t('loadError.retry')}
            </Button>
          }
        />
      )}
      {loading && <LoadingStatus>{t('loading')}</LoadingStatus>}
      {!loading && !sourceTooLarge && report && total && (
        <div aria-live="polite" className="grid gap-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <section className="border-t-2 border-forest pt-4" aria-labelledby="report-net-heading">
              <h2 id="report-net-heading" className="text-sm font-semibold text-secondary-text">
                {t('summary.netRevenue')}
              </h2>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">
                {money(total.allNetRevenueVnd)}
              </p>
              <p className="mt-1 text-xs text-secondary-text">
                {t('summary.netRevenueDetail', {
                  goods: money(total.allGoodsRevenueVnd),
                  deductions: money(total.allDeductionsVnd),
                })}
              </p>
            </section>
            <section className="border-t-2 border-line pt-4" aria-labelledby="report-profit-heading">
              <h2 id="report-profit-heading" className="text-sm font-semibold text-secondary-text">
                {t('summary.grossProfit')}
              </h2>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">
                {money(total.knownCostGrossProfitVnd)}
              </p>
              <p className="mt-1 text-xs text-secondary-text">
                {t('summary.grossProfitDetail', {
                  cogs: money(total.knownCostCogsVnd),
                  margin:
                    total.knownCostGrossMarginPercent === null
                      ? '—'
                      : `${total.knownCostGrossMarginPercent}%`,
                })}
              </p>
            </section>
            <section className="border-t-2 border-line pt-4" aria-labelledby="report-missing-heading">
              <h2 id="report-missing-heading" className="text-sm font-semibold text-secondary-text">
                {t('summary.missingData')}
              </h2>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">
                {money(total.missingCostGoodsRevenueVnd)}
              </p>
              <p className="mt-1 text-xs text-secondary-text">
                {t('summary.missingDataDetail', {
                  count: total.missingCostOrderCount,
                  loss: money(total.lossVnd),
                })}
              </p>
            </section>
            <section className="border-t-2 border-line pt-4" aria-labelledby="report-inventory-heading">
              <h2 id="report-inventory-heading" className="text-sm font-semibold text-secondary-text">
                {t('summary.inventoryValue')}
              </h2>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">
                {money(total.inventoryValueNowVnd)}
              </p>
              <p className="mt-1 text-xs text-secondary-text">
                {t('summary.inventoryValueDetail', {
                  count: total.inventoryMissingCostSkuCount,
                  grounded: money(total.inventoryValueGroundedVnd ?? '0'),
                })}
              </p>
            </section>
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)]">
            {report.chart && <BusinessReportChart chart={report.chart} />}
            <div className="grid gap-4">
              <section className="border border-line bg-surface p-4" aria-labelledby="report-cash-heading">
                <h2 id="report-cash-heading" className="font-semibold text-ink">
                  {t('cash.title')}
                </h2>
                <dl className="mt-3 grid gap-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt>{t('cash.collected')}</dt>
                    <dd className="tabular-nums">{money(total.collectedVnd)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>{t('cash.refunded')}</dt>
                    <dd className="tabular-nums">{money(total.refundedVnd)}</dd>
                  </div>
                </dl>
                <p className="mt-2 text-xs text-secondary-text">
                  {total.cashDataState === 'COMPLETE'
                    ? t('cash.complete', { count: total.cashEventCount })
                    : t('cash.incomplete')}
                </p>
              </section>
              <section className="border border-line bg-surface p-4" aria-labelledby="report-scope-heading">
                <h2 id="report-scope-heading" className="font-semibold text-ink">
                  {t('provenance.title')}
                </h2>
                <p className="mt-2 text-sm text-secondary-text">
                  {t('provenance.allGrossProfit', { value: money(total.allGrossProfitVnd) })}
                </p>
                {(total.costSourceLineCounts?.ESTIMATED ?? 0) > 0 && (
                  <p role="status" className="mt-2 border-l-2 border-walnut pl-3 text-sm text-secondary-text">
                    {total.costProvenanceNote}{' '}
                    {t('provenance.estimatedCogsLines', { count: total.costSourceLineCounts?.ESTIMATED })}
                  </p>
                )}
                <p className="mt-2 text-xs text-secondary-text">
                  {t('provenance.inventoryAsOf', { value: formatDateTime(total.inventoryValueAsOf) })}
                </p>
              </section>
            </div>
          </div>
          <section className="min-w-0" aria-labelledby="report-groups-heading">
            <h2 id="report-groups-heading" className="text-lg font-semibold text-ink">
              {t('groups.title', { label: t(`groupBy.${report.groupBy}`) })}
            </h2>
            {report.items.length === 0 ? (
              <p role="status" className="mt-4 border-y border-line py-4 text-sm text-secondary-text">
                {t('groups.empty')}
              </p>
            ) : (
              <>
                <table className="mt-3 hidden w-full border-collapse text-left text-sm md:table">
                  <thead>
                    <tr className="border-y border-line">
                      <th scope="col" className="py-2 pr-3 font-semibold text-ink">
                        {t('groups.name')}
                      </th>
                      <th scope="col" className="py-2 px-3 text-right font-semibold text-ink">
                        {t('groups.netRevenue')}
                      </th>
                      <th scope="col" className="py-2 px-3 text-right font-semibold text-ink">
                        {t('groups.knownCostProfit')}
                      </th>
                      <th scope="col" className="py-2 pl-3 text-right font-semibold text-ink">
                        {t('groups.missingCost')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {report.items.map((item) => (
                      <tr key={item.key}>
                        <th scope="row" className="py-3 pr-3 font-medium text-ink">
                          {item.label}
                        </th>
                        <td className="py-3 px-3 text-right tabular-nums">{money(item.allNetRevenueVnd)}</td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          {money(item.knownCostGrossProfitVnd)}
                        </td>
                        <td className="py-3 pl-3 text-right tabular-nums">
                          {money(item.missingCostGoodsRevenueVnd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="mt-3 divide-y divide-line border-y border-line md:hidden">
                  {report.items.map((item) => (
                    <li key={item.key} className="grid gap-2 py-4 text-sm">
                      <strong className="break-words text-ink">{item.label}</strong>
                      <p>
                        {t('groups.mobileAllNetRevenue')}
                        <span className="tabular-nums">{money(item.allNetRevenueVnd)}</span>
                      </p>
                      <p>
                        {t('groups.mobileKnownCostProfit')}
                        <span className="tabular-nums">{money(item.knownCostGrossProfitVnd)}</span>
                      </p>
                      <p>
                        {t('groups.mobileMissingCost')}
                        <span className="tabular-nums">{money(item.missingCostGoodsRevenueVnd)}</span>
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {report.totalPages > 1 && (
              <nav aria-label={t('pagination.report')} className="mt-4 flex items-center gap-3 text-sm">
                <Button
                  type="button"
                  variant="outline"
                  disabled={report.page <= 1}
                  onClick={() => changePage(report.page - 1)}
                >
                  {t('pagination.previous')}
                </Button>
                <span>{t('pagination.page', { page: report.page, total: report.totalPages })}</span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={report.page >= report.totalPages}
                  onClick={() => changePage(report.page + 1)}
                >
                  {t('pagination.next')}
                </Button>
              </nav>
            )}
          </section>
          {missing && missing.items.length > 0 && (
            <section aria-labelledby="missing-orders-heading" className="border border-line bg-surface p-4">
              <h2 id="missing-orders-heading" className="font-semibold text-ink">
                {t('missingOrders.title')}
              </h2>
              <ul className="mt-3 divide-y divide-line">
                {missing.items.map((entry, index) => (
                  <li
                    key={`${entry.orderId}-${entry.orderItemId}-${index}`}
                    className="flex flex-wrap justify-between gap-2 py-2 text-sm"
                  >
                    {entry.orderId ? (
                      <Link
                        to={`/admin/orders/${entry.orderId}`}
                        className="text-forest underline underline-offset-4"
                      >
                        {entry.orderCode ?? entry.orderId}
                      </Link>
                    ) : (
                      <span>{t('missingOrders.noOrderLink')}</span>
                    )}
                    <span className="text-secondary-text">{entry.reason}</span>
                  </li>
                ))}
              </ul>
              <p role="status" className="mt-2 text-sm text-secondary-text">
                {t('missingOrders.summary', { count: missing.totalItems })}
              </p>
              {missing.totalPages > 1 && (
                <nav aria-label={t('pagination.missing')} className="mt-4 flex items-center gap-3 text-sm">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={missing.page <= 1}
                    onClick={() => changeMissingPage(missing.page - 1)}
                  >
                    {t('pagination.previous')}
                  </Button>
                  <span>{t('pagination.page', { page: missing.page, total: missing.totalPages })}</span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={missing.page >= missing.totalPages}
                    onClick={() => changeMissingPage(missing.page + 1)}
                  >
                    {t('pagination.next')}
                  </Button>
                </nav>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
