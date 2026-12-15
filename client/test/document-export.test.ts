import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { AdminOrderDetailSnapshot, BusinessReportDto } from '../src/api.ts';
import { reportDocument, salesSlipDocument, toCsv } from '../src/exports/document-data.ts';
import { createDocumentPdf } from '../src/exports/pdf-documents.ts';
import { loadReportForExport } from '../src/exports/report-export.ts';

const report = {
  from: '2026-12-01',
  to: '2026-12-15',
  groupBy: 'day',
  timezone: 'Asia/Ho_Chi_Minh',
  cashBasis: 'Tiền thu/hoàn không phân bổ theo sản phẩm',
  appliedFilters: {
    q: '=IMPORT("x")',
    chartGroupBy: 'month',
    categoryId: null,
    productId: null,
    skuId: null,
  },
  summary: {
    allGoodsRevenueVnd: '120000',
    allDeductionsVnd: '20000',
    allNetRevenueVnd: '100000',
    knownCostCogsVnd: '70000',
    knownCostGrossProfitVnd: '30000',
    allGrossProfitVnd: null,
    missingCostGoodsRevenueVnd: '40000',
    missingCostOrderCount: 1,
    costSourceLineCounts: { GROUNDED: 0, ESTIMATED: 1 },
    collectedVnd: null,
    refundedVnd: '0',
    cashDataState: 'INCOMPLETE',
    inventoryValueNowVnd: null,
    inventoryValueAsOf: '2026-12-15T03:00:00.000Z',
    inventoryMissingCostSkuCount: 2,
  },
  items: [
    {
      key: '2026-12-15',
      label: 'Ngày 15/12',
      allNetRevenueVnd: '100000',
      knownCostGrossProfitVnd: '30000',
      missingCostGoodsRevenueVnd: '40000',
    },
  ],
  totalItems: 1,
  totalPages: 1,
  page: 1,
  pageSize: 50,
} as BusinessReportDto;

test('CSV preserves VND integers and missing amounts without spreadsheet formulas', () => {
  const csv = toCsv(reportDocument(report).csvRows);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /"Từ khóa","'=IMPORT\(""x""\)"/);
  assert.match(csv, /"Tiền đã thu theo sự kiện \(VND\)","Chưa đủ dữ liệu"/);
  assert.match(csv, /"Tiền đã hoàn theo sự kiện \(VND\)","0"/);
  assert.match(csv, /"Ngày 15\/12","100000","30000","40000"/);
  assert.equal(toCsv([['\r\n+SUM(1)', '@x', 'abc"def']]), '\uFEFF"\'+SUM(1)","\'@x","abc""def"\r\n');
  assert.equal(toCsv([['-123', '-1+2']]), '\uFEFF"-123","\'-1+2"\r\n');
});

test('sales slip rejects inconsistent totals and never claims to be a tax invoice', () => {
  const order = {
    id: 'a',
    orderCode: 'OD-001',
    createdAt: '2026-12-15T00:00:00.000Z',
    status: 'COMPLETED',
    totalVnd: '115000',
    subtotalVnd: '100000',
    shippingFeeVnd: '20000',
    discountVnd: '5000',
    shippingAddress: {
      recipientName: '=DANGER',
      phone: '0000000000',
      streetAddress: 'Đường Gỗ',
      wardName: 'Phường A',
      localityName: 'Hà Nội',
    },
    financialSummary: {
      receivable: { subtotalVnd: '100000', shippingFeeVnd: '20000', totalVnd: '115000' },
      collection: { method: 'COD', status: 'PAID', allocatedAmountVnd: '115000' },
      refund: { refundedAmountVnd: null },
    },
    items: [
      { productName: 'Bàn gỗ', sku: 'BG-1', quantity: '1', unitPriceVnd: '100000', lineTotalVnd: '100000' },
    ],
  } as AdminOrderDetailSnapshot;
  const slip = salesSlipDocument(order);
  assert.match(toCsv(slip.csvRows), /PHIẾU BÁN HÀNG — KHÔNG PHẢI HÓA ĐƠN THUẾ/);
  assert.match(toCsv(slip.csvRows), /"'=DANGER"/);
  assert.match(toCsv(slip.csvRows), /"Đã hoàn \(VND\)","Chưa đủ dữ liệu"/);
  assert.throws(() =>
    salesSlipDocument({
      ...order,
      financialSummary: {
        ...order.financialSummary,
        receivable: { ...order.financialSummary.receivable, totalVnd: '0' },
      },
    }),
  );
});

test('export loads all filtered groups and refuses partial or changed pagination', async () => {
  const filters = new URLSearchParams({ from: report.from, to: report.to, groupBy: report.groupBy });
  const pages: number[] = [];
  const twoPages = async (params: URLSearchParams): Promise<BusinessReportDto> => {
    const page = Number(params.get('page'));
    pages.push(page);
    assert.equal(params.get('limit'), '50');
    return {
      ...report,
      page,
      totalPages: 2,
      totalItems: 2,
      items: [{ ...report.items[0]!, key: `day-${page}` }],
    };
  };
  const complete = await loadReportForExport(filters, twoPages);
  assert.deepEqual(pages, [1, 2, 1]);
  assert.equal(complete.items.length, 2);
  await assert.rejects(
    loadReportForExport(filters, async (params) => ({
      ...(await twoPages(params)),
      totalItems: Number(params.get('page')) === 2 ? 3 : 2,
    })),
  );
  await assert.rejects(loadReportForExport(filters, async () => ({ ...report, totalItems: 501 })));
});

