import PaymentEvent from '../models/PaymentEvent.js';
import Order from '../models/Order.js';
import { Types } from 'mongoose';
import { orderConflict, orderInvalid, orderNotFound } from '../orders/order-errors.js';
import { settleVerifiedReceipt } from './payment-settlement-service.js';

export interface PaymentEventProcessInput {
  eventId: string;
}

export interface IngestVerifiedPaymentEventInput {
  provider: string;
  providerAccountScope: string;
  providerEventId?: string | null;
  providerTransactionId?: string | null;
  eventKind: string;
  paymentId?: string | null;
  orderId?: string | null;
  paymentAttemptId?: string | null;
  source: string;
  receivingAccountScope?: string | null;
  orderMemo?: string | null;
  bankReference?: string | null;
  amountVnd?: bigint | null;
  currency?: string;
  receivedAt?: Date | null;
  notificationReceivedAt: Date;
  verifiedAt?: Date | null;
  authenticated: boolean;
  payloadFingerprint?: string | null;
}

export type IngestVerifiedPaymentEventResult = { status: 'CAPTURED'; eventId: string; duplicate: boolean };

export type PaymentEventProcessResult =
  { status: 'PROCESSED' } | { status: 'RETRY'; retryAt: Date } | { status: 'REJECTED' };
export type PaymentEventProcessor = (
  event: InstanceType<typeof PaymentEvent>,
) => Promise<PaymentEventProcessResult>;

export function createReceiptSettlementProcessor(input: {
  configuredAccountScope: string | null;
  clock?: () => Date;
}): PaymentEventProcessor {
  return async (event) => {
    const now = input.clock?.() ?? new Date();
    if (event.demoOnly) return { status: 'PROCESSED' };
    if (event.eventKind !== 'VERIFIED_RECEIPT') {
      return { status: 'RETRY', retryAt: new Date(now.getTime() + 60_000) };
    }
    if (event.provider === 'LOCAL_SIMULATOR') {
      if (
        event.providerAccountScope !== 'LOCAL_SIMULATOR' ||
        event.source !== 'LOCAL_SIMULATOR' ||
        !event.orderId ||
        !event.paymentId ||
        !event.paymentAttemptId
      ) {
        await PaymentEvent.updateOne(
          { _id: event._id, claimState: 'UNCLAIMED' },
          {
            $set: { claimState: 'RECONCILIATION', reasonCode: 'SIMULATOR_EVENT_IDENTITY_MISMATCH' },
          },
        ).exec();
        return { status: 'PROCESSED' };
      }
      await settleVerifiedReceipt({
        orderId: String(event.orderId),
        eventId: String(event._id),
        configuredAccountScope: 'LOCAL_SIMULATOR',
        now,
      });
      return { status: 'PROCESSED' };
    }
    if (!input.configuredAccountScope?.trim()) {
      return { status: 'RETRY', retryAt: new Date(now.getTime() + 60_000) };
    }
    if (!event.orderMemo) {
      await PaymentEvent.updateOne(
        { _id: event._id, claimState: 'UNCLAIMED' },
        {
          $set: { claimState: 'RECONCILIATION', reasonCode: 'ORDER_MEMO_MISSING' },
        },
      ).exec();
      return { status: 'PROCESSED' };
    }
    const order = await Order.findOne({ orderCode: event.orderMemo }).select('_id').lean().exec();
    if (!order) {
      await PaymentEvent.updateOne(
        { _id: event._id, claimState: 'UNCLAIMED' },
        {
          $set: { claimState: 'RECONCILIATION', reasonCode: 'ORDER_REFERENCE_UNMATCHED' },
        },
      ).exec();
      return { status: 'PROCESSED' };
    }
    await settleVerifiedReceipt({
      orderId: String(order._id),
      eventId: String(event._id),
      configuredAccountScope: input.configuredAccountScope,
      now,
    });
    // Settlement is a separate idempotent transaction; worker finalization may safely be retried.
    return { status: 'PROCESSED' };
  };
}

export interface ClaimPaymentEventInput {
  eventId: string;
  workerId: string;
  now: Date;
  leaseUntil: Date;
}

export type ClaimPaymentEventResult = { status: 'CLAIMED'; workerId: string } | { status: 'UNAVAILABLE' };

export interface FinalizePaymentEventInput {
  eventId: string;
  workerId: string;
  now: Date;
  outcome?: 'PROCESSED' | 'RETRY' | 'REJECTED';
  retryAt?: Date;
  lastErrorCode?: string | null;
}

