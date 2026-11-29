export type ReportScope = 'REAL' | 'UNCLASSIFIED';
export type ReportChartGroupBy = 'day' | 'month' | 'year';

/**
 * Mặc định khi URL không có `from`/`to`: đầu tháng hiện tại đến hôm nay,
 * theo giờ Việt Nam. Scope mặc định là `REAL` theo contract 012; chỉ giá trị
 * lạ/DEMO lịch sử rơi về `UNCLASSIFIED`, không tự nâng cấp phân loại đơn.
 */
export function vietnamReportDefaults(now: number = Date.now()): {
  from: string; to: string; scope: ReportScope;
} {
  const today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  return { from: `${today.slice(0, 7)}-01`, to: today, scope: 'REAL' };
}

/** Không có `scope` → `REAL`; `DEMO`/giá trị lạ → `UNCLASSIFIED` (fail-closed). */
export function normalizeReportScopeParam(raw: string | null): ReportScope {
  return raw === null || raw === 'REAL' ? 'REAL' : 'UNCLASSIFIED';
}

/** Kỳ biểu đồ mặc định là ngày; giá trị lạ không làm API báo cáo trả 400. */
export function normalizeReportChartGroupParam(raw: string | null): ReportChartGroupBy {
  return raw === 'month' || raw === 'year' ? raw : 'day';
}
