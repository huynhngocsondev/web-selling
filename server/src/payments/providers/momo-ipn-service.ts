import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import Order from '../../models/Order.js';
import Payment from '../../models/Payment.js';
import PaymentAttempt from '../../models/PaymentAttempt.js';
import PaymentEvent from '../../models/PaymentEvent.js';
import { config } from '../../config.js';
import { assertOrderTransactionReady } from '../../orders/readiness.js';
import { applyEligibleReceiptSettlementInSession } from '../payment-settlement-service.js';
import { verifyMomoIpnSignature } from './momo-contract.js';

export type MomoIpnOutcome = { status: 'ACK' | 'INVALID' | 'UNAVAILABLE'; resultCode: number; message: string };
const ack = (status: MomoIpnOutcome['status'], resultCode: number, message: string): MomoIpnOutcome => ({ status, resultCode, message });
const asString = (value: unknown): string | null => typeof value === 'string' ? value : null;

/**
 * Handle authenticated MoMo IPNs. Owner policy uses server ingress time as the
 * receipt cutoff; the signed provider responseTime is retained for audit only.
 */
export async function ingestMomoIpn(raw: unknown, receivedAt = new Date(), verifiedAtOverride?: Date): Promise<MomoIpnOutcome> {
  const settings = config.momoSandbox;
  if (settings.status !== 'CONFIGURED' || !Number.isFinite(receivedAt.getTime()) ||
      (verifiedAtOverride && !Number.isFinite(verifiedAtOverride.getTime()))) return ack('UNAVAILABLE', 99, 'Service unavailable');
  if (!verifyMomoIpnSignature(raw, settings.accessKey, settings.secretKey)) return ack('INVALID', 97, 'Invalid signature');
  const value = raw as Record<string, unknown>;
  const partnerCode = asString(value.partnerCode); const orderId = asString(value.orderId); const requestId = asString(value.requestId);
  const orderInfo = asString(value.orderInfo); const extraData = asString(value.extraData); const orderType = asString(value.orderType);
  const transId = String(value.transId ?? '');
  const amount = value.amount; const resultCode = value.resultCode;
  if (partnerCode !== settings.partnerCode || !orderId || !requestId || !orderInfo || extraData === null || orderType !== 'momo_wallet' ||
      !/^[A-Za-z0-9._:-]{1,64}$/.test(orderId) || !/^[A-Za-z0-9._:-]{1,64}$/.test(requestId) ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(transId) || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0 ||
      typeof resultCode !== 'number' || !Number.isSafeInteger(resultCode)) return ack('INVALID', 99, 'Invalid notification data');
  assertOrderTransactionReady();
  const fingerprint = createHash('sha256').update(JSON.stringify(raw)).digest('hex');

  try {
    return await mongoose.connection.transaction(async (session) => {
      const attempt = await PaymentAttempt.findOne({ attemptId: requestId, method: 'MOMO', providerId: 'MOMO' }).session(session).exec();
      if (!attempt || attempt.attemptId !== orderId || extraData !== attempt.attemptId ||
          attempt.providerRequestReference && attempt.providerRequestReference !== requestId) {
        return ack('INVALID', 1, 'Order not found');
      }
      const [payment, order] = await Promise.all([
        Payment.findById(attempt.paymentId).session(session).exec(), Order.findById(attempt.orderId).session(session).exec(),
      ]);
      if (!payment || !order || payment.method !== 'MOMO' || payment.providerId !== 'MOMO' || payment.demoOnly || order.demoOnly ||
          String(payment.orderId) !== String(order._id) || String(order._id) !== String(attempt.orderId) ||
          order.orderCode !== orderInfo || payment.amountDueVnd !== order.totalVnd || BigInt(amount) !== payment.amountDueVnd ||
          String(payment.amountDueVnd) !== String(amount)) return ack('INVALID', 1, 'Order or amount mismatch');

      const verifiedAt = verifiedAtOverride ?? new Date();
      if (verifiedAt.getTime() < receivedAt.getTime()) return ack('INVALID', 99, 'Invalid verification timestamp');

      const prior = await PaymentEvent.findOne({ provider: 'MOMO', providerAccountScope: settings.partnerCode,
        providerTransactionId: transId }).session(session).exec();
      let promoteQueryEvidence = false;
      if (prior) {
        if (String(prior.paymentId) !== String(payment._id) || String(prior.paymentAttemptId) !== String(attempt._id) || prior.amountVnd !== payment.amountDueVnd) {
          return ack('INVALID', 99, 'Transaction mismatch');
        }
        promoteQueryEvidence = resultCode === 0 && prior.eventKind === 'PROVIDER_STATUS' && prior.source === 'MOMO_QUERY' && prior.paidTimeProvenance === 'UNVERIFIED';
        if (!promoteQueryEvidence) return prior.eventKind === 'VERIFIED_RECEIPT' ? ack('ACK', 0, 'Already recorded') : ack('ACK', 0, 'Status already recorded');
      }

      const eligibleCandidate = resultCode === 0;
      const now = verifiedAt;
      let event = prior;
      if (promoteQueryEvidence && prior && eligibleCandidate) {
        prior.eventKind = 'VERIFIED_RECEIPT'; prior.source = 'MOMO_IPN'; prior.receivingAccountScope = settings.partnerCode;
        prior.receivedAt = receivedAt; prior.notificationReceivedAt = receivedAt; prior.observedAt = receivedAt; prior.verifiedAt = now;
        prior.rawProviderPaidAt = String(value.responseTime); prior.paidTimeProvenance = 'SERVER_IPN_RECEIVED';
        prior.signatureVersion = 'MOMO_HMAC_SHA256'; prior.payloadFingerprint = fingerprint; prior.processingStatus = 'PROCESSED';
        prior.processedAt = now; prior.claimState = 'UNCLAIMED'; prior.claimedOrderId = null; prior.reasonCode = 'MOMO_QUERY_CONFIRMED_BY_IPN';
        await prior.save({ session }); event = prior;
      } else {
        const [created] = await PaymentEvent.create([{
          provider: 'MOMO', providerAccountScope: settings.partnerCode,
          providerEventId: `MOMO-IPN-${fingerprint}`, providerTransactionId: transId,
          eventKind: eligibleCandidate ? 'VERIFIED_RECEIPT' : 'PROVIDER_STATUS',
          paymentId: payment._id, orderId: order._id, paymentAttemptId: attempt._id,
          source: 'MOMO_IPN', receivingAccountScope: settings.partnerCode, orderMemo: order.orderCode,
          amountVnd: payment.amountDueVnd, currency: 'VND',
          receivedAt: eligibleCandidate ? receivedAt : null, notificationReceivedAt: receivedAt, observedAt: receivedAt,
          verifiedAt, rawProviderPaidAt: String(value.responseTime),
          paidTimeProvenance: eligibleCandidate ? 'SERVER_IPN_RECEIVED' : null,
          signatureVersion: 'MOMO_HMAC_SHA256', payloadFingerprint: fingerprint,
          processingStatus: 'PROCESSED', processedAt: now, claimState: 'UNCLAIMED',
          reasonCode: resultCode === 0 ? 'MOMO_SIGNED_SUCCESS' : 'MOMO_NON_SUCCESS_RESULT',
        }], { session });
        event = created!;
      }
      if (!event) throw new Error('MoMo IPN event was not created.');

      const eligible = eligibleCandidate && order.status === 'PENDING_PAYMENT' && payment.status !== 'PAID' &&
        order.deadlinePolicyVersion === '008_V1' && payment.deadlinePolicyVersion === '008_V1' &&
        order.paymentDueAt instanceof Date && order.verificationEndsAt instanceof Date && payment.paymentDueAt instanceof Date &&
        payment.verificationEndsAt instanceof Date && order.paymentDueAt.getTime() === payment.paymentDueAt.getTime() &&
        order.verificationEndsAt.getTime() === payment.verificationEndsAt.getTime() && receivedAt.getTime() < payment.paymentDueAt.getTime() &&
        now.getTime() < payment.verificationEndsAt.getTime() && ['READY_TO_SUBMIT', 'SUBMITTING', 'PENDING', 'UNKNOWN'].includes(attempt.status);
      if (eligible) {
        const settlement = await applyEligibleReceiptSettlementInSession({ order, payment, receiptEvents: [event], now, session, allowSurplus: false });
        if (settlement.status === 'SETTLED') {
          const saved = await PaymentAttempt.updateOne({ _id: attempt._id, version: attempt.version, status: attempt.status }, {
            $set: { status: 'SUCCEEDED_VERIFIED', providerTransactionId: transId, resolvedAt: now,
              resultSource: 'MOMO_IPN', nextStatusCheckAt: null, failureCode: null }, $inc: { version: 1 },
          }, { session }).exec();
          if (saved.modifiedCount !== 1) throw new Error('MoMo attempt changed during settlement.');
          return ack('ACK', 0, 'Success');
        }
        await PaymentEvent.updateOne({ _id: event._id, claimState: 'UNCLAIMED' }, {
          $set: { claimState: 'RECONCILIATION', reasonCode: `MOMO_${settlement.status}` },
        }, { session }).exec();
      } else {
        await PaymentEvent.updateOne({ _id: event._id, claimState: 'UNCLAIMED' }, {
          $set: { claimState: 'RECONCILIATION', reasonCode: !eligibleCandidate ? 'MOMO_NON_SUCCESS_RESULT'
            : receivedAt.getTime() >= (payment.paymentDueAt?.getTime() ?? Number.NEGATIVE_INFINITY)
              ? 'MOMO_RECEIVED_AT_OR_AFTER_PAYMENT_DUE'
              : now.getTime() >= (payment.verificationEndsAt?.getTime() ?? Number.NEGATIVE_INFINITY)
                ? 'MOMO_VERIFIED_AT_OR_AFTER_VERIFICATION_END' : 'MOMO_ORDER_OR_PAYMENT_INELIGIBLE' },
        }, { session }).exec();
      }

      const paymentCanChange = order.status === 'PENDING_PAYMENT' && ['UNPAID', 'PENDING', 'FAILED'].includes(payment.status);
      if (paymentCanChange && payment.status !== 'PENDING') {
        const changed = await Payment.updateOne({ _id: payment._id, version: payment.version, status: payment.status }, {
          $set: { status: 'PENDING' }, $inc: { version: 1 },
        }, { session }).exec();
        if (changed.modifiedCount !== 1) throw new Error('MoMo payment state changed during IPN processing.');
      }
      const attemptCanChange = paymentCanChange && ['READY_TO_SUBMIT', 'SUBMITTING', 'PENDING', 'UNKNOWN'].includes(attempt.status);
      if (attemptCanChange) {
        const changed = await PaymentAttempt.updateOne({ _id: attempt._id, version: attempt.version, status: attempt.status }, {
          $set: { status: 'UNKNOWN', failureCode: resultCode === 0 ? 'MOMO_SUCCESS_REQUIRES_RECONCILIATION' : 'MOMO_RESULT_UNVERIFIED',
            resultSource: 'MOMO_IPN', nextStatusCheckAt: null, providerTransactionId: transId }, $inc: { version: 1 },
        }, { session }).exec();
        if (changed.modifiedCount !== 1) throw new Error('MoMo attempt state changed during IPN processing.');
      }
      return ack('ACK', 0, 'Received for reconciliation');
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) return ack('ACK', 0, 'Already recorded');
    throw error;
  }
}
