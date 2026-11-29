import { Types } from 'mongoose';
import BusinessEvent from '../models/BusinessEvent.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryCostBalance from '../models/InventoryCostBalance.js';
import Order from '../models/Order.js';
import PaymentEvent from '../models/PaymentEvent.js';
import ReportScopeClassification from '../models/ReportScopeClassification.js';
import { costStockTransitionStaged } from '../inventory/cost-stock-transition.js';
import { InventoryError, inventoryInvalid, inventoryUnavailable } from '../inventory/inventory-errors.js';
import { foldVietnameseSearch } from '../search-query.js';
import {
  summarizeBusinessEvents, summarizeReportPayments, vietnamDayBounds,
  type ReportEventInput, type ReportPaymentInput,
} from './business-report-math.js';
import { normalizeReportScope, type ReportScope } from './report-scope.js';

type Scope = ReportScope;
type GroupBy = 'day' | 'product' | 'category' | 'sku';
type ChartGroupBy = 'day' | 'month' | 'year';
const chartGroupByValues = ['day', 'month', 'year'] as const;
const VIETNAM_OFFSET_MS = 7 * 3_600_000;
const kinds = ['SALE', 'COGS', 'COGS_REVERSAL', 'SALES_DEDUCTION', 'DEDUCTION_COMPENSATION',
  'DAMAGE_LOSS', 'DELIVERY_LOSS', 'LOSS_COMPENSATION'] as const;
const collectedKinds = ['VERIFIED_RECEIPT'] as const;
const refundedKinds = ['REFUND_TRANSFER_CONFIRMED', 'RETURN_REFUND_TRANSFER_CONFIRMED',
  'PROVIDER_REFUND_CONFIRMED'] as const;
/** Safety budget, not a performance acceptance target. Never return a partial report. */
export const MAX_REPORT_SOURCE_EVENTS = 50_000;

function requireCompleteReportSource(size: number): void {
  if (size > MAX_REPORT_SOURCE_EVENTS) {
    throw new InventoryError(422, 'REPORT_SOURCE_TOO_LARGE',
      'Kỳ báo cáo có quá nhiều sự kiện. Hãy chọn khoảng ngày ngắn hơn; hệ thống chưa trả báo cáo một phần.');
  }
}

/** Chart periods use Asia/Ho_Chi_Minh calendar buckets, never the raw UTC date. */
export function reportPeriodLabel(effectiveAt: Date, groupBy: ChartGroupBy): string {
  const local = new Date(effectiveAt.getTime() + VIETNAM_OFFSET_MS).toISOString();
  if (groupBy === 'year') return local.slice(0, 4);
  if (groupBy === 'month') return local.slice(0, 7);
  return local.slice(0, 10);
}

