export type RefundSourceKind = 'CASE' | 'RETURN';
export type RefundDataState = 'NONE' | 'AVAILABLE' | 'INCOMPLETE';

type AmountInput = bigint | string | number | { toString(): string } | null | undefined;

export interface RefundCaseReadSource {
  id: string;
  orderId: string;
  paymentId: string | null;
  status: string | null;
  targetAmountVnd: AmountInput;
  amountRefundedVnd: AmountInput;
  eventIds: string[];
  demoOnly?: boolean;
}

export interface ReturnRefundReadSource {
  id: string;
  requestId: string | null;
  orderId: string;
  paymentId: string | null;
  status: string | null;
  targetAmountVnd: AmountInput;
  amountRefundedVnd: AmountInput;
  refundEventIds: string[];
  demoOnly?: boolean;
}

export interface RefundTransferReadEvent {
  id: string;
  orderId: string | null;
  paymentId: string | null;
  eventKind: string;
  processingStatus: string;
  currency: string;
  amountVnd: AmountInput;
  verifiedAt?: Date | string | null;
  refundCaseId?: string | null;
  returnRefundObligationId?: string | null;
  provider?: string | null;
  providerAccountScope?: string | null;
  providerTransactionId?: string | null;
  bankReference?: string | null;
  demoOnly?: boolean;
}

export interface RefundSummaryRecord {
  kind: RefundSourceKind;
  id: string;
  requestId: string | null;
  paymentId: string | null;
  status: string | null;
  targetAmountVnd: string | null;
  refundedAmountVnd: string | null;
  remainingAmountVnd: string | null;
  demoOnly: boolean;
}

export interface RefundSummary {
  dataState: RefundDataState;
  targetAmountVnd: string | null;
  refundedAmountVnd: string | null;
  remainingAmountVnd: string | null;
  records: RefundSummaryRecord[];
}

export interface AdminOrderFinancialSummaryInput {
  orderId: string;
  order: {
    subtotalVnd: AmountInput;
    shippingFeeVnd: AmountInput;
    totalVnd: AmountInput;
    demoOnly?: boolean;
    simulationProviderId?: string | null;
  };
  payment: {
    id: string;
    method: string;
    status: string;
    verifiedReceivedAmountVnd: AmountInput;
    providerId?: string | null;
    demoOnly?: boolean;
  } | null;
  receipts: Array<{
    id: string;
    eventKind: string;
    amountVnd: AmountInput;
    currency: string;
    processingStatus: string;
    demoOnly?: boolean;
  }>;
  refundCases: RefundCaseReadSource[];
  returnRefundObligations: ReturnRefundReadSource[];
  noReturnRefundObligations?: ReturnRefundReadSource[];
  transferEvents: RefundTransferReadEvent[];
}

export interface AdminOrderFinancialSummary {
  receivable: { subtotalVnd: string | null; shippingFeeVnd: string | null; totalVnd: string | null };
  collection: {
    paymentId: string | null;
    method: string | null;
    status: string | null;
    receivedAmountVnd: string | null;
    allocatedAmountVnd: string | null;
    providerId: string | null;
    demoOnly: boolean;
    dataState: 'AVAILABLE' | 'INCOMPLETE';
  };
  refund: RefundSummary;
}

interface SourceRecord {
  kind: RefundSourceKind;
  id: string;
  requestId: string | null;
  paymentId: string | null;
  status: string | null;
  target: bigint | null;
  refunded: bigint | null;
  eventIds: string[];
  demoOnly: boolean;
}

interface CanonicalTransfer {
  canonicalKey: string;
  id: string;
  identityKeys: Set<string>;
  orderId: string | null;
  paymentId: string | null;
  amount: bigint | null;
  valid: boolean;
  demoOnly: boolean;
  linkedRecordKeys: Set<string>;
}

