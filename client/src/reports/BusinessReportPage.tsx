import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChartNoAxesCombined } from 'lucide-react';
import {
  AuthApiError, getAdminCatalogCategories, getAdminCatalogProducts, getBusinessReport,
  getMissingCostOrders, type BusinessReportDto, type CatalogCategory, type CatalogProduct,
} from '../api';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import SectionHeading from '../components/SectionHeading';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { readPositivePage } from '../lib/list-query';
import { formatVnd } from '../payments/admin-financial-utils';
import { normalizeReportChartGroupParam, normalizeReportScopeParam, vietnamReportDefaults } from './report-defaults';
import BusinessReportChart from './BusinessReportChart';
import ReportFilterPickerDialog from './ReportFilterPickerDialog';

const options = {
  day: 'Theo ngày', product: 'Theo sản phẩm', category: 'Theo danh mục', sku: 'Theo SKU',
} as const;
const chartOptions = { day: 'Ngày', month: 'Tháng', year: 'Năm' } as const;
const money = (value: string | null) => value === null ? 'Chưa đủ dữ liệu' : formatVnd(value);

function flattenCategories(nodes: CatalogCategory[], result: CatalogCategory[] = []): CatalogCategory[] {
  for (const node of nodes) {
    result.push(node);
    flattenCategories(node.children ?? [], result);
  }
  return result;
}

interface ReportFilters {
  from: string; to: string; groupBy: string; chartGroupBy: string; scope: string;
  categoryId: string; productId: string; skuId: string; q: string;
}