test('cancelled export stops before requesting another report page', async () => {
  const controller = new AbortController();
  const pages: number[] = [];
  const filters = new URLSearchParams({ from: report.from, to: report.to });
  await assert.rejects(
    loadReportForExport(
      filters,
      async (params) => {
        pages.push(Number(params.get('page')));
        controller.abort();
        return { ...report, totalPages: 2, totalItems: 2 };
      },
      controller.signal,
    ),
    { name: 'AbortError' },
  );
  assert.deepEqual(pages, [1]);
});

test('PDF embeds Vietnamese text and paginates many lines', async () => {
  const font = await readFile(new URL('../public/fonts/BeVietnamPro-Regular.ttf', import.meta.url));
  const data = reportDocument({
    ...report,
    items: Array.from({ length: 100 }, (_, index) => ({
      ...report.items[0]!,
      key: `day-${index}`,
      label: `Báo cáo ngày thứ ${index + 1} tại Hà Nội`,
    })),
    totalItems: 100,
  });
  const bytes = await createDocumentPdf(data, font);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 8)).startsWith('%PDF-'), true);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: bytes, useSystemFonts: false });
  const pdf = await task.promise;
  assert.ok(pdf.numPages > 1);
  const firstText = (await (await pdf.getPage(1)).getTextContent()).items
    .map((item) => ('str' in item ? item.str : ''))
    .join(' ');
  const secondText = (await (await pdf.getPage(2)).getTextContent()).items
    .map((item) => ('str' in item ? item.str : ''))
    .join(' ');
  assert.match(firstText, /Báo cáo kinh doanh/);
  assert.match(secondText, /Hà Nội/);
  assert.match(secondText, /Nhóm/);
  await task.destroy();
});

test('sales slip PDF separates product and SKU, aligns readable VND values, and keeps six lines on one page', async () => {
  const names = [
    'Sofa 3 Chỗ Moretti II Titanium',
    'Bàn Nước Bridge Mặt Marble Trắng 120Cm',
    'Tủ Tivi Maxine',
    'Giường Maxine 1M6',
    'Tủ Rượu Trunk Bar West Coast',
    'Bàn Nước Thin Trắng',
  ];
  const prices = ['19250000', '7800000', '13250000', '14900000', '11650000', '9400000'];
  const total = prices.reduce((sum, price) => sum + BigInt(price), 0n).toString();
  const order = {
    orderCode: 'OD-PDF-LAYOUT',
    createdAt: '2026-12-15T00:00:00.000Z',
    status: 'COMPLETED',
    totalVnd: total,
    subtotalVnd: total,
    shippingFeeVnd: '0',
    discountVnd: '0',
    shippingAddress: {
      recipientName: 'Nguyễn An',
      phone: '0900000000',
      streetAddress: '12 Phố Nội Thất',
      wardName: 'Phường A',
      localityName: 'Hà Nội',
    },
    financialSummary: {
      receivable: { subtotalVnd: total, shippingFeeVnd: '0', totalVnd: total },
      collection: { method: 'COD', status: 'PAID', allocatedAmountVnd: total },
      refund: { refundedAmountVnd: '0' },
    },
    items: names.map((productName, index) => ({
      productName,
      sku: `NX-${index + 1}-V02`,
      quantity: '1',
      unitPriceVnd: prices[index]!,
      lineTotalVnd: prices[index]!,
    })),
  } as AdminOrderDetailSnapshot;
  const font = await readFile(new URL('../public/fonts/BeVietnamPro-Regular.ttf', import.meta.url));
  const bytes = await createDocumentPdf(salesSlipDocument(order), font);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: bytes });
  const pdf = await task.promise;
  assert.equal(pdf.numPages, 1);
  const text = (await (await pdf.getPage(1)).getTextContent()).items.filter(
    (item): item is typeof item & { str: string; transform: number[] } => 'str' in item,
  );
  const get = (value: string) => text.find((item) => item.str === value);
  assert.ok(get(names[0]!));
  assert.ok(get('NX-1-V02'));
  assert.ok(get('19.250.000'));
  assert.ok(get('7.800.000'));
  assert.ok(get('0900000000'));
  assert.equal(get('0.900.000.000'), undefined);
  assert.ok(get('Tổng phải thu (VND)'));
  assert.ok(get(names[0]!)!.transform[5]! > get('NX-1-V02')!.transform[5]!);
  const nextProduct = text.find((item) => item.str.startsWith('Bàn Nước Bridge'));
  assert.ok(nextProduct);
  assert.ok(get('NX-1-V02')!.transform[5]! > nextProduct.transform[5]!);
  await task.destroy();
});

test('empty report keeps summary and explicitly says there are no matching groups', () => {
  const data = reportDocument({ ...report, items: [], totalItems: 0, totalPages: 0 });
  assert.equal(data.groups.length, 0);
  assert.ok(data.notes.some((note) => note.includes('Không có nhóm')));
  assert.match(toCsv(data.csvRows), /"Doanh thu thuần \(VND\)","100000"/);
});
