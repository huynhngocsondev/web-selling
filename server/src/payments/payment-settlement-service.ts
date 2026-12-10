import mongoose, { Types } from 'mongoose';
import InventoryReservation from '../models/InventoryReservation.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import PaymentReconciliation from '../models/PaymentReconciliation.js';
import RefundCase from '../models/RefundCase.js';
import { releaseHeldReservations } from '../orders/order-reservation-release.js';
import { orderConflict } from '../orders/order-errors.js';
import { evaluateBankReceiptMatch } from './payment-matching-service.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;

export interface SettleVerifiedReceiptInput {
  orderId: string;
  eventId: string;
  configuredAccountScope: string;
  now: Date;
}

export type SettleVerifiedReceiptResult =
  | { status: 'SETTLED' | 'ALREADY_SETTLED'; orderId: string }
  | { status: 'RECONCILIATION_REQUIRED'; orderId: string; reason: string }
  | { status: 'NOT_IMPLEMENTED' };

export async function settleVerifiedReceipt(
  input: SettleVerifiedReceiptInput,
): Promise<SettleVerifiedReceiptResult> {
  if (
    !Types.ObjectId.isValid(input.orderId) ||
    !Types.ObjectId.isValid(input.eventId) ||
    !input.configuredAccountScope.trim() ||
    !Number.isFinite(input.now.getTime())
  ) {
    throw new TypeError(
      'Payment settlement requires valid TEST_ONLY/verified event identities and server time.',
    );
  }
  try {
    return await mongoose.connection.transaction(async (session) => {
      const order = await Order.findById(input.orderId).session(session).exec();
      const event = await PaymentEvent.findById(input.eventId).session(session).exec();
      if (!order || !event || event.eventKind !== 'VERIFIED_RECEIPT') {
        return { status: 'RECONCILIATION_REQUIRED', orderId: input.orderId, reason: 'RECEIPT_UNAVAILABLE' };
      }
      const payment = await Payment.findOne({ orderId: order._id }).session(session).exec();
      if (!payment) return markReconciliation(event, order._id, 'PAYMENT_UNAVAILABLE', session);
      if (order.demoOnly || payment.demoOnly || event.demoOnly) {
        return { status: 'RECONCILIATION_REQUIRED', orderId: String(order._id), reason: 'DEMO_ONLY_FIXTURE' };
      }

      const hasLocalIdentity =
        payment.method === 'LOCAL_SIMULATOR' ||
        payment.providerId === 'LOCAL_SIMULATOR' ||
        order.simulationProviderId === 'LOCAL_SIMULATOR' ||
        event.provider === 'LOCAL_SIMULATOR';
      const hasCoherentLocalIdentity =
        payment.method === 'LOCAL_SIMULATOR' &&
        payment.providerId === 'LOCAL_SIMULATOR' &&
        order.simulationProviderId === 'LOCAL_SIMULATOR' &&
        event.provider === 'LOCAL_SIMULATOR';
      if (hasLocalIdentity && !hasCoherentLocalIdentity) {
        return markReconciliation(event, order._id, 'SIMULATOR_PROVIDER_ID_MISMATCH', session);
      }
      if (payment.method === 'ADMIN_DEMO_FIXTURE') {
        return { status: 'RECONCILIATION_REQUIRED', orderId: String(order._id), reason: 'DEMO_ONLY_FIXTURE' };
      }
      if (
        event.claimState === 'CLAIMED' &&
        String(event.claimedOrderId) === String(order._id) &&
        payment.status === 'PAID' &&
        order.status === 'CONFIRMED'
      ) {
        return { status: 'ALREADY_SETTLED', orderId: String(order._id) };
      }
      if (payment.method === 'COD')
        return markReconciliation(event, order._id, 'COD_NOT_ONLINE_PAYMENT', session);
      if (
        payment.method === 'VNPAY' &&
        (event.provider !== 'VNPAY' ||
          event.source !== 'VNPAY_IPN' ||
          event.paidTimeProvenance !== 'SERVER_IPN_RECEIVED')
      ) {
        return markReconciliation(event, order._id, 'VNPAY_PROVIDER_EVIDENCE_REQUIRED', session);
      }
      if (event.claimState !== 'UNCLAIMED') {
        return {
          status: 'RECONCILIATION_REQUIRED',
          orderId: String(order._id),
          reason: event.reasonCode ?? 'RECEIPT_ALREADY_CLAIMED',
        };
      }

      if (order.status === 'CANCELLED' || order.status !== 'PENDING_PAYMENT') {
        return markReconciliation(event, order._id, 'ORDER_TERMINAL', session);
      }

      if (
        order.deadlinePolicyVersion !== '008_V1' ||
        payment.deadlinePolicyVersion !== '008_V1' ||
        !order.paymentDueAt ||
        !order.verificationEndsAt ||
        !payment.paymentDueAt ||
        !payment.verificationEndsAt ||
        payment.paymentDueAt.getTime() !== order.paymentDueAt.getTime() ||
        payment.verificationEndsAt.getTime() !== order.verificationEndsAt.getTime() ||
        payment.amountDueVnd !== order.totalVnd
      ) {
        return markReconciliation(event, order._id, 'PAYMENT_ORDER_DATA_MISMATCH', session);
      }

      if (input.now.getTime() >= order.verificationEndsAt.getTime()) {
        await releaseHeldReservations(order, null, 'EXPIRED', input.now, session);
        await Payment.updateOne(
          { _id: payment._id, version: payment.version },
          {
            $set: { status: 'EXPIRED' },
            $inc: { version: 1 },
          },
          { session, runValidators: true },
        ).exec();
        return markReconciliation(event, order._id, 'VERIFICATION_WINDOW_EXPIRED', session);
      }

      if (payment.method === 'LOCAL_SIMULATOR') {
        const localReceiptMatches =
          event.provider === 'LOCAL_SIMULATOR' &&
          event.eventKind === 'VERIFIED_RECEIPT' &&
          event.providerAccountScope === 'LOCAL_SIMULATOR' &&
          event.receivingAccountScope === 'LOCAL_SIMULATOR' &&
          event.source === 'LOCAL_SIMULATOR' &&
          Boolean(event.providerEventId) &&
          Boolean(event.providerTransactionId) &&
          String(event.paymentId) === String(payment._id) &&
          String(event.orderId) === String(order._id) &&
          Boolean(event.paymentAttemptId) &&
          event.orderMemo === order.orderCode &&
          event.currency === 'VND' &&
          event.amountVnd === payment.amountDueVnd &&
          event.receivedAt instanceof Date &&
          event.receivedAt.getTime() < order.paymentDueAt.getTime() &&
          event.verifiedAt instanceof Date &&
          event.verifiedAt.getTime() < order.verificationEndsAt.getTime() &&
          event.claimState === 'UNCLAIMED';
        if (!localReceiptMatches)
          return markReconciliation(event, order._id, 'SIMULATOR_RECEIPT_INELIGIBLE', session);
        if (
          payment.verifiedReceivedAmountVnd !== 0n ||
          !['UNPAID', 'PENDING', 'FAILED'].includes(payment.status)
        ) {
          return markReconciliation(event, order._id, 'PAYMENT_NOT_ELIGIBLE', session);
        }
        const attempt = await PaymentAttempt.findOne({
          _id: event.paymentAttemptId,
          paymentId: payment._id,
          orderId: order._id,
        })
          .session(session)
          .exec();
        if (!attempt || attempt.method !== 'LOCAL_SIMULATOR' || attempt.providerId !== 'LOCAL_SIMULATOR') {
          return markReconciliation(event, order._id, 'SIMULATOR_ATTEMPT_MISMATCH', session);
        }
        const outcome = await applyEligibleReceiptSettlementInSession({
          order,
          payment,
          receiptEvents: [event],
          now: input.now,
          session,
          allowSurplus: false,
        });
        if (outcome.status === 'SETTLED' || outcome.status === 'SURPLUS_REFUND_REQUIRED') {
          const attemptUpdate = await PaymentAttempt.updateOne(
            {
              _id: attempt._id,
              status: { $in: ['PENDING', 'UNKNOWN'] },
              version: attempt.version,
            },
            {
              $set: {
                status: 'SUCCEEDED_VERIFIED',
                resolvedAt: input.now,
                resultSource: 'LOCAL_SIMULATOR',
                failureCode: null,
              },
              $inc: { version: 1 },
            },
            { session, runValidators: true },
          ).exec();
          if (attemptUpdate.modifiedCount !== 1)
            throw orderConflict(
              'PAYMENT_ATTEMPT_STATE_CHANGED',
              'Lần thử mô phỏng đã thay đổi trong lúc xác nhận.',
            );
          return { status: 'SETTLED', orderId: String(order._id) };
        }
        return markReconciliation(event, order._id, outcome.status, session);
      }

      const otherReceipts = await PaymentEvent.find({
        eventKind: 'VERIFIED_RECEIPT',
        orderMemo: order.orderCode,
      })
        .session(session)
        .exec();
      const receiptCandidates = otherReceipts.some((candidate) => String(candidate._id) === String(event._id))
        ? otherReceipts
        : [event];
      const match = evaluateBankReceiptMatch(
        {
          orderId: String(order._id),
          orderCode: order.orderCode,
          method: payment.method,
          status: order.status,
          amountDueVnd: order.totalVnd,
          paymentDueAt: order.paymentDueAt,
          verificationEndsAt: order.verificationEndsAt,
        },
        receiptCandidates.map((receipt) => ({
          eventId: String(receipt._id),
          eventKind: receipt.eventKind,
          providerAccountScope: receipt.providerAccountScope ?? null,
          receivingAccountScope: receipt.receivingAccountScope ?? null,
          providerTransactionId: receipt.providerTransactionId ?? null,
          orderMemo: receipt.orderMemo ?? null,
          amountVnd: receipt.amountVnd ?? null,
          currency: receipt.currency ?? null,
          receivedAt: receipt.receivedAt ?? null,
          verifiedAt: receipt.verifiedAt ?? null,
          claimState: receipt.claimState,
          claimedOrderId: receipt.claimedOrderId ? String(receipt.claimedOrderId) : null,
        })),
        input.configuredAccountScope,
      );

      if (
        match.status !== 'ELIGIBLE_SINGLE_MATCH' ||
        match.receiptEventId !== String(event._id) ||
        payment.method !== 'BANK_TRANSFER'
      ) {
        const reason =
          match.status === 'RECONCILIATION'
            ? match.reason
            : payment.method !== 'BANK_TRANSFER'
              ? 'PROVIDER_MATCH_REQUIRED'
              : 'RECEIPT_CANDIDATE_MISMATCH';
        return markReconciliation(event, order._id, reason, session);
      }
      if (
        payment.verifiedReceivedAmountVnd !== 0n ||
        !['UNPAID', 'PENDING', 'FAILED'].includes(payment.status)
      ) {
        return markReconciliation(event, order._id, 'PAYMENT_NOT_ELIGIBLE', session);
      }

      const outcome = await applyEligibleReceiptSettlementInSession({
        order,
        payment,
        receiptEvents: [event],
        now: input.now,
        session,
        allowSurplus: false,
      });
      if (outcome.status === 'SETTLED' || outcome.status === 'SURPLUS_REFUND_REQUIRED') {
        return { status: 'SETTLED', orderId: String(order._id) };
      }
      return markReconciliation(event, order._id, outcome.status, session);
    });
  } catch (error) {
    const order = await Order.findById(input.orderId).lean().exec();
    const payment = await Payment.findOne({ orderId: input.orderId }).lean().exec();
    const event = await PaymentEvent.findById(input.eventId).lean().exec();
    if (
      order?.status === 'CONFIRMED' &&
      payment?.status === 'PAID' &&
      event?.claimState === 'CLAIMED' &&
      String(event.claimedOrderId) === String(order._id)
    ) {
      return { status: 'ALREADY_SETTLED', orderId: String(order._id) };
    }
    if (order?.status === 'CANCELLED') {
      await PaymentEvent.updateOne(
        { _id: input.eventId, claimState: 'UNCLAIMED' },
        {
          $set: { claimState: 'RECONCILIATION', reasonCode: 'ORDER_TERMINAL' },
        },
      ).exec();
      return { status: 'RECONCILIATION_REQUIRED', orderId: String(order._id), reason: 'ORDER_TERMINAL' };
    }
    throw error;
  }
}