function parseQuery(query: Record<string, unknown>, missingCost = false) {
  if (!costStockTransitionStaged()) throw inventoryUnavailable('Báo cáo giá vốn chưa được mở.');
  const allowedKeys = missingCost ? ['from', 'to', 'scope', 'q', 'page', 'limit'] : [
    'from', 'to', 'groupBy', 'chartGroupBy', 'scope', 'categoryId', 'productId', 'skuId', 'q', 'page', 'limit',
  ];
  if (Object.keys(query).some((key) => !allowedKeys.includes(key))) {
    throw inventoryInvalid('Bộ lọc báo cáo không được hỗ trợ.');
  }
  const { from, to, groupBy = 'day', chartGroupBy = 'day', scope = 'REAL', categoryId, productId, skuId, q } = query;
  if (typeof from !== 'string' || typeof to !== 'string' ||
      !['day', 'product', 'category', 'sku'].includes(String(groupBy)) ||
      !chartGroupByValues.includes(chartGroupBy as ChartGroupBy) ||
      !['REAL', 'UNCLASSIFIED'].includes(String(scope)) ||
      (q !== undefined && (typeof q !== 'string' || q.length > 100)) ||
      (categoryId !== undefined && (typeof categoryId !== 'string' || !Types.ObjectId.isValid(categoryId))) ||
      (productId !== undefined && (typeof productId !== 'string' || !Types.ObjectId.isValid(productId))) ||
      (skuId !== undefined && (typeof skuId !== 'string' || !Types.ObjectId.isValid(skuId)))) {
    throw inventoryInvalid('Ngày hoặc bộ lọc báo cáo không hợp lệ.');
  }
  let bounds: ReturnType<typeof vietnamDayBounds>;
  try { bounds = vietnamDayBounds(from, to); } catch { throw inventoryInvalid('Khoảng ngày báo cáo không hợp lệ.'); }
  const pageValue = query.page ?? '1';
  const limitValue = query.limit ?? '10';
  if (typeof pageValue !== 'string' || !/^[1-9]\d{0,5}$/.test(pageValue) ||
      typeof limitValue !== 'string' || !['10', '20', '50'].includes(limitValue)) {
    throw inventoryInvalid('Trang hoặc số dòng không hợp lệ.');
  }
  const page = Number(pageValue);
  const pageSize = Number(limitValue);
  return { bounds, from, to, groupBy: groupBy as GroupBy, chartGroupBy: chartGroupBy as ChartGroupBy,
    scope: scope as Scope, categoryId, productId, skuId,
    q: foldVietnameseSearch(String(q ?? '').trim()), page, pageSize };
}

function effectiveScope(eventScope: Scope, orderId: string | null, classes: Map<string, Scope>): Scope {
  const source = normalizeReportScope(eventScope);
  if (source === 'REAL' || !orderId) return source;
  return normalizeReportScope(classes.get(orderId));
}

function paymentAmount(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  return null;
}

function paymentEventDate(kind: 'COLLECTED' | 'REFUNDED', event: {
  verifiedAt?: Date | null; receivedAt?: Date | null; processedAt?: Date | null; createdAt?: Date | null;
}): Date | null {
  const date = kind === 'COLLECTED'
    ? event.verifiedAt ?? event.receivedAt ?? event.createdAt
    : event.processedAt ?? event.verifiedAt ?? event.createdAt;
  return date instanceof Date ? date : null;
}

function paymentIdentity(kind: 'COLLECTED' | 'REFUNDED', event: {
  providerTransactionId?: string | null; providerEventId?: string | null; idempotencyKey?: string | null;
  bankReference?: string | null; cashVoucherCode?: string | null; refundCaseId?: Types.ObjectId | null;
  returnRefundObligationId?: Types.ObjectId | null;
}): string | null {
  if (kind === 'COLLECTED') {
    return event.providerTransactionId ?? event.providerEventId ?? event.idempotencyKey ?? null;
  }
  const obligation = event.returnRefundObligationId ?? event.refundCaseId;
  return event.bankReference ?? event.cashVoucherCode ??
    (obligation ? `${String(obligation)}:${event.idempotencyKey ?? ''}` : event.idempotencyKey ?? null);
}

