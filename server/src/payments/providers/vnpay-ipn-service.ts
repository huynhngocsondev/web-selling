import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import Order from '../../models/Order.js';
import Payment from '../../models/Payment.js';
import PaymentAttempt from '../../models/PaymentAttempt.js';
import PaymentEvent from '../../models/PaymentEvent.js';
import { config } from '../../config.js';
import { releaseHeldReservations } from '../../orders/order-reservation-release.js';
import { isPaymentExpired, resolveOrderExpiryDeadline } from '../../orders/order-validation.js';
import { assertOrderTransactionReady } from '../../orders/readiness.js';
import { applyEligibleReceiptSettlementInSession } from '../payment-settlement-service.js';
import { canonicalizeVnpayParams, decodeVnpayAmount, verifyVnpaySignature } from './vnpay-codec.js';

type VnpayIpnRspCode = '00' | '01' | '02' | '04' | '97' | '99';
export type VnpayIpnOutcome = { RspCode: VnpayIpnRspCode; Message: string };
const result = (RspCode: VnpayIpnRspCode, Message: string): VnpayIpnOutcome => ({ RspCode, Message });
const noChargeFailureCodes = new Set(['09', '10', '11', '12', '13', '24', '51', '65', '75', '79']);

/**
 * Authenticated VNPAY IPNs. Owner policy (D-02) uses the server ingress time of the signed
 * notification as the receipt cutoff; vnp_PayDate/provider time is retained for audit only.
 * A verified receipt within both deadlines settles the order atomically through the shared
 * settlement participant, exactly like COD/VNPAY owner rules applied to VNPAY.
 */
