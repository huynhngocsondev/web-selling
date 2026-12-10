import { createHash, randomBytes } from 'node:crypto';
import type { PaymentMethod } from './payment-capabilities.js';
import {
  normalizeProviderSubmissionResult,
  type PaymentProvider,
  type PaymentProviderSubmissionResult,
} from './payment-provider.js';
import { matchesCurrentVnpayPayUrl } from './providers/vnpay-provider.js';
import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import { orderConflict } from '../orders/order-errors.js';

export type OrchestratedAttemptStatus =
  | 'READY_TO_SUBMIT'
  | 'SUBMITTING'
  | 'PENDING'
  | 'UNKNOWN'
  | 'FAILED_CONFIRMED'
  | 'SUCCEEDED_VERIFIED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface PaymentAttemptSnapshot {
  attemptId: string;
  orderId: string;
  paymentId: string;
  method: PaymentMethod;
  providerId?: string | null;
  status: OrchestratedAttemptStatus;
  amountVnd: string;
  paymentDueAt: Date;
  version: number;
  providerRequestReference?: string | null;
  failureCode?: string | null;
}

export interface PaymentAttemptStore {
  read(attemptId: string): Promise<PaymentAttemptSnapshot | null>;
  claimForSubmission(
    attemptId: string,
    now: Date,
  ): Promise<{ status: 'CLAIMED' | 'UNAVAILABLE'; attempt: PaymentAttemptSnapshot | null }>;
  recoverSubmitting(attemptId: string, now: Date): Promise<PaymentAttemptSnapshot | null>;
  persistSubmissionResult(
    attemptId: string,
    expectedVersion: number,
    now: Date,
    result: PaymentProviderSubmissionResult,
  ): Promise<PaymentAttemptSnapshot | null>;
}

/** Mongo-backed state transitions; provider I/O is deliberately not part of this store. */
export class MongoPaymentAttemptStore implements PaymentAttemptStore {
  async read(attemptId: string): Promise<PaymentAttemptSnapshot | null> {
    const attempt = await PaymentAttempt.findOne({ attemptId }).lean().exec();
    if (!attempt) return null;
    const [payment, order] = await Promise.all([
      Payment.findById(attempt.paymentId).lean().exec(),
      Order.findById(attempt.orderId).lean().exec(),
    ]);
    if (!payment || !order || payment.method === 'COD' || !payment.paymentDueAt) return null;
    return snapshot(attempt, payment.amountDueVnd, payment.paymentDueAt, order.status);
  }

  async claimForSubmission(
    attemptId: string,
    now: Date,
  ): Promise<{ status: 'CLAIMED' | 'UNAVAILABLE'; attempt: PaymentAttemptSnapshot | null }> {
    return mongoose.connection.transaction(async (session) => {
      const attempt = await PaymentAttempt.findOne({ attemptId }).session(session).exec();
      if (!attempt || attempt.status !== 'READY_TO_SUBMIT' || attempt.expiresAt.getTime() <= now.getTime()) {
        return { status: 'UNAVAILABLE', attempt: await this.readInSession(attemptId, session) };
      }
      const [payment, order] = await Promise.all([
        Payment.findById(attempt.paymentId).session(session).exec(),
        Order.findById(attempt.orderId).session(session).exec(),
      ]);
      if (!payment || !order || payment.method === 'COD' || !payment.paymentDueAt) {
        return { status: 'UNAVAILABLE', attempt: null };
      }
      if (
        order.status !== 'PENDING_PAYMENT' ||
        order.deadlinePolicyVersion !== '008_V1' ||
        now.getTime() >= payment.paymentDueAt.getTime() ||
        payment.method !== attempt.method ||
        (payment.providerId ?? null) !== (attempt.providerId ?? null) ||
        !['UNPAID', 'FAILED'].includes(payment.status)
      ) {
        return {
          status: 'UNAVAILABLE',
          attempt: snapshot(
            attempt,
            payment?.amountDueVnd ?? 0n,
            payment?.paymentDueAt ?? attempt.expiresAt,
            order?.status ?? 'CANCELLED',
          ),
        };
      }
      // Serialize charge initiation against customer cancellation using the shared Order CAS.
      const orderClaim = await Order.updateOne(
        {
          _id: order._id,
          status: 'PENDING_PAYMENT',
          version: order.version,
        },
        { $inc: { version: 1 }, $set: { updatedAt: now } },
        { session, runValidators: true },
      ).exec();
      if (orderClaim.modifiedCount !== 1) {
        return {
          status: 'UNAVAILABLE',
          attempt: snapshot(attempt, payment.amountDueVnd, payment.paymentDueAt, order.status),
        };
      }
      const claimed = await PaymentAttempt.findOneAndUpdate(
        {
          _id: attempt._id,
          status: 'READY_TO_SUBMIT',
          version: attempt.version,
          expiresAt: { $gt: now },
        },
        {
          $set: { status: 'SUBMITTING', submittedAt: now, failureCode: null, resultSource: null },
          $inc: { version: 1 },
        },
        { returnDocument: 'after', runValidators: true },
      )
        .session(session)
        .exec();
      if (!claimed) return { status: 'UNAVAILABLE', attempt: await this.readInSession(attemptId, session) };
      const paymentResult = await Payment.updateOne(
        {
          _id: payment._id,
          version: payment.version,
          status: payment.status,
        },
        { $set: { status: 'PENDING' }, $inc: { version: 1 } },
        { session, runValidators: true },
      ).exec();
      if (paymentResult.modifiedCount !== 1)
        throw orderConflict('PAYMENT_STATE_CHANGED', 'Payment thay đổi trong lúc bắt đầu handoff.');
      return {
        status: 'CLAIMED',
        attempt: snapshot(claimed, payment.amountDueVnd, payment.paymentDueAt, order.status),
      };
    });
  }