function parseAmount(value: AmountInput): bigint | null {
  if (typeof value === 'bigint') return value >= 0n ? value : null;
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
  if (
    typeof value !== 'string' &&
    (typeof value !== 'object' || value === null || typeof value.toString !== 'function')
  )
    return null;
  const decimal = typeof value === 'string' ? value : value.toString();
  if (!/^(0|[1-9]\d*)$/u.test(decimal)) return null;
  try {
    return BigInt(decimal);
  } catch {
    return null;
  }
}

function amountString(value: AmountInput): string | null {
  return parseAmount(value)?.toString() ?? null;
}

function recordKey(kind: RefundSourceKind, id: string): string {
  return `${kind}:${id}`;
}

function canonicalIdentityKeys(event: RefundTransferReadEvent): Set<string> {
  const keys = new Set<string>([`EVENT:${event.id}`]);
  const reference = event.bankReference?.trim();
  if (reference) keys.add(`MANUAL:${reference}`);
  const providerTransactionId = event.providerTransactionId?.trim();
  if (providerTransactionId) {
    keys.add(`PROVIDER:${event.provider ?? ''}:${event.providerAccountScope ?? ''}:${providerTransactionId}`);
  }
  return keys;
}

function eventAmountAndStatusAreValid(event: RefundTransferReadEvent): boolean {
  return (
    ['REFUND_TRANSFER_CONFIRMED', 'RETURN_REFUND_TRANSFER_CONFIRMED', 'PROVIDER_REFUND_CONFIRMED'].includes(
      event.eventKind,
    ) &&
    event.processingStatus === 'PROCESSED' &&
    event.currency === 'VND' &&
    parseAmount(event.amountVnd) !== null &&
    (event.verifiedAt instanceof Date ||
      (typeof event.verifiedAt === 'string' && Number.isFinite(Date.parse(event.verifiedAt))) ||
      event.demoOnly === true)
  );
}

function unionFind(size: number): { find(index: number): number; join(left: number, right: number): void } {
  const parent = Array.from({ length: size }, (_, index) => index);
  const find = (index: number): number => {
    if (parent[index] !== index) parent[index] = find(parent[index]!);
    return parent[index]!;
  };
  return {
    find,
    join(left, right) {
      const leftRoot = find(left);
      const rightRoot = find(right);
      if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
    },
  };
}

