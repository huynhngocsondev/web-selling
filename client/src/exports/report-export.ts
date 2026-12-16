import { getBusinessReport, type BusinessReportDto } from '../api';

/** A complete set of grouped rows, or an error; never silently export one page as a full report. */
export async function loadReportForExport(
  filters: URLSearchParams,
  read: typeof getBusinessReport = getBusinessReport,
  signal?: AbortSignal,
): Promise<BusinessReportDto> {
  const params = new URLSearchParams(filters);
  params.set('limit', '50');
  params.set('page', '1');
  const first = await read(params, signal);
  signal?.throwIfAborted();
  if (first.page !== 1 || first.pageSize !== 50) {
    throw new Error('Báo cáo không trả đúng trang yêu cầu; không xuất file một phần.');
  }
  if (first.totalItems > 500 || first.totalPages > 10) {
    throw new Error('Báo cáo có hơn 500 nhóm. Hãy thu hẹp khoảng ngày hoặc bộ lọc trước khi xuất.');
  }
  const items = [...first.items];
  const fingerprint = (report: BusinessReportDto) =>
    JSON.stringify({
      from: report.from,
      to: report.to,
      timezone: report.timezone,
      groupBy: report.groupBy,
      filters: { ...report.appliedFilters, page: undefined },
      cashBasis: report.cashBasis,
      summary: { ...report.summary, inventoryValueAsOf: undefined },
      chart: report.chart,
    });
  const initialFingerprint = fingerprint(first);
  for (let page = 2; page <= first.totalPages; page += 1) {
    params.set('page', String(page));
    const next = await read(params, signal);
    signal?.throwIfAborted();
    if (
      next.page !== page ||
      next.pageSize !== first.pageSize ||
      next.totalItems !== first.totalItems ||
      next.totalPages !== first.totalPages ||
      fingerprint(next) !== initialFingerprint
    ) {
      throw new Error('Báo cáo thay đổi trong lúc xuất. Hãy tải lại và thử lại.');
    }
    items.push(...next.items);
  }
  if (items.length !== first.totalItems || new Set(items.map((item) => item.key)).size !== items.length) {
    throw new Error('Dữ liệu báo cáo không đầy đủ; không xuất file một phần.');
  }
  if (first.totalPages > 1) {
    params.set('page', '1');
    const check = await read(params, signal);
    signal?.throwIfAborted();
    if (
      fingerprint(check) !== initialFingerprint ||
      JSON.stringify(check.items) !== JSON.stringify(first.items)
    ) {
      throw new Error('Báo cáo thay đổi trong lúc xuất. Hãy tải lại và thử lại.');
    }
  }
  return { ...first, items, page: 1, pageSize: 50 };
}