export default function BusinessReportPage() {
  const [search, setSearch] = useSearchParams();
  const defaults = vietnamReportDefaults();
  const from = search.get('from') ?? defaults.from;
  const to = search.get('to') ?? defaults.to;
  const groupBy = search.get('groupBy') ?? 'day';
  const rawChartGroupBy = search.get('chartGroupBy');
  const chartGroupBy = normalizeReportChartGroupParam(rawChartGroupBy);
  const rawScope = search.get('scope');
  // Không có `scope` → REAL theo contract; `DEMO`/giá trị lạ vẫn fail-closed về UNCLASSIFIED.
  const scope = normalizeReportScopeParam(rawScope);
  const categoryId = search.get('categoryId') ?? '';
  const productId = search.get('productId') ?? '';
  const skuId = search.get('skuId') ?? '';
  const q = search.get('q') ?? '';
  const page = String(readPositivePage(search.get('page')));
  const missingPage = String(readPositivePage(search.get('missingPage')));
  const [draft, setDraft] = useState<ReportFilters>({ from, to, groupBy, chartGroupBy, scope, categoryId, productId, skuId, q });
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [skuPickerOpen, setSkuPickerOpen] = useState(false);
  const categoryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const productTriggerRef = useRef<HTMLButtonElement | null>(null);
  const skuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const reportFilterFallbackRef = useRef<HTMLFormElement | null>(null);
  const [catalog, setCatalog] = useState<{ categories: CatalogCategory[]; products: CatalogProduct[] }>({
    categories: [], products: [],
  });
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [report, setReport] = useState<BusinessReportDto | null>(null);
  const [missing, setMissing] = useState<Awaited<ReturnType<typeof getMissingCostOrders>> | null>(null);
  const [error, setError] = useState('');
  const [sourceTooLarge, setSourceTooLarge] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  const categoryOptions = useMemo(() => flattenCategories(catalog.categories), [catalog.categories]);
  const productOptions = useMemo(() => {
    if (!draft.categoryId) return catalog.products;
    return catalog.products.filter((product) => product.categoryId === draft.categoryId);
  }, [catalog.products, draft.categoryId]);
  const skuOptions = useMemo(() => {
    let products = catalog.products;
    if (draft.productId) products = products.filter((product) => product.id === draft.productId);
    else if (draft.categoryId) products = products.filter((product) => product.categoryId === draft.categoryId);
    return products.flatMap((product) => product.variants.map((variant) => ({
      id: variant.id, sku: variant.sku, productName: product.name,
    })));
  }, [catalog.products, draft.categoryId, draft.productId]);

  useEffect(() => {
    let current = true;
    void Promise.all([
      getAdminCatalogCategories(),
      getAdminCatalogProducts({ limit: 50 }),
    ]).then(([categories, products]) => {
      if (current) setCatalog({ categories, products: products.items });
    }).catch(() => {
      if (current) setCatalog({ categories: [], products: [] });
    }).finally(() => { if (current) setCatalogLoaded(true); });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    setDraft({ from, to, groupBy, chartGroupBy, scope, categoryId, productId, skuId, q });
  }, [from, to, groupBy, chartGroupBy, scope, categoryId, productId, skuId, q]);

  useEffect(() => {
    if (search.get('page') === page && search.get('missingPage') === missingPage) return;
    const next = new URLSearchParams(search);
    next.set('page', page);
    next.set('missingPage', missingPage);
    setSearch(next, { replace: true });
  }, [search, setSearch, page, missingPage]);

  useEffect(() => {
    if (rawScope === null || rawScope === 'REAL' || rawScope === 'UNCLASSIFIED') return;
    const next = new URLSearchParams(search);
    next.set('scope', 'UNCLASSIFIED');
    setSearch(next, { replace: true });
  }, [rawScope, search, setSearch]);

  useEffect(() => {
    if (rawChartGroupBy === null || rawChartGroupBy === chartGroupBy) return;
    const next = new URLSearchParams(search);
    next.set('chartGroupBy', chartGroupBy);
    setSearch(next, { replace: true });
  }, [rawChartGroupBy, chartGroupBy, search, setSearch]);

  function reportParams(pageValue: string) {
    const params = new URLSearchParams({ from, to, groupBy, chartGroupBy, scope, page: pageValue });
    for (const [key, value] of Object.entries({ categoryId, productId, skuId, q })) {
      if (value) params.set(key, value);
    }
    return params;
  }

  useEffect(() => {
    let current = true;
    const missingParams = new URLSearchParams({ from, to, scope, page: missingPage });
    if (q) missingParams.set('q', q);
    setLoading(true); setReport(null); setMissing(null); setError(''); setSourceTooLarge(false);
    void getBusinessReport(reportParams(page)).then(async (data) => {
      if (!current) return;
      setReport(data);
      const missingResult = await getMissingCostOrders(missingParams);
      if (!current) return;
      setMissing(missingResult);
      if (data.page !== Number(page) || missingResult.page !== Number(missingPage)) {
        const next = new URLSearchParams({ from, to, groupBy, chartGroupBy, scope,
          page: String(data.page), missingPage: String(missingResult.page) });
        for (const [key, value] of Object.entries({ categoryId, productId, skuId, q })) {
          if (value) next.set(key, value);
        }
        setSearch(next, { replace: true });
      }
    }).catch((caught: unknown) => {
      if (!current) return;
      if (caught instanceof AuthApiError && caught.code === 'REPORT_SOURCE_TOO_LARGE') {
        // The API deliberately does not return a partial period report. Never keep an
        // earlier period's numbers on screen alongside the "no partial report" notice.
        setReport(null);
        setMissing(null);
        setSourceTooLarge(true);
      } else {
        setError(caught instanceof Error ? caught.message : 'Chưa tải được báo cáo.');
      }
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [from, to, groupBy, chartGroupBy, scope, categoryId, productId, skuId, q, page, missingPage, refresh, setSearch]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams({ from: draft.from, to: draft.to, groupBy: draft.groupBy,
      chartGroupBy: draft.chartGroupBy, scope: draft.scope, page: '1', missingPage: '1' });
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

  const total = report?.summary;
  const applied = report?.appliedFilters;
  const appliedName = (kind: 'category' | 'product' | 'sku', id: string | null) => {
    if (!id) return '';
    if (kind === 'category') return categoryOptions.find((item) => item.id === id)?.name ?? id;
    if (kind === 'product') return productOptions.find((item) => item.id === id)?.name ?? id;
    return skuOptions.find((item) => item.id === id)?.sku ?? id;
  };
  const appliedLabels = applied ? [
    applied.q ? `Từ khóa: ${applied.q}` : '',
    applied.categoryId ? `Danh mục: ${appliedName('category', applied.categoryId)}` : '',
    applied.productId ? `Sản phẩm: ${appliedName('product', applied.productId)}` : '',
    applied.skuId ? `SKU: ${appliedName('sku', applied.skuId)}` : '',
    report?.chart ? `Biểu đồ: ${chartOptions[report.chart.groupBy]}` : '',
    `Trang ${applied.page}/${report?.totalPages ?? 1}`,
  ].filter(Boolean).join(' · ') : '';

  return <div className="grid min-w-0 gap-6">
    <header className="border-b border-line pb-5">
      <SectionHeading level="h1" icon={<ChartNoAxesCombined className="size-4" />} title="Báo cáo kinh doanh"
        description="Kỳ báo cáo theo giờ Việt Nam (Asia/Ho_Chi_Minh). Doanh thu, tiền thu/hoàn và giá vốn là các nghiệp vụ riêng." />
      <Link to="/admin/inventory/costs" className="inline-flex min-h-11 items-center text-sm text-forest underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">Đối chiếu giá vốn tồn</Link>
    </header>
    <details className="group border border-line bg-surface" open>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <span>Bộ lọc báo cáo</span>
        <span className="text-sm font-normal text-secondary-text">{appliedLabels || 'Chọn kỳ và nguồn rồi tìm kiếm'}</span>
      </summary>
      <form ref={reportFilterFallbackRef} onSubmit={apply} className="grid gap-4 border-t border-line p-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Lọc báo cáo kinh doanh">
        <label className="grid gap-1 text-sm text-ink">Từ ngày<Input type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} required /></label>
        <label className="grid gap-1 text-sm text-ink">Đến ngày<Input type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} required /></label>
        <label className="grid gap-1 text-sm text-ink">Bảng nhóm theo
          <select className="min-h-11 rounded-md border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-ring"
            value={draft.groupBy} onChange={(event) => setDraft({ ...draft, groupBy: event.target.value })}>
            {Object.entries(options).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-ink">Biểu đồ theo
          <select className="min-h-11 rounded-md border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-ring"
            value={draft.chartGroupBy} onChange={(event) => setDraft({ ...draft, chartGroupBy: event.target.value })}>
            {Object.entries(chartOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-ink">Nguồn giao dịch
          <select className="min-h-11 rounded-md border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-ring"
            value={draft.scope} onChange={(event) => setDraft({ ...draft, scope: event.target.value })}>
            <option value="REAL">Đã xác nhận giao dịch thật</option>
            <option value="UNCLASSIFIED">Chưa phân loại</option>
          </select>
        </label>
        <div className="grid gap-1 text-sm text-ink">
          <span>Danh mục</span>
          <Button type="button" ref={categoryTriggerRef} variant="outline" className="min-h-11 w-full justify-start truncate" onClick={() => setCategoryPickerOpen(true)}>
            {categoryOptions.find((item) => item.id === draft.categoryId)?.name ?? (draft.categoryId || 'Chọn danh mục')}
          </Button>
        </div>
        <div className="grid gap-1 text-sm text-ink">
          <span>Sản phẩm</span>
          <Button type="button" ref={productTriggerRef} variant="outline" className="min-h-11 w-full justify-start truncate" onClick={() => setProductPickerOpen(true)}>
            {productOptions.find((item) => item.id === draft.productId)?.name ?? (draft.productId || 'Chọn sản phẩm')}
          </Button>
        </div>
        <div className="grid gap-1 text-sm text-ink">
          <span>SKU</span>
          <Button type="button" ref={skuTriggerRef} variant="outline" className="min-h-11 w-full justify-start truncate" onClick={() => setSkuPickerOpen(true)}>
            {skuOptions.find((item) => item.id === draft.skuId)?.sku ?? (draft.skuId || 'Chọn SKU')}
          </Button>
        </div>
        <label className="grid gap-1 text-sm text-ink sm:col-span-2 lg:col-span-3">Tìm tên, mã hoặc SKU
          <Input value={draft.q} maxLength={100} onChange={(event) => setDraft({ ...draft, q: event.target.value })} />
        </label>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-1">
          <Button type="submit" variant="outline" disabled={loading}>Tìm kiếm</Button>
          <Button type="button" variant="outline" onClick={() => setRefresh((value) => value + 1)}>Tải lại</Button>
        </div>
        <datalist id="report-category-options">
          {categoryOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </datalist>
        <datalist id="report-product-options">
          {productOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </datalist>
        <datalist id="report-sku-options">
          {skuOptions.map((item) => <option key={item.id} value={item.id}>{item.sku} — {item.productName}</option>)}
        </datalist>
      </form>
      <ReportFilterPickerDialog open={categoryPickerOpen} title="Chọn danh mục" description="Tìm và chọn danh mục để lọc báo cáo."
        options={[{ id: '', label: 'Tất cả danh mục' }, ...categoryOptions.map((item) => ({ id: item.id, label: item.name }))]} selectedId={draft.categoryId}
        triggerRef={categoryTriggerRef} fallbackFocusRef={reportFilterFallbackRef}
        onClose={() => setCategoryPickerOpen(false)} onSelect={(id) => setDraft((current) => {
          const next = { ...current, categoryId: id };
          if (id && current.productId) {
            const product = catalog.products.find((item) => item.id === current.productId);
            if (!product || product.categoryId !== id) { next.productId = ''; next.skuId = ''; }
          }
          if (!id) { next.productId = ''; next.skuId = ''; }
          return next;
        })} />
      <ReportFilterPickerDialog open={productPickerOpen} title="Chọn sản phẩm" description="Tìm và chọn sản phẩm để lọc báo cáo."
        options={[{ id: '', label: 'Tất cả sản phẩm' }, ...productOptions.map((item) => ({ id: item.id, label: item.name }))]} selectedId={draft.productId}
        triggerRef={productTriggerRef} fallbackFocusRef={reportFilterFallbackRef}
        onClose={() => setProductPickerOpen(false)} onSelect={(id) => setDraft((current) => {
          const product = catalog.products.find((item) => item.id === id);
          const next = { ...current, productId: id, categoryId: product ? product.categoryId : current.categoryId };
          if (id) {
            if (current.skuId) {
              const skuProduct = catalog.products.find((item) => item.variants.some((variant) => variant.id === current.skuId));
              if (!skuProduct || skuProduct.id !== id) next.skuId = '';
            }
          } else {
            next.skuId = '';
          }
          return next;
        })} />
      <ReportFilterPickerDialog open={skuPickerOpen} title="Chọn SKU" description="Tìm và chọn SKU để lọc báo cáo."
        options={[{ id: '', label: 'Tất cả SKU' }, ...skuOptions.map((item) => ({ id: item.id, label: `${item.sku} — ${item.productName}` }))]} selectedId={draft.skuId}
        triggerRef={skuTriggerRef} fallbackFocusRef={reportFilterFallbackRef}
        onClose={() => setSkuPickerOpen(false)} onSelect={(id) => setDraft((current) => {
          if (!id) return { ...current, skuId: '' };
          const product = catalog.products.find((item) => item.variants.some((variant) => variant.id === id));
          return { ...current, skuId: id, productId: product?.id ?? current.productId, categoryId: product?.categoryId ?? current.categoryId };
        })} />
    </details>
    {!catalogLoaded && <p role="status" className="text-sm text-secondary-text">Đang tải gợi ý danh mục, sản phẩm và SKU…</p>}
    {sourceTooLarge && <FormMessage title="Kỳ báo cáo quá lớn" action={<Button type="button" variant="outline" onClick={() => {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : vietnamReportDefaults().to;
      const next = new URLSearchParams({ from: day, to: day, groupBy, chartGroupBy, scope, page: '1', missingPage: '1' });
      for (const [key, value] of Object.entries({ categoryId, productId, skuId, q })) {
        if (value) next.set(key, value);
      }
      setSearch(next);
    }}>Thu hẹp về một ngày</Button>}
      message="Kỳ này có quá nhiều sự kiện. Hãy chọn khoảng ngày ngắn hơn; hệ thống không trả báo cáo một phần." />}
    {error && <FormMessage title="Chưa tải được báo cáo" message={error} action={<Button type="button" variant="outline" onClick={() => setRefresh((value) => value + 1)}>Thử lại</Button>} />}
    {loading && <LoadingStatus>Đang đối chiếu sự kiện kinh doanh…</LoadingStatus>}
    {!loading && !sourceTooLarge && report && total && <div aria-live="polite" className="grid gap-6">
      {report.scope === 'REAL' && report.unclassifiedOrderCount > 0 && <FormMessage variant="info"
        title="Còn đơn chưa phân loại" message={`${report.unclassifiedOrderCount} đơn trong kỳ chưa có nguồn được xác nhận; không thuộc số liệu REAL.`} />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <section className="border-t-2 border-forest pt-4" aria-labelledby="report-net-heading">
          <h2 id="report-net-heading" className="text-sm font-semibold text-secondary-text">Doanh thu thuần toàn bộ</h2>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{money(total.allNetRevenueVnd)}</p>
          <p className="mt-1 text-xs text-secondary-text">Tiền hàng {money(total.allGoodsRevenueVnd)} · Giảm trừ {money(total.allDeductionsVnd)}</p>
        </section>
        <section className="border-t-2 border-line pt-4" aria-labelledby="report-profit-heading">
          <h2 id="report-profit-heading" className="text-sm font-semibold text-secondary-text">Lãi gộp nhóm đủ vốn</h2>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{money(total.knownCostGrossProfitVnd)}</p>
          <p className="mt-1 text-xs text-secondary-text">COGS {money(total.knownCostCogsVnd)} · Biên lãi {total.knownCostGrossMarginPercent === null ? '—' : `${total.knownCostGrossMarginPercent}%`}</p>
        </section>
        <section className="border-t-2 border-line pt-4" aria-labelledby="report-missing-heading">
          <h2 id="report-missing-heading" className="text-sm font-semibold text-secondary-text">Nhóm thiếu dữ liệu</h2>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{money(total.missingCostGoodsRevenueVnd)}</p>
          <p className="mt-1 text-xs text-secondary-text">{total.missingCostOrderCount} đơn thiếu · Tổn thất {money(total.lossVnd)}</p>
        </section>
        <section className="border-t-2 border-line pt-4" aria-labelledby="report-inventory-heading">
          <h2 id="report-inventory-heading" className="text-sm font-semibold text-secondary-text">Giá trị tồn hiện tại</h2>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{money(total.inventoryValueNowVnd)}</p>
          <p className="mt-1 text-xs text-secondary-text">{total.inventoryMissingCostSkuCount} SKU thiếu giá · Có căn cứ {money(total.inventoryValueGroundedVnd ?? '0')}</p>
        </section>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,0.65fr)]">
        {report.chart && <BusinessReportChart chart={report.chart} />}
        <div className="grid gap-4">
          <section className="border border-line bg-surface p-4" aria-labelledby="report-cash-heading">
            <h2 id="report-cash-heading" className="font-semibold text-ink">Tiền đã thu và đã hoàn</h2>
            <dl className="mt-3 grid gap-2 text-sm">
              <div className="flex justify-between gap-2"><dt>Tiền đã thu</dt><dd className="tabular-nums">{money(total.collectedVnd)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Tiền đã hoàn</dt><dd className="tabular-nums">{money(total.refundedVnd)}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-secondary-text">{total.cashDataState === 'COMPLETE'
              ? `Đã đối chiếu ${total.cashEventCount} sự kiện tiền.` : 'Có chứng từ chưa rõ số tiền; không hiển thị số 0 thay cho dữ liệu thiếu.'}</p>
          </section>
          <section className="border border-line bg-surface p-4" aria-labelledby="report-scope-heading">
            <h2 id="report-scope-heading" className="font-semibold text-ink">Nguồn và provenance</h2>
            <p className="mt-2 text-sm text-secondary-text">Lãi gộp toàn bộ: {money(total.allGrossProfitVnd)}.</p>
            {(total.costSourceLineCounts?.ESTIMATED ?? 0) > 0 && (
              <p role="status" className="mt-2 border-l-2 border-walnut pl-3 text-sm text-secondary-text">
                {total.costProvenanceNote} Dòng COGS ước tính: {total.costSourceLineCounts?.ESTIMATED}.
              </p>
            )}
            <p className="mt-2 text-xs text-secondary-text">Truy vấn lúc {new Date(total.inventoryValueAsOf).toLocaleString('vi-VN')}.</p>
          </section>
        </div>
      </div>
      <section className="min-w-0" aria-labelledby="report-groups-heading">
        <h2 id="report-groups-heading" className="text-lg font-semibold text-ink">Chi tiết {options[report.groupBy]}</h2>
        {report.items.length === 0 ? <p role="status" className="mt-4 border-y border-line py-4 text-sm text-secondary-text">Chưa có sự kiện kinh doanh phù hợp bộ lọc.</p>
          : <>
            <table className="mt-3 hidden w-full border-collapse text-left text-sm md:table">
              <thead><tr className="border-y border-line">
                <th scope="col" className="py-2 pr-3 font-semibold text-ink">Tên</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold text-ink">Doanh thu thuần</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold text-ink">Lãi nhóm đủ vốn</th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold text-ink">Thiếu vốn</th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {report.items.map((item) => <tr key={item.key}>
                  <th scope="row" className="py-3 pr-3 font-medium text-ink">{item.label}</th>
                  <td className="py-3 px-3 text-right tabular-nums">{money(item.allNetRevenueVnd)}</td>
                  <td className="py-3 px-3 text-right tabular-nums">{money(item.knownCostGrossProfitVnd)}</td>
                  <td className="py-3 pl-3 text-right tabular-nums">{money(item.missingCostGoodsRevenueVnd)}</td>
                </tr>)}
              </tbody>
            </table>
            <ul className="mt-3 divide-y divide-line border-y border-line md:hidden">
              {report.items.map((item) => <li key={item.key} className="grid gap-2 py-4 text-sm">
                <strong className="break-words text-ink">{item.label}</strong>
                <p>Doanh thu toàn bộ: <span className="tabular-nums">{money(item.allNetRevenueVnd)}</span></p>
                <p>Lãi nhóm đủ vốn: <span className="tabular-nums">{money(item.knownCostGrossProfitVnd)}</span></p>
                <p>Thiếu vốn: <span className="tabular-nums">{money(item.missingCostGoodsRevenueVnd)}</span></p>
              </li>)}
            </ul>
          </>}
        {report.totalPages > 1 && <nav aria-label="Phân trang báo cáo" className="mt-4 flex items-center gap-3 text-sm">
          <Button type="button" variant="outline" disabled={report.page <= 1} onClick={() => changePage(report.page - 1)}>Trước</Button>
          <span>Trang {report.page}/{report.totalPages}</span>
          <Button type="button" variant="outline" disabled={report.page >= report.totalPages} onClick={() => changePage(report.page + 1)}>Sau</Button>
        </nav>}
      </section>
      {missing && missing.items.length > 0 && <section aria-labelledby="missing-orders-heading" className="border border-line bg-surface p-4">
        <h2 id="missing-orders-heading" className="font-semibold text-ink">Đơn thiếu giá vốn cần đối chiếu</h2>
        <ul className="mt-3 divide-y divide-line">{missing.items.map((entry, index) =>
          <li key={`${entry.orderId}-${entry.orderItemId}-${index}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            {entry.orderId ? <Link to={`/admin/orders/${entry.orderId}`} className="text-forest underline underline-offset-4">{entry.orderCode ?? entry.orderId}</Link> : <span>Không có liên kết đơn</span>}
            <span className="text-secondary-text">{entry.reason}</span>
          </li>)}</ul>
        <p role="status" className="mt-2 text-sm text-secondary-text">{missing.totalItems} dòng thiếu giá trong cùng kỳ và từ khóa; danh sách này không lọc theo danh mục/SKU.</p>
        {missing.totalPages > 1 && <nav aria-label="Phân trang đơn thiếu giá vốn" className="mt-4 flex items-center gap-3 text-sm">
          <Button type="button" variant="outline" disabled={missing.page <= 1} onClick={() => changeMissingPage(missing.page - 1)}>Trước</Button>
          <span>Trang {missing.page}/{missing.totalPages}</span>
          <Button type="button" variant="outline" disabled={missing.page >= missing.totalPages} onClick={() => changeMissingPage(missing.page + 1)}>Sau</Button>
        </nav>}
      </section>}
    </div>}
  </div>;
}