export interface ApplyReceiptSetInSessionInput {
  order: InstanceType<typeof Order>;
  payment: InstanceType<typeof Payment>;
  receiptEvents: Array<InstanceType<typeof PaymentEvent>>;
  now: Date;
  session: mongoose.ClientSession;
  allowSurplus: boolean;
  adminId?: Types.ObjectId;
  existingReconciliation?: InstanceType<typeof PaymentReconciliation>;
}

export type ApplyReceiptSetInSessionResult =
  | {
      status: 'SETTLED' | 'SURPLUS_REFUND_REQUIRED';
      totalVnd: bigint;
      surplusVnd: bigint;
      reconciliationId?: Types.ObjectId;
      refundCaseId?: Types.ObjectId;
    }
  | {
      status: 'UNDERPAID' | 'SURPLUS_NOT_ALLOWED' | 'RECEIPT_SET_INELIGIBLE' | 'RESERVATION_MISMATCH';
      totalVnd: bigint;
      surplusVnd: bigint;
    };

/** Shared transaction-owned settlement participant for automatic matching and ADMIN PD-05. */
export async function applyEligibleReceiptSettlementInSession(
  input: ApplyReceiptSetInSessionInput,
): Promise<ApplyReceiptSetInSessionResult> {
  const { order, payment, receiptEvents, now, session, allowSurplus, adminId, existingReconciliation } =
    input;
  const providerTimingPolicyAllowed =
    payment.method === 'VNPAY'
      ? receiptEvents.every(
          (event) =>
            event.provider === 'VNPAY' &&
            event.source === 'VNPAY_IPN' &&
            event.paidTimeProvenance === 'SERVER_IPN_RECEIVED',
        )
      : true;
  if (
    receiptEvents.length === 0 ||
    new Set(receiptEvents.map((event) => String(event._id))).size !== receiptEvents.length ||
    order.status !== 'PENDING_PAYMENT' ||
    payment.orderId.toString() !== order._id.toString() ||
    payment.method === 'COD' ||
    !payment.paymentDueAt ||
    !payment.verificationEndsAt ||
    !providerTimingPolicyAllowed ||
    now.getTime() >= payment.verificationEndsAt.getTime() ||
    payment.amountDueVnd !== order.totalVnd
  ) {
    return { status: 'RECEIPT_SET_INELIGIBLE', totalVnd: 0n, surplusVnd: 0n };
  }
  let totalVnd = 0n;
  for (const event of receiptEvents) {
    const previouslyClaimedByThisOpenCase = Boolean(
      adminId &&
      existingReconciliation &&
      event.claimState === 'CLAIMED' &&
      String(event.claimedOrderId) === String(order._id) &&
      String(event.reconciliationId) === String(existingReconciliation._id),
    );
    if (
      event.eventKind !== 'VERIFIED_RECEIPT' ||
      event.claimState !== 'UNCLAIMED' ||
      event.orderMemo !== order.orderCode ||
      event.currency !== 'VND' ||
      typeof event.amountVnd !== 'bigint' ||
      event.amountVnd <= 0n ||
      !(event.receivedAt instanceof Date) ||
      event.receivedAt.getTime() >= payment.paymentDueAt.getTime() ||
      !(event.verifiedAt instanceof Date) ||
      event.verifiedAt.getTime() >= payment.verificationEndsAt.getTime()
    ) {
      if (
        !previouslyClaimedByThisOpenCase ||
        event.eventKind !== 'VERIFIED_RECEIPT' ||
        event.orderMemo !== order.orderCode ||
        event.currency !== 'VND' ||
        typeof event.amountVnd !== 'bigint' ||
        event.amountVnd <= 0n ||
        !(event.receivedAt instanceof Date) ||
        event.receivedAt.getTime() >= payment.paymentDueAt.getTime() ||
        !(event.verifiedAt instanceof Date) ||
        event.verifiedAt.getTime() >= payment.verificationEndsAt.getTime()
      ) {
        return { status: 'RECEIPT_SET_INELIGIBLE', totalVnd, surplusVnd: 0n };
      }
    }
    totalVnd += event.amountVnd;
    if (totalVnd > MAX_INT64)
      throw orderConflict('RECONCILIATION_AMOUNT_OVERFLOW', 'Tổng receipt vượt giới hạn VND được hỗ trợ.');
  }
  if (totalVnd < payment.amountDueVnd) return { status: 'UNDERPAID', totalVnd, surplusVnd: 0n };
  const surplusVnd = totalVnd - payment.amountDueVnd;
  if (surplusVnd > 0n && !allowSurplus) return { status: 'SURPLUS_NOT_ALLOWED', totalVnd, surplusVnd };
  if (
    (!adminId && payment.verifiedReceivedAmountVnd !== 0n) ||
    !['UNPAID', 'PENDING', 'FAILED'].includes(payment.status)
  ) {
    return { status: 'RECEIPT_SET_INELIGIBLE', totalVnd, surplusVnd };
  }

  const reservations = await InventoryReservation.find({ orderId: order._id }).session(session).exec();
  if (!reservationSetMatches(order, reservations))
    return { status: 'RESERVATION_MISMATCH', totalVnd, surplusVnd };
  const reconciliationId = adminId ? (existingReconciliation?._id ?? new Types.ObjectId()) : undefined;
  const orderUpdate = await Order.updateOne(
    { _id: order._id, status: 'PENDING_PAYMENT', version: order.version },
    {
      $set: { status: 'CONFIRMED', updatedAt: now },
      $push: {
        statusHistory: {
          status: 'CONFIRMED',
          at: now,
          actorId: adminId ?? null,
          reason: adminId ? 'ADMIN_PAYMENT_RECONCILIATION' : 'PAYMENT_SETTLED',
        },
      },
      $inc: { version: 1 },
    },
    { session, runValidators: true },
  ).exec();
  if (orderUpdate.modifiedCount !== 1)
    throw orderConflict('ORDER_STATE_CHANGED', 'Đơn hàng đã thay đổi trong lúc xác nhận receipt.');
  for (const reservation of reservations) {
    const updated = await InventoryReservation.updateOne(
      {
        _id: reservation._id,
        orderId: order._id,
        status: 'HELD',
        orderItemId: reservation.orderItemId,
        variantId: reservation.variantId,
        quantity: reservation.quantity,
      },
      { $set: { status: 'ALLOCATED' } },
      { session, runValidators: true },
    ).exec();
    if (updated.modifiedCount !== 1)
      throw orderConflict('ORDER_STATE_CHANGED', 'Giữ hàng đã thay đổi trong lúc xác nhận thanh toán.');
  }
  const paymentUpdate = await Payment.updateOne(
    { _id: payment._id, version: payment.version, status: payment.status },
    {
      $set: { status: 'PAID', verifiedReceivedAmountVnd: totalVnd, settlementTiming: 'ON_TIME' },
      $inc: { version: 1 },
    },
    { session, runValidators: true },
  ).exec();
  if (paymentUpdate.modifiedCount !== 1)
    throw orderConflict('PAYMENT_STATE_CHANGED', 'Payment đã thay đổi trong lúc xác nhận receipt.');

  if (adminId && reconciliationId) {
    if (existingReconciliation) {
      const caseUpdate = await PaymentReconciliation.updateOne(
        {
          _id: reconciliationId,
          status: 'OPEN',
          version: existingReconciliation.version,
        },
        {
          $set: {
            receiptEventIds: receiptEvents.map((event) => event._id),
            amountDueVnd: payment.amountDueVnd,
            verifiedReceiptTotalVnd: totalVnd,
            surplusVnd,
            status: surplusVnd > 0n ? 'SURPLUS_REFUND_REQUIRED' : 'CONFIRMED_PAID',
            resolvedBy: adminId,
            resolvedAt: now,
            expectedOrderVersion: order.version,
          },
          $inc: { version: 1 },
        },
        { session, runValidators: true },
      ).exec();
      if (caseUpdate.modifiedCount !== 1)
        throw orderConflict('RECONCILIATION_VERSION_CONFLICT', 'Hồ sơ đối soát đã được xử lý.');
    } else {
      await PaymentReconciliation.create(
        [
          {
            _id: reconciliationId,
            orderId: order._id,
            paymentId: payment._id,
            receiptEventIds: receiptEvents.map((event) => event._id),
            amountDueVnd: payment.amountDueVnd,
            verifiedReceiptTotalVnd: totalVnd,
            surplusVnd,
            status: surplusVnd > 0n ? 'SURPLUS_REFUND_REQUIRED' : 'CONFIRMED_PAID',
            createdBy: adminId,
            resolvedBy: adminId,
            resolvedAt: now,
            expectedOrderVersion: order.version,
            eventIds: [],
            version: 0,
          },
        ],
        { session, ordered: true },
      );
    }
  }
  let refundCaseId: Types.ObjectId | undefined;
  if (adminId && surplusVnd > 0n && reconciliationId) {
    refundCaseId = new Types.ObjectId();
    await RefundCase.create(
      [
        {
          _id: refundCaseId,
          orderId: order._id,
          paymentId: payment._id,
          receiptEventIds: receiptEvents.map((event) => event._id),
          reconciliationId,
          targetAmountVnd: surplusVnd,
          amountRefundedVnd: 0n,
          reason: 'PD05_SURPLUS',
          status: 'PENDING_REVIEW',
          createdBy: adminId,
          eventIds: [],
          version: 0,
        },
      ],
      { session, ordered: true },
    );
  }
  for (const event of receiptEvents) {
    const claimFilter = previouslyClaimedFilter(event, order._id, existingReconciliation?._id);
    const updated = await PaymentEvent.updateOne(
      { _id: event._id, ...claimFilter },
      {
        $set: {
          claimState: 'CLAIMED',
          claimedOrderId: order._id,
          reconciliationId: reconciliationId ?? null,
          reasonCode: null,
        },
      },
      { session, runValidators: true },
    ).exec();
    if (updated.modifiedCount !== 1)
      throw orderConflict('RECEIPT_ALREADY_CLAIMED', 'Receipt đã được gắn vào một đơn khác.');
  }
  return {
    status: surplusVnd > 0n ? 'SURPLUS_REFUND_REQUIRED' : 'SETTLED',
    totalVnd,
    surplusVnd,
    ...(reconciliationId ? { reconciliationId } : {}),
    ...(refundCaseId ? { refundCaseId } : {}),
  };
}