  async recoverSubmitting(attemptId: string, now: Date): Promise<PaymentAttemptSnapshot | null> {
    return mongoose.connection.transaction(async (session) => {
      const attempt = await PaymentAttempt.findOne({ attemptId }).session(session).exec();
      if (!attempt || attempt.status !== 'SUBMITTING') return this.readInSession(attemptId, session);
      const [payment, order] = await Promise.all([
        Payment.findById(attempt.paymentId).session(session).exec(),
        Order.findById(attempt.orderId).session(session).exec(),
      ]);
      if (!payment || !order || payment.method === 'COD' || !payment.paymentDueAt) return null;
      const recovered = await PaymentAttempt.findOneAndUpdate(
        {
          _id: attempt._id,
          status: 'SUBMITTING',
          version: attempt.version,
        },
        {
          $set: {
            status: 'UNKNOWN',
            failureCode: 'HANDOFF_UNKNOWN_AFTER_RESTART',
            resultSource: 'RECOVERY',
            nextStatusCheckAt: attempt.method === 'VNPAY' ? new Date(now.getTime() + 60_000) : null,
          },
          $inc: { version: 1 },
        },
        { returnDocument: 'after', runValidators: true },
      )
        .session(session)
        .exec();
      if (
        recovered &&
        order.status === 'PENDING_PAYMENT' &&
        ['UNPAID', 'PENDING', 'FAILED'].includes(payment.status)
      ) {
        await Payment.updateOne(
          { _id: payment._id, version: payment.version, status: payment.status },
          {
            $set: { status: 'PENDING' },
            $inc: { version: 1 },
          },
          { session, runValidators: true },
        ).exec();
      }
      return this.readInSession(attemptId, session);
    });
  }