export type FinalizePaymentEventResult = { status: 'FINALIZED' } | { status: 'STALE_LEASE' };

export async function processPaymentEvent(
  input: PaymentEventProcessInput,
  processor?: PaymentEventProcessor,
): Promise<PaymentEventProcessResult | { status: 'PENDING' }> {
  if (!input.eventId) throw orderInvalid('Thiếu mã sự kiện thanh toán.');
  const event = await PaymentEvent.findById(input.eventId).exec();
  if (!event) throw orderNotFound();
  // Until settlement/reconciliation handlers are connected, leave receipts durable and queued.
  if (!processor) return { status: 'PENDING' };
  return processor(event);
}

export async function ingestVerifiedPaymentEvent(
  input: IngestVerifiedPaymentEventInput,
): Promise<IngestVerifiedPaymentEventResult> {
  if (!input.authenticated) throw orderInvalid('Sự kiện thanh toán chưa vượt qua xác thực nguồn.');
  const provider = input.provider.trim();
  const providerAccountScope = input.providerAccountScope.trim();
  const source = input.source.trim();
  if (!provider || !providerAccountScope || !source || !input.eventKind.trim()) {
    throw orderInvalid('Thiếu định danh nguồn hoặc loại sự kiện thanh toán.');
  }
  if (!Number.isFinite(input.notificationReceivedAt.getTime())) {
    throw orderInvalid('Thời điểm tiếp nhận thông báo không hợp lệ.');
  }
  const providerEventId = input.providerEventId?.trim() || null;
  const providerTransactionId = input.providerTransactionId?.trim() || null;
  if (!providerEventId && !providerTransactionId) {
    throw orderConflict(
      'PAYMENT_EVENT_IDENTITY_UNAVAILABLE',
      'Không thể lưu sự kiện tự động khi nguồn không cung cấp định danh ổn định.',
    );
  }
  for (const id of [input.paymentId, input.orderId, input.paymentAttemptId]) {
    if (id && !Types.ObjectId.isValid(id)) throw orderInvalid('Liên kết sự kiện thanh toán không hợp lệ.');
  }

  const identityFilters: Record<string, unknown>[] = [];
  if (providerEventId) identityFilters.push({ provider, providerAccountScope, providerEventId });
  if (input.eventKind === 'VERIFIED_RECEIPT' && providerTransactionId) {
    identityFilters.push({
      provider,
      providerAccountScope,
      providerTransactionId,
      eventKind: input.eventKind,
    });
  }
  if (identityFilters.length === 0 && providerTransactionId) {
    identityFilters.push({
      provider,
      providerAccountScope,
      providerTransactionId,
      eventKind: input.eventKind,
    });
  }
  const duplicate = await findExistingIdentity(identityFilters);
  if (duplicate) return duplicateResult(duplicate, input);

  try {
    const event = new PaymentEvent({
      provider,
      providerAccountScope,
      providerEventId,
      providerTransactionId,
      eventKind: input.eventKind,
      paymentId: input.paymentId ? new Types.ObjectId(input.paymentId) : null,
      orderId: input.orderId ? new Types.ObjectId(input.orderId) : null,
      paymentAttemptId: input.paymentAttemptId ? new Types.ObjectId(input.paymentAttemptId) : null,
      source,
      receivingAccountScope: input.receivingAccountScope?.trim() || null,
      orderMemo: input.orderMemo ?? null,
      bankReference: input.bankReference?.trim() || null,
      payloadFingerprint: input.payloadFingerprint ?? null,
      amountVnd: input.amountVnd ?? null,
      currency: input.currency ?? 'VND',
      receivedAt: input.receivedAt ?? null,
      notificationReceivedAt: input.notificationReceivedAt,
      verifiedAt: input.verifiedAt ?? null,
      processingStatus: 'PENDING',
      claimState: 'UNCLAIMED',
    });
    await event.save();
    return { status: 'CAPTURED', eventId: String(event._id), duplicate: false };
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const raced = await findExistingIdentity(identityFilters);
    if (!raced) throw error;
    return duplicateResult(raced, input);
  }
}