/** Confirmed transfers only. Replays with one identity count once; conflicts make cash metrics unknown. */
async function readReportPayments(
  bounds: ReturnType<typeof vietnamDayBounds>, scope: Scope, classes: Map<string, Scope>, usedBudget = 0,
) {
  const rows = await PaymentEvent.find({
    eventKind: { $in: [...collectedKinds, ...refundedKinds] },
    processingStatus: 'PROCESSED', currency: 'VND',
    $or: [
      { verifiedAt: { $gte: bounds.from, $lt: bounds.toExclusive } },
      { receivedAt: { $gte: bounds.from, $lt: bounds.toExclusive } },
      { processedAt: { $gte: bounds.from, $lt: bounds.toExclusive } },
      { createdAt: { $gte: bounds.from, $lt: bounds.toExclusive } },
    ],
  }).sort({ createdAt: 1, _id: 1 }).limit(MAX_REPORT_SOURCE_EVENTS + 1).lean().exec();
  requireCompleteReportSource(usedBudget + rows.length);
  const orderIds = [...new Set(rows.map((row) => row.orderId && String(row.orderId)).filter((id): id is string => !!id))];
  if (orderIds.length > 0) {
    const extra = await ReportScopeClassification.find({ orderId: { $in: orderIds } }).lean().exec();
    for (const item of extra) {
      const key = String(item.orderId);
      if (!classes.has(key)) classes.set(key, normalizeReportScope(item.scope));
    }
  }
  const inputs: ReportPaymentInput[] = [];
  for (const row of rows) {
    const kind: 'COLLECTED' | 'REFUNDED' = row.eventKind === 'VERIFIED_RECEIPT' ? 'COLLECTED' : 'REFUNDED';
    const date = paymentEventDate(kind, row);
    if (!date || date < bounds.from || date >= bounds.toExclusive) continue;
    const orderId = row.orderId ? String(row.orderId) : null;
    const eventScope: Scope = effectiveScope('UNCLASSIFIED', orderId, classes);
    if (eventScope !== scope) continue;
    inputs.push({
      kind, eventId: String(row._id), identity: paymentIdentity(kind, row),
      amountVnd: paymentAmount(row.amountVnd),
    });
  }
  return summarizeReportPayments(inputs);
}