  async persistSubmissionResult(
    attemptId: string,
    expectedVersion: number,
    now: Date,
    rawResult: PaymentProviderSubmissionResult,
  ): Promise<PaymentAttemptSnapshot | null> {
    return mongoose.connection.transaction(async (session) => {
      const attempt = await PaymentAttempt.findOne({
        attemptId,
        status: 'SUBMITTING',
        version: expectedVersion,
      })
        .session(session)
        .exec();
      if (!attempt) return this.readInSession(attemptId, session);
      const [payment, order] = await Promise.all([
        Payment.findById(attempt.paymentId).session(session).exec(),
        Order.findById(attempt.orderId).session(session).exec(),
      ]);
      if (!payment || !order || payment.method === 'COD' || !payment.paymentDueAt) return null;

      const normalized = normalizeHandoffResult(rawResult);
      const result: PaymentProviderSubmissionResult =
        attempt.method === 'VNPAY' &&
        normalized.status === 'PENDING' &&
        !matchesCurrentVnpayPayUrl(
          normalized.redirectUrl,
          attempt.vnpTxnRef,
          payment.amountDueVnd,
          payment.paymentDueAt,
        )
          ? { status: 'UNKNOWN' }
          : normalized;
      const status = result.status === 'PENDING' ? 'PENDING' : result.status;
      const set: Record<string, unknown> = {
        status,
        providerRequestReference:
          result.status === 'UNKNOWN'
            ? (result.providerRequestReference ?? null)
            : result.status === 'PENDING'
              ? result.providerRequestReference
              : null,
        failureCode:
          result.status === 'FAILED_CONFIRMED'
            ? result.failureCode
            : result.status === 'UNKNOWN'
              ? 'HANDOFF_RESULT_UNKNOWN'
              : null,
        resultSource: 'PROVIDER_HANDOFF',
        nextStatusCheckAt:
          attempt.method === 'VNPAY' && (result.status === 'PENDING' || result.status === 'UNKNOWN')
            ? new Date(now.getTime() + 60_000)
            : null,
        ...(result.status === 'FAILED_CONFIRMED' ? { resolvedAt: now } : {}),
        ...(attempt.method === 'VNPAY' && result.status === 'PENDING'
          ? { providerRedirectUrl: result.redirectUrl }
          : {}),
      };
      const savedAttempt = await PaymentAttempt.findOneAndUpdate(
        {
          _id: attempt._id,
          status: 'SUBMITTING',
          version: expectedVersion,
        },
        { $set: set, $inc: { version: 1 } },
        { returnDocument: 'after', runValidators: true },
      )
        .session(session)
        .exec();
      if (!savedAttempt) return this.readInSession(attemptId, session);
      if (order.status === 'PENDING_PAYMENT' && ['UNPAID', 'PENDING', 'FAILED'].includes(payment.status)) {
        const paymentStatus = result.status === 'FAILED_CONFIRMED' ? 'FAILED' : 'PENDING';
        const paymentUpdate = await Payment.updateOne(
          { _id: payment._id, version: payment.version, status: payment.status },
          {
            $set: { status: paymentStatus },
            $inc: { version: 1 },
          },
          { session, runValidators: true },
        ).exec();
        if (paymentUpdate.modifiedCount !== 1)
          throw orderConflict('PAYMENT_STATE_CHANGED', 'Không lưu được kết quả handoff payment một lần.');
      }
      return snapshot(savedAttempt, payment.amountDueVnd, payment.paymentDueAt, order.status);
    });
  }

  private async readInSession(
    attemptId: string,
    session: mongoose.ClientSession,
  ): Promise<PaymentAttemptSnapshot | null> {
    const attempt = await PaymentAttempt.findOne({ attemptId }).session(session).exec();
    if (!attempt) return null;
    const [payment, order] = await Promise.all([
      Payment.findById(attempt.paymentId).session(session).exec(),
      Order.findById(attempt.orderId).session(session).exec(),
    ]);
    if (!payment || !order || payment.method === 'COD' || !payment.paymentDueAt) return null;
    return snapshot(attempt, payment.amountDueVnd, payment.paymentDueAt, order.status);
  }
}

export interface HandoffPaymentAttemptInput {
  attemptId: string;
  now: Date;
  provider: PaymentProvider;
  store: PaymentAttemptStore;
}

export type HandoffPaymentAttemptResult =
  | { status: 'HANDOFF_CREATED' | 'FAILED_CONFIRMED' | 'UNKNOWN' | 'REPLAY'; attempt: PaymentAttemptSnapshot }
  | { status: 'NOT_CHARGEABLE' | 'METHOD_MISMATCH'; attempt?: PaymentAttemptSnapshot }
  | { status: 'NOT_IMPLEMENTED' };