export async function claimPaymentEvent(input: ClaimPaymentEventInput): Promise<ClaimPaymentEventResult> {
  if (
    !input.eventId ||
    !input.workerId.trim() ||
    !Number.isFinite(input.now.getTime()) ||
    !Number.isFinite(input.leaseUntil.getTime()) ||
    input.leaseUntil <= input.now
  ) {
    throw orderInvalid('Thông tin lease sự kiện thanh toán không hợp lệ.');
  }
  const event = await PaymentEvent.findOneAndUpdate(
    {
      _id: input.eventId,
      $and: [
        {
          $or: [
            { processingStatus: 'PENDING' },
            { processingStatus: 'RETRY', nextAttemptAt: { $lte: input.now } },
            { processingStatus: 'PROCESSING', processingLeaseUntil: { $lte: input.now } },
          ],
        },
        { $or: [{ processingLeaseUntil: null }, { processingLeaseUntil: { $lte: input.now } }] },
        { $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: input.now } }] },
      ],
    },
    {
      $set: {
        processingStatus: 'PROCESSING',
        processingLeaseOwner: input.workerId,
        processingLeaseUntil: input.leaseUntil,
      },
      $inc: { attemptCount: 1 },
    },
    { returnDocument: 'after', runValidators: true },
  ).exec();
  return event ? { status: 'CLAIMED', workerId: input.workerId } : { status: 'UNAVAILABLE' };
}

export async function finalizePaymentEvent(
  input: FinalizePaymentEventInput,
): Promise<FinalizePaymentEventResult> {
  if (
    !input.eventId ||
    !input.workerId.trim() ||
    !Number.isFinite(input.now.getTime()) ||
    (input.retryAt !== undefined && !Number.isFinite(input.retryAt.getTime()))
  ) {
    throw orderInvalid('Thông tin hoàn tất lease sự kiện thanh toán không hợp lệ.');
  }
  const outcome = input.outcome ?? 'PROCESSED';
  const update =
    outcome === 'RETRY'
      ? {
          $set: {
            processingStatus: 'RETRY',
            processingLeaseOwner: null,
            processingLeaseUntil: null,
            nextAttemptAt: input.retryAt ?? new Date(input.now.getTime() + 30_000),
            lastErrorCode: input.lastErrorCode ?? 'PAYMENT_EVENT_RETRY',
          },
        }
      : {
          $set: {
            processingStatus: outcome,
            processedAt: input.now,
            processingLeaseOwner: null,
            processingLeaseUntil: null,
            nextAttemptAt: null,
            lastErrorCode: input.lastErrorCode ?? null,
          },
        };
  const result = await PaymentEvent.updateOne(
    {
      _id: input.eventId,
      processingStatus: 'PROCESSING',
      processingLeaseOwner: input.workerId,
      processingLeaseUntil: { $gt: input.now },
    },
    update,
    { runValidators: true },
  ).exec();
  return result.modifiedCount === 1 ? { status: 'FINALIZED' } : { status: 'STALE_LEASE' };
}

function assertSameFingerprint(
  existing: string | null | undefined,
  incoming: string | null | undefined,
): void {
  if ((existing || incoming) && existing !== incoming) {
    throw orderConflict('PAYMENT_EVENT_ID_REUSED', 'Định danh sự kiện đã được dùng cho nội dung khác.');
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

interface ExistingPaymentEventIdentity {
  _id: unknown;
  payloadFingerprint?: string | null;
  providerTransactionId?: string | null;
  eventKind?: string;
  amountVnd?: bigint | number | string | null;
  currency?: string;
  receivedAt?: Date | null;
}

async function findExistingIdentity(
  filters: Record<string, unknown>[],
): Promise<ExistingPaymentEventIdentity | null> {
  for (const filter of filters) {
    const existing = (await PaymentEvent.collection.findOne(
      filter as never,
    )) as ExistingPaymentEventIdentity | null;
    if (existing) return existing;
  }
  return null;
}

function duplicateResult(
  existing: ExistingPaymentEventIdentity,
  incoming: IngestVerifiedPaymentEventInput,
): IngestVerifiedPaymentEventResult {
  assertSameFingerprint(existing.payloadFingerprint, incoming.payloadFingerprint);
  if (
    existing.eventKind !== incoming.eventKind ||
    (existing.providerTransactionId ?? null) !== (incoming.providerTransactionId?.trim() || null) ||
    comparableAmount(existing.amountVnd) !== comparableAmount(incoming.amountVnd) ||
    (existing.currency ?? 'VND') !== (incoming.currency ?? 'VND') ||
    (existing.receivedAt?.getTime() ?? null) !== (incoming.receivedAt?.getTime() ?? null)
  ) {
    throw orderConflict(
      'PAYMENT_EVENT_ID_REUSED',
      'Định danh sự kiện đã được dùng cho dữ liệu thanh toán khác.',
    );
  }
  return { status: 'CAPTURED', eventId: String(existing._id), duplicate: true };
}

function comparableAmount(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}