/** Read only immutable ledger events. Legacy orders without SALE events are not retroactively inferred. */
export async function readBusinessReport(query: Record<string, unknown>) {
  const filter = parseQuery(query);
  const events = await BusinessEvent.find({
    effectiveAt: { $gte: filter.bounds.from, $lt: filter.bounds.toExclusive },
    kind: { $in: kinds },
  }).sort({ effectiveAt: 1, _id: 1 }).limit(MAX_REPORT_SOURCE_EVENTS + 1).exec();
  requireCompleteReportSource(events.length);
  const orderIds = [...new Set(events.map((event) => event.orderId && String(event.orderId)).filter((id): id is string => !!id))];
  const classifications = await ReportScopeClassification.find({ orderId: { $in: orderIds } }).lean().exec();
  const classByOrder = new Map<string, Scope>(classifications.map((item) => [String(item.orderId), normalizeReportScope(item.scope)]));
  const cash = await readReportPayments(filter.bounds, filter.scope, classByOrder, events.length);
  const unclassifiedOrderCount = new Set(events.filter((event) => event.kind === 'SALE' &&
    effectiveScope(event.scope, event.orderId ? String(event.orderId) : null, classByOrder) === 'UNCLASSIFIED')
    .map((event) => String(event.orderId))).size;
  const scoped = events.filter((event) => effectiveScope(event.scope, event.orderId ? String(event.orderId) : null, classByOrder) === filter.scope);
  // Missing sale-time labels remain unknown; current catalog edits must not
  // rewrite a historical report or make an old event match a new name.
  const grouped = new Map<string, { key: string; label: string; events: ReportEventInput[] }>();
  const chartGrouped = new Map<string, ReportEventInput[]>();
  const selected: ReportEventInput[] = [];
  for (const event of scoped) {
    const category = event.categoryIdSnapshot ? String(event.categoryIdSnapshot) : null;
    const product = event.productIdSnapshot ? String(event.productIdSnapshot) : null;
    if (filter.categoryId && category !== filter.categoryId) continue;
    if (filter.productId && product !== filter.productId) continue;
    if (filter.skuId && (!event.variantId || String(event.variantId) !== filter.skuId)) continue;
    const label = filter.groupBy === 'day'
      ? new Date(event.effectiveAt.getTime() + 7 * 3_600_000).toISOString().slice(0, 10)
      : filter.groupBy === 'sku' ? event.skuSnapshot ?? 'Chưa xác định SKU'
        : filter.groupBy === 'product' ? event.productNameSnapshot ?? 'Chưa xác định sản phẩm'
          : event.categoryNameSnapshot ?? 'Chưa xác định danh mục';
    const key = filter.groupBy === 'day' ? label :
      filter.groupBy === 'sku' ? event.variantId ? String(event.variantId) : 'UNATTRIBUTED'
        : filter.groupBy === 'product' ? product ?? 'UNATTRIBUTED' : category ?? 'UNATTRIBUTED';
    if (filter.q && ![label, event.skuSnapshot, event.productNameSnapshot,
      event.productCodeSnapshot, event.categoryNameSnapshot]
      .some((value) => value && foldVietnameseSearch(value).includes(filter.q))) continue;
    const input: ReportEventInput = {
      kind: event.kind as ReportEventInput['kind'],
      orderId: event.orderId ? String(event.orderId) : null,
      orderItemId: event.orderItemId ? String(event.orderItemId) : null,
      amountVnd: event.amountVnd ?? null, costState: event.costState,
      costSource: (event.costSource as 'GROUNDED' | 'ESTIMATED' | undefined) ?? 'GROUNDED',
    };
    selected.push(input);
    const period = reportPeriodLabel(event.effectiveAt, filter.chartGroupBy);
    const chartEvents = chartGrouped.get(period) ?? [];
    chartEvents.push(input); chartGrouped.set(period, chartEvents);
    const group = grouped.get(key) ?? { key, label, events: [] };
    group.events.push(input); grouped.set(key, group);
  }
  const allGroups = [...grouped.values()].sort((a, b) =>
    a.key.localeCompare(b.key, 'vi') || a.label.localeCompare(b.label, 'vi'));
  const page = Math.max(1, Math.min(filter.page, Math.ceil(allGroups.length / filter.pageSize) || 1));
  const balances = await InventoryBalance.find({ openingStatus: 'OPENING_RECORDED', onHand: { $gt: 0n } })
    .select('variantId onHand').exec();
  const costs = await InventoryCostBalance.find({ variantId: { $in: balances.map((item) => item.variantId) } })
    .select('variantId onHandQuantitySnapshot costState onHandCostVnd costSource').exec();
  const costByVariant = new Map(costs.map((item) => [String(item.variantId), item]));
  let inventoryValue = 0n;
  let inventoryValueGrounded = 0n;
  let inventoryValueEstimated = 0n;
  let inventoryMissingCostSkuCount = 0;
  for (const balance of balances) {
    const cost = costByVariant.get(String(balance.variantId));
    if (cost && cost.onHandQuantitySnapshot !== balance.onHand) throw inventoryUnavailable('Giá trị tồn và số lượng kho không khớp.');
    if (!cost || cost.costState !== 'KNOWN' || cost.onHandCostVnd == null) inventoryMissingCostSkuCount++;
    else {
      inventoryValue += cost.onHandCostVnd;
      if (cost.costSource === 'ESTIMATED') inventoryValueEstimated += cost.onHandCostVnd;
      else inventoryValueGrounded += cost.onHandCostVnd;
    }
  }
  return {
    timezone: 'Asia/Ho_Chi_Minh', scope: filter.scope, groupBy: filter.groupBy,
    from: filter.from, to: filter.to, unclassifiedOrderCount,
    appliedFilters: {
      from: filter.from, to: filter.to, groupBy: filter.groupBy, chartGroupBy: filter.chartGroupBy,
      scope: filter.scope, categoryId: filter.categoryId ?? null, productId: filter.productId ?? null,
      skuId: filter.skuId ?? null, q: filter.q || null, page, limit: filter.pageSize,
    },
    cashBasis: 'Tiền thu/hoàn theo kỳ và nguồn đơn; không phân bổ theo danh mục, sản phẩm hoặc SKU.',
    summary: {
      ...summarizeBusinessEvents(selected),
      ...cash,
      inventoryValueNowVnd: inventoryMissingCostSkuCount ? null : inventoryValue.toString(),
      inventoryValueGroundedVnd: inventoryMissingCostSkuCount ? null : inventoryValueGrounded.toString(),
      inventoryValueEstimatedVnd: inventoryMissingCostSkuCount ? null : inventoryValueEstimated.toString(),
      inventoryValueAsOf: new Date().toISOString(), inventoryMissingCostSkuCount,
    },
    chart: {
      groupBy: filter.chartGroupBy,
      items: [...chartGrouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, events]) => ({
        key, label: key, ...summarizeBusinessEvents(events),
      })),
    },
    items: allGroups.slice((page - 1) * filter.pageSize, page * filter.pageSize)
      .map((group) => ({ key: group.key, label: group.label, ...summarizeBusinessEvents(group.events) })),
    page, pageSize: filter.pageSize, totalItems: allGroups.length,
    totalPages: Math.ceil(allGroups.length / filter.pageSize),
  };
}