export async function handoffPaymentAttempt(
  input: HandoffPaymentAttemptInput,
): Promise<HandoffPaymentAttemptResult> {
  if (!Number.isFinite(input.now.getTime()))
    throw new TypeError('Payment handoff requires a valid server timestamp.');
  if (input.provider.method === 'ADMIN_DEMO_FIXTURE' || input.provider.providerId === 'ADMIN_DEMO_FIXTURE') {
    return { status: 'NOT_CHARGEABLE' };
  }
  const current = await input.store.read(input.attemptId);
  if (!current) return { status: 'NOT_CHARGEABLE' };
  if (
    input.provider.method !== current.method ||
    (current.providerId != null && input.provider.providerId !== current.providerId)
  ) {
    return { status: 'METHOD_MISMATCH', attempt: current };
  }
  if (input.now.getTime() >= current.paymentDueAt.getTime())
    return { status: 'NOT_CHARGEABLE', attempt: current };

  if (current.status === 'SUBMITTING') {
    const recovered = await input.store.recoverSubmitting(input.attemptId, input.now);
    return recovered
      ? { status: 'UNKNOWN', attempt: recovered }
      : currentResult(await input.store.read(input.attemptId));
  }
  if (current.status !== 'READY_TO_SUBMIT') return currentResult(current);

  const claim = await input.store.claimForSubmission(input.attemptId, input.now);
  if (claim.status !== 'CLAIMED' || !claim.attempt) {
    const latest = await input.store.read(input.attemptId);
    if (latest?.status === 'SUBMITTING') {
      const recovered = await input.store.recoverSubmitting(input.attemptId, input.now);
      return recovered
        ? { status: 'UNKNOWN', attempt: recovered }
        : currentResult(await input.store.read(input.attemptId));
    }
    return currentResult(latest);
  }

  let rawProviderResult: unknown;
  try {
    rawProviderResult = await input.provider.submit({
      orderId: claim.attempt.orderId,
      paymentId: claim.attempt.paymentId,
      attemptId: claim.attempt.attemptId,
      method: claim.attempt.method,
      amountVnd: claim.attempt.amountVnd,
      paymentDueAt: claim.attempt.paymentDueAt,
    });
  } catch {
    rawProviderResult = undefined;
  }
  const providerResult = normalizeProviderSubmissionResult(rawProviderResult);

  const persisted = await input.store.persistSubmissionResult(
    input.attemptId,
    claim.attempt.version,
    input.now,
    providerResult,
  );
  if (!persisted) return currentResult(await input.store.read(input.attemptId));
  if (persisted.status === 'PENDING') return { status: 'HANDOFF_CREATED', attempt: persisted };
  if (persisted.status === 'FAILED_CONFIRMED') return { status: 'FAILED_CONFIRMED', attempt: persisted };
  return { status: 'UNKNOWN', attempt: persisted };
}

export async function retryPaymentAttempt(input: {
  customerId: string;
  orderId: string;
  idempotencyKey: string;
  now: Date;
  provider: PaymentProvider;
  clientIp?: string | null;
  store?: PaymentAttemptStore;
}): Promise<HandoffPaymentAttemptResult> {
  if (
    !/^[a-f\d]{24}$/i.test(input.customerId) ||
    !/^[a-f\d]{24}$/i.test(input.orderId) ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(input.idempotencyKey) ||
    !Number.isFinite(input.now.getTime())
  ) {
    throw new TypeError('Invalid payment retry identity or server time.');
  }
  if (input.provider.method === 'ADMIN_DEMO_FIXTURE' || input.provider.providerId === 'ADMIN_DEMO_FIXTURE') {
    return { status: 'NOT_CHARGEABLE' };
  }
  let retry: { status: 'READY' | 'NOT_CHARGEABLE'; attemptId: string | null };
  try {
    retry = await mongoose.connection.transaction(async (session) => {
      const order = await Order.findOne({ _id: input.orderId, customerId: input.customerId })
        .session(session)
        .exec();
      if (!order) return { status: 'NOT_CHARGEABLE' as const, attemptId: null };
      const payment = await Payment.findOne({ orderId: order._id }).session(session).exec();
      if (
        !payment ||
        payment.method === 'COD' ||
        !payment.paymentDueAt ||
        payment.method !== input.provider.method ||
        order.status !== 'PENDING_PAYMENT' ||
        order.deadlinePolicyVersion !== '008_V1' ||
        input.now.getTime() >= payment.paymentDueAt.getTime()
      ) {
        return { status: 'NOT_CHARGEABLE' as const, attemptId: null };
      }
      const idempotencyKey = `retry:${input.idempotencyKey}`;
      const existing = await PaymentAttempt.findOne({ paymentId: payment._id, idempotencyKey })
        .session(session)
        .exec();
      if (existing) return { status: 'READY' as const, attemptId: existing.attemptId };
      if (payment.status !== 'FAILED') return { status: 'NOT_CHARGEABLE' as const, attemptId: null };
      if (
        await PaymentEvent.exists({
          paymentId: payment._id,
          $or: [{ eventKind: 'VERIFIED_RECEIPT' }, { claimState: 'RECONCILIATION' }],
        }).session(session)
      )
        return { status: 'NOT_CHARGEABLE' as const, attemptId: null };
      const unresolved = await PaymentAttempt.exists({
        paymentId: payment._id,
        status: { $in: ['READY_TO_SUBMIT', 'SUBMITTING', 'PENDING', 'UNKNOWN'] },
      })
        .session(session)
        .exec();
      const previous = await PaymentAttempt.findOne({ paymentId: payment._id })
        .sort({ createdAt: -1, _id: -1 })
        .session(session)
        .exec();
      if (unresolved || previous?.status !== 'FAILED_CONFIRMED') {
        return { status: 'NOT_CHARGEABLE' as const, attemptId: null };
      }
      const reservedFailure = await Payment.updateOne(
        { _id: payment._id, version: payment.version, status: 'FAILED' },
        {
          $inc: { version: 1 },
        },
        { session, runValidators: true },
      ).exec();
      if (reservedFailure.modifiedCount !== 1) return { status: 'NOT_CHARGEABLE' as const, attemptId: null };

      const attemptId = `ATT-${randomBytes(16).toString('hex').toUpperCase()}`;
      const requestFingerprint = createHash('sha256')
        .update(`${payment._id}:${payment.method}:${idempotencyKey}`)
        .digest('hex');
      await PaymentAttempt.create(
        [
          {
            paymentId: payment._id,
            orderId: order._id,
            attemptId,
            ...(payment.method === 'VNPAY'
              ? { vnpTxnRef: attemptId.replace('-', ''), vnpClientIp: input.clientIp ?? null }
              : {}),
            method: payment.method,
            providerId: input.provider.providerId ?? null,
            idempotencyKey,
            requestFingerprint,
            status: 'READY_TO_SUBMIT',
            createdAt: input.now,
            expiresAt: payment.paymentDueAt,
            version: 0,
          },
        ],
        { session, ordered: true },
      );
      return { status: 'READY' as const, attemptId };
    });
  } catch (error) {
    const duplicateKey =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000;
    if (!duplicateKey) throw error;
    const payment = await Payment.findOne({ orderId: input.orderId, customerId: input.customerId })
      .lean()
      .exec();
    const existing = payment
      ? await PaymentAttempt.findOne({
          paymentId: payment._id,
          idempotencyKey: `retry:${input.idempotencyKey}`,
        })
          .lean()
          .exec()
      : null;
    if (!existing) throw error;
    retry = { status: 'READY', attemptId: existing.attemptId };
  }
  if (retry.status !== 'READY' || !retry.attemptId) return { status: 'NOT_CHARGEABLE' };
  return handoffPaymentAttempt({
    attemptId: retry.attemptId,
    now: input.now,
    provider: input.provider,
    store: input.store ?? new MongoPaymentAttemptStore(),
  });
}