export function summarizeRefundRecords(input: {
  orderId: string;
  paymentId?: string | null;
  refundCases: RefundCaseReadSource[];
  returnRefundObligations: ReturnRefundReadSource[];
  noReturnRefundObligations?: ReturnRefundReadSource[];
  transferEvents: RefundTransferReadEvent[];
}): RefundSummary {
  const sources: SourceRecord[] = [
    ...input.refundCases
      .filter((item) => item.orderId === input.orderId)
      .map((item) => ({
        kind: 'CASE' as const,
        id: item.id,
        requestId: null,
        paymentId: item.paymentId,
        status: item.status,
        target: parseAmount(item.targetAmountVnd),
        refunded: parseAmount(item.amountRefundedVnd),
        eventIds: item.eventIds,
        demoOnly: item.demoOnly === true,
      })),
    ...input.returnRefundObligations
      .filter((item) => item.orderId === input.orderId)
      .map((item) => ({
        kind: 'RETURN' as const,
        id: item.id,
        requestId: item.requestId,
        paymentId: item.paymentId,
        status: item.status,
        target: parseAmount(item.targetAmountVnd),
        refunded: parseAmount(item.amountRefundedVnd),
        eventIds: item.refundEventIds,
        demoOnly: item.demoOnly === true,
      })),
  ];

  if (sources.length === 0 && input.transferEvents.length === 0) {
    return {
      dataState: 'NONE',
      targetAmountVnd: '0',
      refundedAmountVnd: '0',
      remainingAmountVnd: '0',
      records: [],
    };
  }

  const sourceIndexesByKey = new Map(
    sources.map((source, index) => [recordKey(source.kind, source.id), index]),
  );
  const recordEvents = sources.map(() => new Set<string>());
  const knownPaymentIds = new Set([
    ...(input.paymentId ? [input.paymentId] : []),
    ...sources.map((source) => source.paymentId).filter((id): id is string => id !== null),
  ]);
  const sourceRecordIds = new Set(sources.map((source) => recordKey(source.kind, source.id)));
  const rawEvents = input.transferEvents.filter(
    (event) =>
      event.orderId === null ||
      event.orderId === input.orderId ||
      (event.paymentId !== null && event.paymentId !== undefined && knownPaymentIds.has(event.paymentId)) ||
      (event.refundCaseId !== null &&
        event.refundCaseId !== undefined &&
        sourceRecordIds.has(recordKey('CASE', event.refundCaseId))) ||
      (event.returnRefundObligationId !== null &&
        event.returnRefundObligationId !== undefined &&
        sourceRecordIds.has(recordKey('RETURN', event.returnRefundObligationId))) ||
      (event.returnRefundObligationId !== null &&
        event.returnRefundObligationId !== undefined &&
        sourceRecordIds.has(recordKey('RETURN', event.returnRefundObligationId))),
  );
  const canonicalTransfers = new Map<string, CanonicalTransfer>();
  const eventIdToCanonical = new Map<string, string>();
  const conflictingIdentityKeys = new Set<string>();

  for (const event of rawEvents) {
    const keys = canonicalIdentityKeys(event);
    const existingKey = [...keys].find((key) => canonicalTransfers.has(key));
    const eventKey = existingKey ? canonicalTransfers.get(existingKey)!.canonicalKey : `EVENT:${event.id}`;
    const amount = parseAmount(event.amountVnd);
    const valid = eventAmountAndStatusAreValid(event);
    let canonical = canonicalTransfers.get(eventKey);
    if (!canonical) {
      canonical = {
        canonicalKey: eventKey,
        id: event.id,
        identityKeys: new Set(),
        orderId: event.orderId,
        paymentId: event.paymentId,
        amount,
        valid,
        demoOnly: event.demoOnly === true,
        linkedRecordKeys: new Set(),
      };
      canonicalTransfers.set(eventKey, canonical);
    } else if (
      canonical.amount !== amount ||
      canonical.orderId !== event.orderId ||
      canonical.paymentId !== event.paymentId ||
      canonical.valid !== valid
    ) {
      for (const key of keys) conflictingIdentityKeys.add(key);
      for (const key of canonical.identityKeys) conflictingIdentityKeys.add(key);
      canonical.valid = false;
    }
    for (const key of keys) {
      canonical.identityKeys.add(key);
      canonicalTransfers.set(key, canonical);
    }
    eventIdToCanonical.set(event.id, eventKey);

    const linkedKeys = [
      event.refundCaseId ? recordKey('CASE', event.refundCaseId) : null,
      event.returnRefundObligationId ? recordKey('RETURN', event.returnRefundObligationId) : null,
    ].filter((value): value is string => value !== null);
    for (const linkedKey of linkedKeys) {
      const sourceIndex = sourceIndexesByKey.get(linkedKey);
      if (sourceIndex !== undefined) {
        canonical.linkedRecordKeys.add(linkedKey);
        recordEvents[sourceIndex]!.add(eventKey);
      }
    }
  }

  for (const [index, source] of sources.entries()) {
    for (const eventId of source.eventIds) {
      const eventKey = eventIdToCanonical.get(eventId);
      if (eventKey) {
        recordEvents[index]!.add(eventKey);
        canonicalTransfers.get(eventKey)?.linkedRecordKeys.add(recordKey(source.kind, source.id));
      }
    }
  }

  const refundEventsWithNoRecord = [...new Set(canonicalTransfers.values())].some(
    (event) =>
      (event.orderId === input.orderId ||
        (event.paymentId !== null && knownPaymentIds.has(event.paymentId))) &&
      event.valid &&
      event.amount !== null &&
      event.amount > 0n &&
      event.linkedRecordKeys.size === 0,
  );
  const recordRefundTotals = sources.map((source, index) => {
    const uniqueKeys = recordEvents[index]!;
    if (source.demoOnly) {
      return {
        source,
        eventKeys: uniqueKeys,
        eventTotal: source.refunded ?? 0n,
        complete: source.refunded !== null,
      };
    }
    let eventTotal = 0n;
    let complete = true;
    for (const key of uniqueKeys) {
      const event = canonicalTransfers.get(key);
      if (
        !event?.valid ||
        event.amount === null ||
        [...event.identityKeys].some((identity) => conflictingIdentityKeys.has(identity))
      ) {
        complete = false;
        continue;
      }
      eventTotal += event.amount;
    }
    if (
      source.refunded === null ||
      (source.refunded > 0n && uniqueKeys.size === 0) ||
      source.refunded !== eventTotal
    )
      complete = false;
    return { source, eventKeys: uniqueKeys, eventTotal, complete };
  });

  const union = unionFind(sources.length);
  const eventOwners = new Map<string, number>();
  for (const [index, events] of recordEvents.entries()) {
    for (const eventKey of events) {
      const owner = eventOwners.get(eventKey);
      if (owner === undefined) eventOwners.set(eventKey, index);
      else union.join(owner, index);
    }
  }

  let overlappingCrossKindWithoutIdentity = false;
  for (let left = 0; left < sources.length; left += 1) {
    for (let right = left + 1; right < sources.length; right += 1) {
      const a = sources[left]!;
      const b = sources[right]!;
      if (a.paymentId && a.paymentId === b.paymentId && a.kind !== b.kind) {
        const sharedIdentity = [...recordEvents[left]!].some((eventKey) =>
          recordEvents[right]!.has(eventKey),
        );
        if (!sharedIdentity) overlappingCrossKindWithoutIdentity = true;
      }
    }
  }

  const groups = new Map<number, number[]>();
  for (let index = 0; index < sources.length; index += 1) {
    const root = union.find(index);
    groups.set(root, [...(groups.get(root) ?? []), index]);
  }

  let targetTotal = 0n;
  let targetComplete = !overlappingCrossKindWithoutIdentity;
  let refundedTotal = 0n;
  let refundedComplete = !refundEventsWithNoRecord;
  for (const groupIndexes of groups.values()) {
    const groupSources = groupIndexes.map((index) => sources[index]!);
    const groupTargets = groupSources.map((source) => source.target);
    if (
      groupTargets.some((value) => value === null) ||
      groupTargets.some((value) => value !== groupTargets[0])
    )
      targetComplete = false;
    else targetTotal += groupTargets[0]!;

    const groupEvents = new Set(groupIndexes.flatMap((index) => [...recordEvents[index]!]));
    let groupEventTotal = 0n;
    const groupDemoOnly = groupSources.every((source) => source.demoOnly);
    const groupMixesDemoAndReal = groupSources.some((source) => source.demoOnly) && !groupDemoOnly;
    if (groupMixesDemoAndReal) {
      refundedComplete = false;
    } else if (groupDemoOnly) {
      const demoRefundValues = groupSources.map((source) => source.refunded);
      if (
        demoRefundValues.some((value) => value === null) ||
        demoRefundValues.some((value) => value !== demoRefundValues[0])
      ) {
        refundedComplete = false;
      } else {
        groupEventTotal = demoRefundValues[0]!;
      }
    } else {
      for (const eventKey of groupEvents) {
        const event = canonicalTransfers.get(eventKey);
        if (
          !event?.valid ||
          event.amount === null ||
          [...event.identityKeys].some((identity) => conflictingIdentityKeys.has(identity))
        ) {
          refundedComplete = false;
          continue;
        }
        groupEventTotal += event.amount;
      }
      if (groupIndexes.some((index) => !recordRefundTotals[index]!.complete)) refundedComplete = false;
    }
    refundedTotal += groupEventTotal;
  }

  const remaining =
    targetComplete && refundedComplete && targetTotal >= refundedTotal ? targetTotal - refundedTotal : null;
  if (targetComplete && refundedComplete && targetTotal < refundedTotal) {
    targetComplete = false;
    refundedComplete = false;
  }

  const records: RefundSummaryRecord[] = recordRefundTotals.map(({ source, eventTotal, complete }) => ({
    kind: source.kind,
    id: source.id,
    requestId: source.requestId,
    paymentId: source.paymentId,
    status: source.status,
    targetAmountVnd: source.target?.toString() ?? null,
    refundedAmountVnd: complete ? eventTotal.toString() : null,
    remainingAmountVnd:
      complete && source.target !== null && source.target >= eventTotal
        ? (source.target - eventTotal).toString()
        : null,
    demoOnly: source.demoOnly,
  }));

  const dataState: RefundDataState =
    targetComplete && refundedComplete && remaining !== null ? 'AVAILABLE' : 'INCOMPLETE';
  return {
    dataState,
    targetAmountVnd: targetComplete ? targetTotal.toString() : null,
    refundedAmountVnd: refundedComplete ? refundedTotal.toString() : null,
    remainingAmountVnd: remaining?.toString() ?? null,
    records,
  };
}

