import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { config } from '../../config.js';
import Order from '../../models/Order.js';
import Payment from '../../models/Payment.js';
import PaymentAttempt from '../../models/PaymentAttempt.js';
import PaymentEvent from '../../models/PaymentEvent.js';
import { assertOrderTransactionReady } from '../../orders/readiness.js';
import { MongoPaymentAttemptStore } from '../payment-orchestration-service.js';
import { buildMomoQueryRequest, verifyMomoQueryResponse } from './momo-contract.js';

const QUERY_URL = 'https://test-payment.momo.vn/v2/gateway/api/query';
const QUERY_INTERVAL_MS = 60_000;

export type MomoRecoveryResult = 'UNAVAILABLE' | 'UNKNOWN' | 'OBSERVED_PROVIDER_SUCCESS';

/** Query only the existing MoMo attempt identity; a query response never settles PAID. */
export async function recoverMomoAttempt(attemptId: string, now = new Date(), transport: typeof fetch = fetch): Promise<MomoRecoveryResult> {
  const settings = config.momoSandbox;
  if (settings.status !== 'CONFIGURED' || !attemptId || !Number.isFinite(now.getTime())) return 'UNAVAILABLE';
  assertOrderTransactionReady();
  const leaseOwner = randomUUID();
  const attempt = await PaymentAttempt.findOneAndUpdate({ attemptId, method: 'MOMO', providerId: 'MOMO', status: { $in: ['UNKNOWN', 'PENDING'] },
    nextStatusCheckAt: { $lte: now, $ne: null }, $or: [{ queryLeaseUntil: null }, { queryLeaseUntil: { $lte: now } }] },
  { $set: { queryLeaseOwner: leaseOwner, queryLeaseUntil: new Date(now.getTime() + 30_000) }, $inc: { version: 1 } }, { returnDocument: 'after' }).exec();
  if (!attempt) return 'UNAVAILABLE';
  const [payment, order] = await Promise.all([Payment.findById(attempt.paymentId).exec(), Order.findById(attempt.orderId).exec()]);
  if (!payment || !order || payment.method !== 'MOMO' || payment.providerId !== 'MOMO' || payment.demoOnly || order.demoOnly ||
      String(payment.orderId) !== String(order._id) || payment.amountDueVnd !== order.totalVnd) return 'UNAVAILABLE';

  let response: Record<string, unknown> | null = null;
  const queryRequestId = randomUUID();
  try {
    const payload = buildMomoQueryRequest({ partnerCode: settings.partnerCode, accessKey: settings.accessKey,
      secretKey: settings.secretKey, requestId: queryRequestId, orderId: attempt.attemptId });
    const result = await transport(QUERY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000), redirect: 'error' });
    if (result.ok) {
      const body: unknown = await result.json();
      if (verifyMomoQueryResponse(body, { partnerCode: settings.partnerCode, accessKey: settings.accessKey, secretKey: settings.secretKey,
        requestId: queryRequestId, orderId: attempt.attemptId, amountVnd: payment.amountDueVnd })) response = body;
    }
  } catch { /* keep unknown and retry only the status query later */ }

  try {
    return await mongoose.connection.transaction(async (session) => {
      const current = await PaymentAttempt.findOne({ _id: attempt._id, queryLeaseOwner: leaseOwner, queryLeaseUntil: { $gt: new Date() }, version: attempt.version }).session(session).exec();
      if (!current) return 'UNAVAILABLE';
      const currentPayment = await Payment.findById(current.paymentId).session(session).exec();
      const currentOrder = await Order.findById(current.orderId).session(session).exec();
      if (!currentPayment || !currentOrder || currentPayment.method !== 'MOMO' || currentPayment.providerId !== 'MOMO' ||
          String(currentPayment.orderId) !== String(currentOrder._id) || currentPayment.amountDueVnd !== currentOrder.totalVnd) throw new Error('MoMo recovery binding changed.');

      let observedSuccess = false;
      if (response && response.resultCode === 0 && (typeof response.transId === 'number' || typeof response.transId === 'string')) {
        const transactionId = String(response!.transId);
        if (/^[A-Za-z0-9_-]{1,128}$/.test(transactionId)) {
          const alreadyReceived = await PaymentEvent.exists({ provider: 'MOMO', providerAccountScope: settings.partnerCode,
            eventKind: 'VERIFIED_RECEIPT', providerTransactionId: transactionId }).session(session);
          const existing = await PaymentEvent.findOne({ provider: 'MOMO', providerAccountScope: settings.partnerCode,
            eventKind: 'PROVIDER_STATUS', providerEventId: `MOMO-QUERY-${current.attemptId}-${transactionId}` }).session(session).exec();
          if (!existing && !alreadyReceived) {
            await PaymentEvent.create([{ provider: 'MOMO', providerAccountScope: settings.partnerCode,
              providerEventId: `MOMO-QUERY-${current.attemptId}-${transactionId}`, providerTransactionId: transactionId,
              eventKind: 'PROVIDER_STATUS', paymentId: currentPayment._id, orderId: currentOrder._id, paymentAttemptId: current._id,
              source: 'MOMO_QUERY', orderMemo: currentOrder.orderCode, amountVnd: currentPayment.amountDueVnd, currency: 'VND',
              receivedAt: null, notificationReceivedAt: now, observedAt: now, verifiedAt: new Date(),
              paidTimeProvenance: 'UNVERIFIED', payloadFingerprint: createHash('sha256').update(JSON.stringify(response)).digest('hex'),
              processingStatus: 'PROCESSED', processedAt: new Date(), claimState: 'RECONCILIATION', claimedOrderId: currentOrder._id,
              reasonCode: 'MOMO_QUERY_SUCCESS_TIME_UNVERIFIED' }], { session });
          }
          observedSuccess = true;
        }
      }
      const changed = await PaymentAttempt.updateOne({ _id: current._id, version: current.version, queryLeaseOwner: leaseOwner }, {
        $set: { status: current.status === 'SUBMITTING' ? 'UNKNOWN' : current.status, queryLeaseOwner: null, queryLeaseUntil: null,
          lastCheckedAt: now, nextStatusCheckAt: new Date(now.getTime() + QUERY_INTERVAL_MS),
          ...(observedSuccess ? { failureCode: 'MOMO_QUERY_PAID_TIME_UNVERIFIED' } : {}) }, $inc: { version: 1 },
      }, { session }).exec();
      if (changed.modifiedCount !== 1) throw new Error('MoMo attempt lease changed.');
      return observedSuccess ? 'OBSERVED_PROVIDER_SUCCESS' : 'UNKNOWN';
    });
  } catch { return 'UNKNOWN'; }
}