function currentResult(attempt: PaymentAttemptSnapshot | null): HandoffPaymentAttemptResult {
  if (!attempt) return { status: 'NOT_CHARGEABLE' };
  return { status: 'REPLAY', attempt };
}

function snapshot(
  attempt: {
    attemptId: string;
    orderId: { toString(): string };
    paymentId: { toString(): string };
    method: PaymentMethod;
    providerId?: string | null;
    status: OrchestratedAttemptStatus;
    version: number;
    providerRequestReference?: string | null;
    failureCode?: string | null;
  },
  amountVnd: unknown,
  paymentDueAt: Date,
  _orderStatus: string,
): PaymentAttemptSnapshot {
  return {
    attemptId: attempt.attemptId,
    orderId: String(attempt.orderId),
    paymentId: String(attempt.paymentId),
    method: attempt.method,
    providerId: attempt.providerId ?? null,
    status: attempt.status,
    amountVnd: String(amountVnd),
    paymentDueAt,
    version: attempt.version,
    providerRequestReference: attempt.providerRequestReference ?? null,
    failureCode: attempt.failureCode ?? null,
  };
}

function normalizeHandoffResult(result: PaymentProviderSubmissionResult): PaymentProviderSubmissionResult {
  if (
    result.status === 'PENDING' &&
    typeof result.providerRequestReference === 'string' &&
    result.providerRequestReference.trim()
  ) {
    return {
      status: 'PENDING',
      providerRequestReference: result.providerRequestReference.trim(),
      ...(result.redirectUrl ? { redirectUrl: result.redirectUrl } : {}),
    };
  }
  if (
    result.status === 'FAILED_CONFIRMED' &&
    typeof result.failureCode === 'string' &&
    result.failureCode.trim()
  ) {
    return { status: 'FAILED_CONFIRMED', failureCode: result.failureCode.trim().slice(0, 100) };
  }
  if (
    result.status === 'UNKNOWN' &&
    typeof result.providerRequestReference === 'string' &&
    result.providerRequestReference.trim()
  ) {
    return { status: 'UNKNOWN', providerRequestReference: result.providerRequestReference.trim() };
  }
  return { status: 'UNKNOWN' };
}