export async function ingestVnpayIpn(
  raw: Record<string, unknown>,
  receivedAt = new Date(),
  verifiedAtOverride?: Date,
): Promise<VnpayIpnOutcome> {
  const settings = config.vnpaySandbox;
  if (
    settings.status !== 'CONFIGURED' ||
    !Number.isFinite(receivedAt.getTime()) ||
    (verifiedAtOverride && !Number.isFinite(verifiedAtOverride.getTime()))
  )
    return result('99', 'Service unavailable');
  if (
    Object.entries(raw).some(([key, value]) => key.startsWith('vnp_') && typeof value !== 'string') ||
    !verifyVnpaySignature(raw, settings.hashSecret)
  )
    return result('97', 'Invalid signature');
  const value = raw as Record<string, string | undefined>;
  if (value.vnp_TmnCode !== settings.tmnCode || !/^[A-Za-z0-9]{1,100}$/.test(value.vnp_TxnRef ?? ''))
    return result('01', 'Order not found');
  const amount = decodeVnpayAmount(value.vnp_Amount);
  if (
    amount === null ||
    !/^[A-Za-z0-9]{3,20}$/.test(value.vnp_BankCode ?? '') ||
    !value.vnp_OrderInfo ||
    value.vnp_OrderInfo.length > 255 ||
    !/^\d{2}$/.test(value.vnp_ResponseCode ?? '') ||
    !/^\d{2}$/.test(value.vnp_TransactionStatus ?? '') ||
    (value.vnp_PayDate !== undefined && !/^\d{14}$/.test(value.vnp_PayDate))
  )
    return result('99', 'Invalid data');
  const paid = value.vnp_ResponseCode === '00' && value.vnp_TransactionStatus === '00';
  const failed = value.vnp_ResponseCode !== '00' && value.vnp_TransactionStatus === '02';
  const customerCancelled = failed && value.vnp_ResponseCode === '24';
  const unknown = !paid && !failed;
  if (!/^\d{1,15}$/.test(value.vnp_TransactionNo ?? '') || (paid && value.vnp_TransactionNo === '0'))
    return result('99', 'Invalid transaction');
  assertOrderTransactionReady();

  const merchant = settings.tmnCode;
  const providerTransactionId = value.vnp_TransactionNo!;
  const fingerprint = createHash('sha256').update(canonicalizeVnpayParams(raw)).digest('hex');
  const providerEventId = `VNPAY-IPN-${fingerprint}`;

  try {
    return await mongoose.connection.transaction(async (session) => {
      const attempt = await PaymentAttempt.findOne({
        vnpTxnRef: value.vnp_TxnRef,
        method: 'VNPAY',
        providerId: 'VNPAY',
      })
        .session(session)
        .exec();
      if (!attempt) return result('01', 'Order not found');
      const [payment, order] = await Promise.all([
        Payment.findById(attempt.paymentId).session(session).exec(),
        Order.findById(attempt.orderId).session(session).exec(),
      ]);
      if (
        !payment ||
        !order ||
        payment.method !== 'VNPAY' ||
        payment.providerId !== 'VNPAY' ||
        payment.demoOnly ||
        order.demoOnly ||
        String(payment.orderId) !== String(order._id) ||
        String(order._id) !== String(attempt.orderId) ||
        payment.amountDueVnd !== order.totalVnd
      )
        return result('01', 'Order not found');

      const verifiedAt = verifiedAtOverride ?? new Date();
      if (verifiedAt.getTime() < receivedAt.getTime()) return result('99', 'Invalid verification timestamp');

      const mismatch = amount !== payment.amountDueVnd;
      const eligibleCandidate = paid && !mismatch;
      const confirmedNoCharge = failed && !mismatch && noChargeFailureCodes.has(value.vnp_ResponseCode!);
      const prior = await PaymentEvent.findOne(
        paid
          ? {
              provider: 'VNPAY',
              providerAccountScope: merchant,
              eventKind: 'VERIFIED_RECEIPT',
              providerTransactionId,
            }
          : { provider: 'VNPAY', providerAccountScope: merchant, providerEventId },
      )
        .session(session)
        .exec();
      let promoteQueryEvidence = false;
      if (prior) {
        if (
          String(prior.paymentId) !== String(payment._id) ||
          String(prior.paymentAttemptId) !== String(attempt._id) ||
          prior.amountVnd !== (paid ? payment.amountDueVnd : amount)
        )
          return result('99', 'Transaction mismatch');
        promoteQueryEvidence =
          eligibleCandidate &&
          prior.eventKind === 'VERIFIED_RECEIPT' &&
          prior.source === 'VNPAY_QUERY' &&
          prior.paidTimeProvenance === 'UNVERIFIED';
        if (!promoteQueryEvidence) return result('02', 'Already recorded');
      }

      const previousReceipt = await PaymentEvent.exists({
        provider: 'VNPAY',
        paymentId: payment._id,
        $or: [{ eventKind: 'VERIFIED_RECEIPT' }, { claimState: 'RECONCILIATION' }],
      }).session(session);

      let event: InstanceType<typeof PaymentEvent> | null = prior;
      if (promoteQueryEvidence && prior) {
        prior.eventKind = 'VERIFIED_RECEIPT';
        prior.source = 'VNPAY_IPN';
        prior.receivingAccountScope = merchant;
        prior.receivedAt = receivedAt;
        prior.notificationReceivedAt = receivedAt;
        prior.observedAt = receivedAt;
        prior.verifiedAt = verifiedAt;
        prior.rawProviderPaidAt = value.vnp_PayDate ?? null;
        prior.paidTimeProvenance = 'SERVER_IPN_RECEIVED';
        prior.signatureVersion = 'VNPAY_HMAC_SHA512';
        prior.payloadFingerprint = fingerprint;
        prior.processingStatus = 'PROCESSED';
        prior.processedAt = verifiedAt;
        prior.claimState = 'UNCLAIMED';
        prior.claimedOrderId = null;
        prior.reasonCode = 'VNPAY_QUERY_CONFIRMED_BY_IPN';
        await prior.save({ session });
      } else {
        const [created] = await PaymentEvent.create(
          [
            {
              provider: 'VNPAY',
              providerAccountScope: merchant,
              providerEventId,
              providerTransactionId,
              eventKind: eligibleCandidate ? 'VERIFIED_RECEIPT' : 'PROVIDER_STATUS',
              paymentId: payment._id,
              orderId: order._id,
              paymentAttemptId: attempt._id,
              source: 'VNPAY_IPN',
              receivingAccountScope: merchant,
              orderMemo: order.orderCode,
              amountVnd: eligibleCandidate ? payment.amountDueVnd : amount,
              currency: 'VND',
              receivedAt: eligibleCandidate ? receivedAt : null,
              notificationReceivedAt: receivedAt,
              observedAt: receivedAt,
              verifiedAt,
              rawProviderPaidAt: value.vnp_PayDate ?? null,
              paidTimeProvenance: eligibleCandidate ? 'SERVER_IPN_RECEIVED' : null,
              signatureVersion: 'VNPAY_HMAC_SHA512',
              payloadFingerprint: fingerprint,
              processingStatus: 'PROCESSED',
              processedAt: verifiedAt,
              claimState: eligibleCandidate || confirmedNoCharge ? 'UNCLAIMED' : 'RECONCILIATION',
              reasonCode: mismatch
                ? 'VNPAY_AMOUNT_MISMATCH'
                : paid
                  ? 'VNPAY_PAID_TIME_UNVERIFIED'
                  : customerCancelled
                    ? 'VNPAY_CUSTOMER_CANCELLED'
                    : failed
                      ? 'VNPAY_FAILED_CONFIRMED'
                      : 'VNPAY_STATUS_UNKNOWN',
            },
          ],
          { session },
        );
        event = created!;
      }
      if (!event) throw new Error('VNPAY IPN event was not created.');

      const eligible =
        eligibleCandidate &&
        order.status === 'PENDING_PAYMENT' &&
        payment.status !== 'PAID' &&
        order.deadlinePolicyVersion === '008_V1' &&
        payment.deadlinePolicyVersion === '008_V1' &&
        order.paymentDueAt instanceof Date &&
        order.verificationEndsAt instanceof Date &&
        payment.paymentDueAt instanceof Date &&
        payment.verificationEndsAt instanceof Date &&
        order.paymentDueAt.getTime() === payment.paymentDueAt.getTime() &&
        order.verificationEndsAt.getTime() === payment.verificationEndsAt.getTime() &&
        receivedAt.getTime() < payment.paymentDueAt.getTime() &&
        verifiedAt.getTime() < payment.verificationEndsAt.getTime() &&
        ['READY_TO_SUBMIT', 'SUBMITTING', 'PENDING', 'UNKNOWN'].includes(attempt.status);
      if (eligible) {
        const settlement = await applyEligibleReceiptSettlementInSession({
          order,
          payment,
          receiptEvents: [event],
          now: verifiedAt,
          session,
          allowSurplus: false,
        });
        if (settlement.status === 'SETTLED') {
          const saved = await PaymentAttempt.updateOne(
            { _id: attempt._id, version: attempt.version, status: attempt.status },
            {
              $set: {
                status: 'SUCCEEDED_VERIFIED',
                providerTransactionId,
                resolvedAt: verifiedAt,
                resultSource: 'VNPAY_IPN',
                nextStatusCheckAt: null,
                failureCode: null,
              },
              $inc: { version: 1 },
            },
            { session },
          ).exec();
          if (saved.modifiedCount !== 1) throw new Error('VNPAY attempt changed during settlement.');
          return result('00', 'Confirm success');
        }
        await PaymentEvent.updateOne(
          { _id: event._id, claimState: 'UNCLAIMED' },
          {
            $set: { claimState: 'RECONCILIATION', reasonCode: `VNPAY_${settlement.status}` },
          },
          { session },
        ).exec();
      } else if (eligibleCandidate) {
        await PaymentEvent.updateOne(
          { _id: event._id, claimState: 'UNCLAIMED' },
          {
            $set: {
              claimState: 'RECONCILIATION',
              reasonCode:
                receivedAt.getTime() >= (payment.paymentDueAt?.getTime() ?? Number.NEGATIVE_INFINITY)
                  ? 'VNPAY_RECEIVED_AT_OR_AFTER_PAYMENT_DUE'
                  : verifiedAt.getTime() >=
                      (payment.verificationEndsAt?.getTime() ?? Number.NEGATIVE_INFINITY)
                    ? 'VNPAY_VERIFIED_AT_OR_AFTER_VERIFICATION_END'
                    : 'VNPAY_ORDER_OR_PAYMENT_INELIGIBLE',
            },
          },
          { session },
        ).exec();
      }

      const canChange = order.status === 'PENDING_PAYMENT' && !payment.demoOnly;
      if (canChange && paid) {
        if (['UNPAID', 'PENDING', 'FAILED'].includes(payment.status) && payment.status !== 'PENDING') {
          const changed = await Payment.updateOne(
            { _id: payment._id, version: payment.version, status: payment.status },
            {
              $set: { status: 'PENDING' },
              $inc: { version: 1 },
            },
            { session },
          ).exec();
          if (changed.modifiedCount !== 1)
            throw new Error('VNPAY payment state changed during IPN processing.');
        }
        if (
          ['READY_TO_SUBMIT', 'SUBMITTING', 'PENDING', 'UNKNOWN', 'FAILED_CONFIRMED'].includes(attempt.status)
        ) {
          const changed = await PaymentAttempt.updateOne(
            { _id: attempt._id, version: attempt.version, status: attempt.status },
            {
              $set: {
                status: 'UNKNOWN',
                failureCode: mismatch
                  ? 'VNPAY_RECEIPT_RECONCILIATION'
                  : 'VNPAY_SUCCESS_REQUIRES_RECONCILIATION',
                resultSource: 'VNPAY_IPN',
                nextStatusCheckAt: null,
                providerTransactionId,
              },
              $inc: { version: 1 },
            },
            { session },
          ).exec();
          if (changed.modifiedCount !== 1)
            throw new Error('VNPAY attempt state changed during IPN processing.');
        }
      } else if (canChange && failed && !mismatch) {
        if (customerCancelled) {
          const latestAttempt = await PaymentAttempt.findOne({ paymentId: payment._id })
            .sort({ createdAt: -1, _id: -1 })
            .select('_id')
            .session(session)
            .exec();
          if (
            !latestAttempt?._id.equals(attempt._id) ||
            payment.status === 'PAID' ||
            !['SUBMITTING', 'PENDING', 'UNKNOWN'].includes(attempt.status)
          ) {
            return result('00', 'Cancellation recorded');
          }
          const expired = isPaymentExpired(resolveOrderExpiryDeadline(order), verifiedAt);
          await releaseHeldReservations(
            order,
            expired ? null : order.customerId,
            expired ? 'EXPIRED' : 'VNPAY_CUSTOMER_CANCELLED',
            verifiedAt,
            session,
          );
        }
        if (!previousReceipt && ['UNPAID', 'PENDING'].includes(payment.status)) {
          const changed = await Payment.updateOne(
            { _id: payment._id, version: payment.version, status: payment.status },
            {
              $set: { status: 'FAILED' },
              $inc: { version: 1 },
            },
            { session },
          ).exec();
          if (changed.modifiedCount !== 1)
            throw new Error('VNPAY payment state changed during IPN processing.');
        }
        if (
          (customerCancelled || !previousReceipt) &&
          ['READY_TO_SUBMIT', 'SUBMITTING', 'PENDING', 'UNKNOWN'].includes(attempt.status)
        ) {
          const changed = await PaymentAttempt.updateOne(
            { _id: attempt._id, version: attempt.version, status: attempt.status },
            {
              $set: {
                status: 'FAILED_CONFIRMED',
                failureCode: `VNPAY_${value.vnp_ResponseCode}`,
                resultSource: 'VNPAY_IPN',
                resolvedAt: verifiedAt,
                providerTransactionId,
              },
              $inc: { version: 1 },
            },
            { session },
          ).exec();
          if (changed.modifiedCount !== 1)
            throw new Error('VNPAY attempt state changed during IPN processing.');
        }
        if (customerCancelled) return result('00', 'Cancellation recorded');
      } else if (canChange && unknown) {
        if (['UNPAID', 'PENDING', 'FAILED'].includes(payment.status) && payment.status !== 'PENDING') {
          const changed = await Payment.updateOne(
            { _id: payment._id, version: payment.version, status: payment.status },
            {
              $set: { status: 'PENDING' },
              $inc: { version: 1 },
            },
            { session },
          ).exec();
          if (changed.modifiedCount !== 1)
            throw new Error('VNPAY payment state changed during IPN processing.');
        }
        if (['READY_TO_SUBMIT', 'SUBMITTING', 'PENDING', 'UNKNOWN'].includes(attempt.status)) {
          const changed = await PaymentAttempt.updateOne(
            { _id: attempt._id, version: attempt.version, status: attempt.status },
            {
              $set: {
                status: 'UNKNOWN',
                failureCode: 'VNPAY_RESULT_UNVERIFIED',
                resultSource: 'VNPAY_IPN',
                nextStatusCheckAt: new Date(verifiedAt.getTime() + 60_000),
              },
              $inc: { version: 1 },
            },
            { session },
          ).exec();
          if (changed.modifiedCount !== 1)
            throw new Error('VNPAY attempt state changed during IPN processing.');
        }
      }

      if (mismatch) return result('04', 'Invalid amount');
      return result('00', eligible ? 'Confirm success' : 'Received for reconciliation');
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)
      return result('02', 'Already recorded');
    return result('99', 'Service unavailable');
  }
}