export async function runMomoRecoveryBatch(now = new Date(), batchSize = 20, transport: typeof fetch = fetch): Promise<{ attempted: number }> {
  if (config.momoSandbox.status !== 'CONFIGURED' || !Number.isFinite(now.getTime()) || !Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 100) return { attempted: 0 };
  assertOrderTransactionReady();
  const stale = await PaymentAttempt.find({ method: 'MOMO', providerId: 'MOMO', status: 'SUBMITTING', submittedAt: { $lte: new Date(now.getTime() - 30_000) } })
    .select('attemptId').sort({ submittedAt: 1, _id: 1 }).limit(batchSize).lean().exec();
  const store = new MongoPaymentAttemptStore();
  for (const candidate of stale) await store.recoverSubmitting(candidate.attemptId, now);
  const candidates = await PaymentAttempt.find({ method: 'MOMO', providerId: 'MOMO', status: { $in: ['UNKNOWN', 'PENDING'] },
    nextStatusCheckAt: { $lte: now, $ne: null }, $or: [{ queryLeaseUntil: null }, { queryLeaseUntil: { $lte: now } }] })
    .select('attemptId').sort({ nextStatusCheckAt: 1, _id: 1 }).limit(batchSize).lean().exec();
  for (const candidate of candidates) await recoverMomoAttempt(candidate.attemptId, new Date(), transport);
  return { attempted: candidates.length };
}

let timer: NodeJS.Timeout | null = null; let running: Promise<void> | null = null;
export function startMomoRecoveryWorker(): void {
  if (timer || config.momoSandbox.status !== 'CONFIGURED') return;
  const run = () => { if (running) return; running = runMomoRecoveryBatch().then(() => undefined)
    .catch(() => { console.error('MoMo status recovery failed; attempts remain held and eligible for later query.'); })
    .finally(() => { running = null; }); };
  timer = setInterval(run, 30_000); timer.unref(); run();
}
export async function stopMomoRecoveryWorker(): Promise<void> { if (timer) clearInterval(timer); timer = null; await running; }