export async function readMissingCostOrders(query: Record<string, unknown>) {
  const filter = parseQuery(query, true);
  const sales = await BusinessEvent.find({
    kind: 'SALE',
    effectiveAt: { $gte: filter.bounds.from, $lt: filter.bounds.toExclusive },
  }).sort({ effectiveAt: -1, _id: -1 }).limit(MAX_REPORT_SOURCE_EVENTS + 1).exec();
  requireCompleteReportSource(sales.length);
  const ids = [...new Set(sales.flatMap((event) => event.orderId ? [String(event.orderId)] : []))];
  const [classifications, orders, cogs] = await Promise.all([
    ReportScopeClassification.find({ orderId: { $in: ids } }).lean().exec(),
    Order.find({ _id: { $in: ids } }).select('_id orderCode').lean().exec(),
    BusinessEvent.find({
      kind: 'COGS', orderId: { $in: ids },
      effectiveAt: { $gte: filter.bounds.from, $lt: filter.bounds.toExclusive },
    }).select('orderId orderItemId costState amountVnd')
      .limit(MAX_REPORT_SOURCE_EVENTS - sales.length + 1).exec(),
  ]);
  // The budget covers the combined SALE + matching COGS source, not each kind
  // independently. Otherwise a "complete" response may read twice the limit.
  requireCompleteReportSource(sales.length + cogs.length);
  const classes = new Map<string, Scope>(classifications.map((item) => [String(item.orderId), normalizeReportScope(item.scope)]));
  const codes = new Map(orders.map((item) => [String(item._id), item.orderCode]));
  const knownCogs = new Set(cogs.filter((event) => event.costState === 'KNOWN' && event.amountVnd !== null)
    .map((event) => `${event.orderId}:${event.orderItemId}`));
  const filtered = sales.filter((event) => {
    const orderId = event.orderId ? String(event.orderId) : null;
    const missing = event.costState !== 'KNOWN' || !orderId || !event.orderItemId ||
      !knownCogs.has(`${orderId}:${event.orderItemId}`);
    return missing && effectiveScope(event.scope, orderId, classes) === filter.scope &&
      (!filter.q || (orderId && [orderId, codes.get(orderId)]
        .some((value) => value && foldVietnameseSearch(value).includes(filter.q))));
  });
  const page = Math.max(1, Math.min(filter.page, Math.ceil(filtered.length / filter.pageSize) || 1));
  return {
    scope: filter.scope, timezone: 'Asia/Ho_Chi_Minh',
    items: filtered.slice((page - 1) * filter.pageSize, page * filter.pageSize).map((event) => ({
      orderId: event.orderId ? String(event.orderId) : null,
      orderCode: event.orderId ? codes.get(String(event.orderId)) ?? null : null,
      orderItemId: event.orderItemId ? String(event.orderItemId) : null,
      variantId: event.variantId ? String(event.variantId) : null,
      effectiveAt: event.effectiveAt.toISOString(),
      reason: event.costState !== 'KNOWN'
        ? 'Thiếu snapshot giá vốn xuất của dòng bán'
        : 'Thiếu sự kiện giá vốn bán khớp dòng và kỳ báo cáo',
    })),
    page, pageSize: filter.pageSize, totalItems: filtered.length,
    totalPages: Math.ceil(filtered.length / filter.pageSize),
  };
}
