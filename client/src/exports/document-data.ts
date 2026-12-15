import type { AdminOrderDetailSnapshot, BusinessReportDto } from '../api';

export type ExportRow = readonly string[];

function safeCell(value: string): string {
  // Spreadsheet programs interpret these prefixes as formulas, even inside quoted CSV fields.
  const normalized = value.replace(/[\r\n\t]+/gu, ' ').trim();
  if (/^-?(0|[1-9]\d*)$/u.test(normalized)) return normalized;
  return /^[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/u.test(normalized) ? `'${normalized}` : normalized;
}

export function toCsv(rows: readonly ExportRow[]): string {
  return `\uFEFF${rows
    .map((row) => row.map((value) => `"${safeCell(value).replace(/"/gu, '""')}"`).join(','))
    .join('\r\n')}\r\n`;
}

const unknown = 'Chưa đủ dữ liệu';
const vnd = (value: string | null | undefined) => (value === null || value === undefined ? unknown : value);

export function reportDocument(report: BusinessReportDto) {
  const summary = report.summary;
  const meta: ExportRow[] = [
    ['BÁO CÁO KINH DOANH', ''],
    ['Từ ngày', report.from],
    ['Đến ngày', report.to],
    ['Múi giờ', report.timezone],
    ['Nhóm theo', report.groupBy],
    ['Biểu đồ theo', report.appliedFilters.chartGroupBy],
    ['Từ khóa', report.appliedFilters.q ?? ''],
    ['Danh mục ID', report.appliedFilters.categoryId ?? ''],
    ['Sản phẩm ID', report.appliedFilters.productId ?? ''],
    ['SKU ID', report.appliedFilters.skuId ?? ''],
    ['Tổng nhóm', String(report.totalItems)],
  ];
  const totals: ExportRow[] = [
    ['Doanh thu hàng (VND)', vnd(summary.allGoodsRevenueVnd)],
    ['Giảm trừ (VND)', vnd(summary.allDeductionsVnd)],
    ['Doanh thu thuần (VND)', vnd(summary.allNetRevenueVnd)],
    ['Giá vốn nhóm đủ dữ liệu (VND)', vnd(summary.knownCostCogsVnd)],
    ['Lãi gộp nhóm đủ vốn (VND)', vnd(summary.knownCostGrossProfitVnd)],
    ['Biên lãi gộp nhóm đủ vốn (%)', vnd(summary.knownCostGrossMarginPercent)],
    ['Lãi gộp toàn bộ (VND)', vnd(summary.allGrossProfitVnd)],
    ['Biên lãi gộp toàn bộ (%)', vnd(summary.allGrossMarginPercent)],
    ['Doanh thu thiếu giá vốn (VND)', vnd(summary.missingCostGoodsRevenueVnd)],
    ['Số đơn thiếu giá vốn', String(summary.missingCostOrderCount)],
    [
      'Dòng giá vốn ước tính',
      summary.costSourceLineCounts ? String(summary.costSourceLineCounts.ESTIMATED) : unknown,
    ],
    ['Tiền đã thu theo sự kiện (VND)', vnd(summary.collectedVnd)],
    ['Tiền đã hoàn theo sự kiện (VND)', vnd(summary.refundedVnd)],
    ['Trạng thái dữ liệu tiền', summary.cashDataState],
    ['Cơ sở tiền thu/hoàn', report.cashBasis],
    ['Giá trị tồn hiện tại, không thuộc kỳ (VND)', vnd(summary.inventoryValueNowVnd)],
    ['Giá trị tồn tại lúc', summary.inventoryValueAsOf],
    ['SKU thiếu giá vốn hiện tại', String(summary.inventoryMissingCostSkuCount)],
  ];
  const columns: ExportRow = [
    'Nhóm',
    'Doanh thu thuần (VND)',
    'Lãi nhóm đủ vốn (VND)',
    'Doanh thu thiếu vốn (VND)',
  ];
  const groups = report.items.map((item): ExportRow => [
    item.label,
    vnd(item.allNetRevenueVnd),
    vnd(item.knownCostGrossProfitVnd),
    vnd(item.missingCostGoodsRevenueVnd),
  ]);
  return {
    kind: 'report' as const,
    title: 'Báo cáo kinh doanh',
    subtitle: `${report.from} – ${report.to} · Asia/Ho_Chi_Minh`,
    notes: [
      'Doanh thu khác tiền thực thu; giá vốn ước tính không phải giá mua đã chứng thực.',
      summary.costProvenanceNote ?? '',
      'Giá trị tồn là ảnh chụp hiện tại, không phải số dư cuối kỳ.',
      ...(report.items.length === 0 ? ['Không có nhóm trong kỳ đã lọc.'] : []),
    ].filter(Boolean),
    columns,
    groups,
    details: meta.slice(1),
    csvRows: [...meta, [], ...totals, [], columns, ...groups] as ExportRow[],
    totals,
  };
}

export function salesSlipDocument(order: AdminOrderDetailSnapshot) {
  const receivable = order.financialSummary.receivable;
  const integer = (value: unknown): value is string =>
    typeof value === 'string' && /^(0|[1-9]\d*)$/u.test(value);
  if (
    !integer(order.totalVnd) ||
    !integer(order.subtotalVnd) ||
    !integer(order.shippingFeeVnd) ||
    !integer(order.discountVnd) ||
    !integer(receivable.totalVnd) ||
    order.totalVnd !== receivable.totalVnd ||
    receivable.subtotalVnd !== order.subtotalVnd ||
    receivable.shippingFeeVnd !== order.shippingFeeVnd ||
    order.items.some(
      (item) =>
        !integer(item.unitPriceVnd) ||
        !integer(item.quantity) ||
        !integer(item.lineTotalVnd) ||
        BigInt(item.unitPriceVnd) * BigInt(item.quantity) !== BigInt(item.lineTotalVnd),
    ) ||
    order.items.reduce((sum, item) => sum + BigInt(item.lineTotalVnd), 0n) !== BigInt(order.subtotalVnd) ||
    BigInt(order.subtotalVnd) + BigInt(order.shippingFeeVnd) - BigInt(order.discountVnd) !==
      BigInt(order.totalVnd)
  ) {
    throw new Error('Đơn hàng chưa đủ số liệu để xuất phiếu bán hàng.');
  }
  const address = order.shippingAddress;
  const meta: ExportRow[] = [
    ['PHIẾU BÁN HÀNG — KHÔNG PHẢI HÓA ĐƠN THUẾ', ''],
    ['Mã đơn', order.orderCode],
    ['Ngày đặt', order.createdAt],
    ['Trạng thái đơn', order.status],
    [
      'Nguồn đơn',
      order.demoOnly || order.simulationProviderId === 'LOCAL_SIMULATOR' ? 'Dữ liệu mẫu' : 'Đơn hàng',
    ],
    ['Người nhận', address.recipientName],
    ['Điện thoại', address.phone],
    ['Địa chỉ', [address.streetAddress, address.wardName, address.localityName].filter(Boolean).join(', ')],
    ['Phương thức thanh toán', order.financialSummary.collection.method ?? unknown],
    ['Trạng thái thanh toán', order.financialSummary.collection.status ?? unknown],
    ['Đã phân bổ cho đơn (VND)', vnd(order.financialSummary.collection.allocatedAmountVnd)],
    ['Đã hoàn (VND)', vnd(order.financialSummary.refund.refundedAmountVnd)],
  ];
  const columns: ExportRow = ['Sản phẩm / SKU', 'Số lượng', 'Đơn giá (VND)', 'Thành tiền (VND)'];
  const items = order.items.map((item): ExportRow => [
    `${item.productName} / ${item.sku}`,
    item.quantity,
    item.unitPriceVnd,
    item.lineTotalVnd,
  ]);
  const totals: ExportRow[] = [
    ['Tiền hàng (VND)', order.subtotalVnd],
    ['Phí giao (VND)', order.shippingFeeVnd],
    ['Giảm giá (VND)', order.discountVnd],
    ['Tổng phải thu (VND)', order.totalVnd],
  ];
  return {
    kind: 'sales-slip' as const,
    title: 'Phiếu bán hàng',
    subtitle: `Đơn ${order.orderCode} · ${order.createdAt} · Không phải hóa đơn thuế`,
    notes: [
      'Thông tin từ đơn hàng; không phải hóa đơn điện tử hoặc chứng từ thuế.',
      'Trạng thái thanh toán và tiền hoàn được ghi riêng, không làm thay đổi tổng phải thu lúc đặt.',
    ],
    columns,
    groups: items,
    details: meta.slice(1),
    totals,
    csvRows: [...meta, [], columns, ...items, [], ...totals] as ExportRow[],
  };
}
