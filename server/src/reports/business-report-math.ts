import { MAX_INT64, type CostSource } from '../models/cost-model-validation.js';

type BusinessKind =
  | 'SALE'
  | 'COGS'
  | 'COGS_REVERSAL'
  | 'SALES_DEDUCTION'
  | 'DEDUCTION_COMPENSATION'
  | 'DAMAGE_LOSS'
  | 'DELIVERY_LOSS'
  | 'LOSS_COMPENSATION';
export interface ReportEventInput {
  kind: BusinessKind;
  orderId: string | null;
  orderItemId: string | null;
  amountVnd: bigint | null;
  costState: 'KNOWN' | 'INCOMPLETE' | 'NOT_APPLICABLE';
  costSource?: CostSource;
}

const str = (amount: bigint) => amount.toString();
function margin(gross: bigint, net: bigint): string | null {
  if (net <= 0n) return null;
  const scaled = (gross * 10_000n) / net;
  const absolute = scaled < 0n ? -scaled : scaled;
  return `${scaled < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}

/** Pure ledger arithmetic: never use a refund transfer or sales price to infer COGS. */
export function summarizeBusinessEvents(events: ReadonlyArray<ReportEventInput>) {
  let allGoods = 0n;
  let knownGoods = 0n;
  let missingGoods = 0n;
  let allDeductions = 0n;
  let knownDeductions = 0n;
  let unattributed = 0n;
  let knownCogs = 0n;
  let missingCogs = false;
  let missingSale = false;
  let missingDeductionAttribution = false;
  let loss = 0n;
  let missingLoss = false;
  const costSourceLineCounts: Record<CostSource, number> = { GROUNDED: 0, ESTIMATED: 0 };
  const missingOrders = new Set<string>();
  const knownCogsLines = new Set(
    events
      .filter(
        (event) =>
          event.kind === 'COGS' &&
          event.costState === 'KNOWN' &&
          event.amountVnd !== null &&
          event.orderId &&
          event.orderItemId,
      )
      .map((event) => `${event.orderId}:${event.orderItemId}`),
  );
  const missingPairLines = new Set(
    events
      .filter(
        (event) =>
          event.kind === 'SALE' &&
          event.costState === 'KNOWN' &&
          (!event.orderId ||
            !event.orderItemId ||
            !knownCogsLines.has(`${event.orderId}:${event.orderItemId}`)),
      )
      .map((event) => `${event.orderId ?? ''}:${event.orderItemId ?? ''}`),
  );
  for (const event of events) {
    const amount = event.amountVnd;
    if (amount !== null && (amount > MAX_INT64 || amount < -MAX_INT64))
      throw new RangeError('Report source amount exceeds int64.');
    if (event.kind === 'SALE') {
      if (amount === null || amount < 0n)
        throw new RangeError('SALE must have known nonnegative goods revenue.');
      allGoods += amount;
      if (
        event.costState === 'KNOWN' &&
        !missingPairLines.has(`${event.orderId ?? ''}:${event.orderItemId ?? ''}`)
      ) {
        knownGoods += amount;
      } else {
        missingGoods += amount;
        missingSale = true;
        if (event.orderId) missingOrders.add(event.orderId);
      }
    } else if (event.kind === 'SALES_DEDUCTION' || event.kind === 'DEDUCTION_COMPENSATION') {
      if (amount === null) throw new RangeError('Decision deduction requires an exact amount.');
      allDeductions += amount;
      if (event.orderItemId === null) {
        unattributed += amount;
        missingDeductionAttribution = true;
      } else if (
        event.costState === 'KNOWN' &&
        !missingPairLines.has(`${event.orderId ?? ''}:${event.orderItemId}`)
      )
        knownDeductions += amount;
      else missingDeductionAttribution = true;
    } else if (event.kind === 'COGS' || event.kind === 'COGS_REVERSAL') {
      if (amount === null || event.costState !== 'KNOWN') missingCogs = true;
      else {
        knownCogs += event.kind === 'COGS' ? amount : -amount;
        if (event.kind === 'COGS') costSourceLineCounts[event.costSource ?? 'GROUNDED'] += 1;
      }
    } else if (
      event.kind === 'DAMAGE_LOSS' ||
      event.kind === 'DELIVERY_LOSS' ||
      event.kind === 'LOSS_COMPENSATION'
    ) {
      if (amount === null || event.costState !== 'KNOWN') missingLoss = true;
      else loss += amount;
    }
  }
  const knownNet = knownGoods - knownDeductions;
  const allNet = allGoods - allDeductions;
  const knownGross = knownNet - knownCogs;
  const allComplete = !missingCogs && !missingSale && !missingDeductionAttribution;
  const allGross = allComplete ? allNet - knownCogs : null;
  return {
    allGoodsRevenueVnd: str(allGoods),
    allDeductionsVnd: str(allDeductions),
    allNetRevenueVnd: str(allNet),
    knownCostGoodsRevenueVnd: str(knownGoods),
    knownCostDeductionsVnd: str(knownDeductions),
    knownCostNetRevenueVnd: str(knownNet),
    knownCostCogsVnd: str(knownCogs),
    knownCostGrossProfitVnd: str(knownGross),
    knownCostGrossMarginPercent: margin(knownGross, knownNet),
    missingCostGoodsRevenueVnd: str(missingGoods),
    missingCostOrderCount: missingOrders.size,
    unattributedDeductionVnd: str(unattributed),
    allCogsVnd: allComplete ? str(knownCogs) : null,
    allGrossProfitVnd: allGross === null ? null : str(allGross),
    allGrossMarginPercent: allGross === null ? null : margin(allGross, allNet),
    lossVnd: missingLoss ? null : str(loss),
    costSourceLineCounts,
    costProvenanceNote: costSourceLineCounts.ESTIMATED
      ? 'Bao gồm giá vốn ƯỚC TÍNH; lãi gộp không phải lợi nhuận đã xác minh.'
      : 'Giá vốn từ nguồn đã ghi nhận.',
  };
}

export interface ReportPaymentInput {
  kind: 'COLLECTED' | 'REFUNDED';
  eventId: string;
  /** Stable transfer identity (provider transaction, bank reference, cash voucher…). */
  identity: string | null;
  amountVnd: bigint | null;
}

/**
 * Money actually received/paid out is a separate ledger from sales revenue.
 * Replays sharing one transfer identity count once; conflicting evidence makes
 * the metric unknown rather than silently picking a value.
 */
export function summarizeReportPayments(events: ReadonlyArray<ReportPaymentInput>) {
  let collected = 0n;
  let refunded = 0n;
  let complete = true;
  const seen = new Map<string, bigint>();
  for (const event of events) {
    const amount = event.amountVnd;
    if (amount === null || amount < 0n || amount > MAX_INT64) {
      complete = false;
      continue;
    }
    const key = `${event.kind}:${event.identity ?? `event:${event.eventId}`}`;
    const previous = seen.get(key);
    if (previous !== undefined) {
      if (previous !== amount) complete = false;
      continue;
    }
    seen.set(key, amount);
    if (event.kind === 'COLLECTED') collected += amount;
    else refunded += amount;
  }
  return {
    collectedVnd: complete ? str(collected) : null,
    refundedVnd: complete ? str(refunded) : null,
    cashDataState: complete ? ('COMPLETE' as const) : ('INCOMPLETE' as const),
    cashEventCount: events.length,
  };
}

/** Asia/Ho_Chi_Minh has UTC+07 with no DST: inclusive local dates → UTC half-open interval. */
export function vietnamDayBounds(from: string, to: string): { from: Date; toExclusive: Date } {
  function day(value: string): number {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError('Ngày phải có dạng YYYY-MM-DD.');
    const [year, month, date] = value.split('-').map(Number);
    const epoch = Date.UTC(year!, month! - 1, date!);
    if (!Number.isFinite(epoch) || new Date(epoch).toISOString().slice(0, 10) !== value) {
      throw new RangeError('Ngày không tồn tại.');
    }
    return epoch - 7 * 60 * 60 * 1000;
  }
  const start = day(from);
  const end = day(to);
  if (end < start) throw new RangeError('Ngày kết thúc phải không trước ngày bắt đầu.');
  return { from: new Date(start), toExclusive: new Date(end + 24 * 60 * 60 * 1000) };
}