function previouslyClaimedFilter(
  event: InstanceType<typeof PaymentEvent>,
  orderId: Types.ObjectId,
  reconciliationId?: Types.ObjectId,
): Record<string, unknown> {
  if (
    reconciliationId &&
    event.claimState === 'CLAIMED' &&
    String(event.claimedOrderId) === String(orderId) &&
    String(event.reconciliationId) === String(reconciliationId)
  ) {
    return { claimState: 'CLAIMED', claimedOrderId: orderId, reconciliationId };
  }
  return { claimState: 'UNCLAIMED' };
}

async function markReconciliation(
  event: InstanceType<typeof PaymentEvent>,
  orderId: Types.ObjectId,
  reason: string,
  session: mongoose.ClientSession,
): Promise<SettleVerifiedReceiptResult> {
  if (event.claimState === 'UNCLAIMED') {
    await PaymentEvent.updateOne(
      { _id: event._id, claimState: 'UNCLAIMED' },
      {
        $set: { claimState: 'RECONCILIATION', reasonCode: reason },
      },
      { session, runValidators: true },
    ).exec();
  }
  return { status: 'RECONCILIATION_REQUIRED', orderId: String(orderId), reason };
}

function reservationSetMatches(
  order: InstanceType<typeof Order>,
  reservations: Array<InstanceType<typeof InventoryReservation>>,
): boolean {
  if (reservations.length !== order.items.length) return false;
  const byItem = new Map(reservations.map((reservation) => [String(reservation.orderItemId), reservation]));
  return order.items.every((item) => {
    const reservation = byItem.get(String(item._id));
    return Boolean(
      reservation &&
      reservation.status === 'HELD' &&
      String(reservation.variantId) === String(item.variantId) &&
      reservation.quantity === item.quantity,
    );
  });
}