function summarizeReceived(input: AdminOrderFinancialSummaryInput): string | null {
  const payment = input.payment;
  const unique = new Map<string, bigint>();
  for (const receipt of input.receipts) {
    if (receipt.eventKind !== 'VERIFIED_RECEIPT') continue;
    const amount = parseAmount(receipt.amountVnd);
    if (receipt.currency !== 'VND' || receipt.processingStatus !== 'PROCESSED' || amount === null)
      return null;
    const existing = unique.get(receipt.id);
    if (existing !== undefined && existing !== amount) return null;
    unique.set(receipt.id, amount);
  }
  if (unique.size > 0) return [...unique.values()].reduce((sum, amount) => sum + amount, 0n).toString();
  if (!payment) return null;
  if (payment.method === 'COD' && payment.status === 'UNPAID') {
    const allocated = parseAmount(payment.verifiedReceivedAmountVnd);
    return allocated === null || allocated === 0n ? '0' : null;
  }
  return amountString(payment.verifiedReceivedAmountVnd);
}

export function buildAdminOrderFinancialSummary(
  input: AdminOrderFinancialSummaryInput,
): AdminOrderFinancialSummary {
  const payment = input.payment;
  const receivedAmountVnd = summarizeReceived(input);
  const allocatedAmountVnd = payment ? amountString(payment.verifiedReceivedAmountVnd) : null;
  const demoOnly =
    input.order.demoOnly === true ||
    input.order.simulationProviderId === 'LOCAL_SIMULATOR' ||
    payment?.demoOnly === true ||
    payment?.method === 'ADMIN_DEMO_FIXTURE' ||
    payment?.method === 'LOCAL_SIMULATOR' ||
    payment?.providerId === 'ADMIN_DEMO_FIXTURE' ||
    payment?.providerId === 'LOCAL_SIMULATOR';
  const refund = summarizeRefundRecords({
    orderId: input.orderId,
    paymentId: payment?.id ?? null,
    refundCases: input.refundCases,
    returnRefundObligations: input.returnRefundObligations,
    noReturnRefundObligations: input.noReturnRefundObligations,
    transferEvents: input.transferEvents,
  });
  return {
    receivable: {
      subtotalVnd: amountString(input.order.subtotalVnd),
      shippingFeeVnd: amountString(input.order.shippingFeeVnd),
      totalVnd: amountString(input.order.totalVnd),
    },
    collection: {
      paymentId: payment?.id ?? null,
      method: payment?.method ?? null,
      status: payment?.status ?? null,
      receivedAmountVnd,
      allocatedAmountVnd,
      providerId: payment?.providerId ?? null,
      demoOnly,
      dataState:
        payment && receivedAmountVnd !== null && allocatedAmountVnd !== null ? 'AVAILABLE' : 'INCOMPLETE',
    },
    refund,
  };
}
