import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { config } from '../config.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import { orderConflict, orderInvalid, orderNotFound, orderUnavailable } from '../orders/order-errors.js';
import { ingestVerifiedPaymentEvent } from './payment-event-service.js';
import { settleVerifiedReceipt } from './payment-settlement-service.js';

const SIMULATOR_ACCOUNT_SCOPE = 'LOCAL_SIMULATOR';
const SCENARIOS = new Set([
  'SUCCESS',
  'FAILURE',
  'PENDING',
  'TIMEOUT_UNKNOWN',
  'DELAYED_CALLBACK',
  'DUPLICATE_CALLBACK',
  'LATE_RECEIPT',
  'QUERY',
]);

export interface LocalPaymentSimulatorActionInput {
  customerId: string;
  orderId: string;
  body: unknown;
  now?: Date;
}

export interface LocalPaymentSimulatorActionResult {
  status: string;
  eventId: string | null;
  duplicate: boolean;
}

export async function executeLocalPaymentSimulatorAction(
  input: LocalPaymentSimulatorActionInput,
): Promise<LocalPaymentSimulatorActionResult> {
  if (
    !config.localPaymentSimulatorEnabled ||
    !['LOCAL_DEMO', 'TEST_ONLY'].includes(config.localPaymentSimulatorMode)
  ) {
    throw orderUnavailable('Simulator thanh toán chưa được bật cho môi trường cục bộ này.');
  }
  if (
    !Types.ObjectId.isValid(input.customerId) ||
    !Types.ObjectId.isValid(input.orderId) ||
    !input.body ||
    typeof input.body !== 'object' ||
    Array.isArray(input.body)
  )
    throw orderInvalid();
  const body = input.body as Record<string, unknown>;
  if (Object.keys(body).some((key) => !['scenario', 'idempotencyKey'].includes(key))) {
    throw orderInvalid('Chỉ gửi kịch bản mô phỏng và mã yêu cầu duy nhất.');
  }
  if (typeof body.scenario !== 'string' || !SCENARIOS.has(body.scenario))
    throw orderInvalid('Kịch bản mô phỏng không hợp lệ.');
  if (
    typeof body.idempotencyKey !== 'string' ||
    body.idempotencyKey.length < 8 ||
    body.idempotencyKey.length > 128 ||
    !/^[A-Za-z0-9._:-]+$/.test(body.idempotencyKey)
  )
    throw orderInvalid('Mã yêu cầu mô phỏng không hợp lệ.');
  const now = input.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw orderInvalid('Thời điểm yêu cầu không hợp lệ.');

  const order = await Order.findOne({ _id: input.orderId, customerId: input.customerId }).exec();
  if (!order) throw orderNotFound();
  const payment = await Payment.findOne({ orderId: order._id, customerId: input.customerId }).exec();
  if (!payment) throw orderNotFound();
  if (
    order.simulationProviderId !== 'LOCAL_SIMULATOR' ||
    payment.method !== 'LOCAL_SIMULATOR' ||
    payment.providerId !== 'LOCAL_SIMULATOR'
  ) {
    throw orderConflict(
      'SIMULATOR_PROVIDER_MISMATCH',
      'Đơn hàng này không thuộc phương thức thanh toán mô phỏng.',
    );
  }
  const attempt = await PaymentAttempt.findOne({
    orderId: order._id,
    paymentId: payment._id,
    method: 'LOCAL_SIMULATOR',
    providerId: 'LOCAL_SIMULATOR',
  })
    .sort({ createdAt: -1, _id: -1 })
    .exec();
  if (!attempt)
    throw orderConflict('SIMULATOR_ATTEMPT_UNAVAILABLE', 'Không tìm thấy lần thử mô phỏng của đơn hàng.');

  const scenario = body.scenario;
  const receiptScenario = ['SUCCESS', 'DELAYED_CALLBACK', 'LATE_RECEIPT'].includes(scenario);
  if (scenario === 'QUERY') {
    const latestEvent = await PaymentEvent.findOne({
      provider: 'LOCAL_SIMULATOR',
      paymentAttemptId: attempt._id,
    })
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec();
    return {
      status: latestEvent?.statusAfter ?? attempt.status,
      eventId: latestEvent ? String(latestEvent._id) : null,
      duplicate: false,
    };
  }
  if (order.status !== 'PENDING_PAYMENT' && !receiptScenario && scenario !== 'DUPLICATE_CALLBACK') {
    throw orderConflict(
      'SIMULATOR_ORDER_NOT_PENDING',
      'Chỉ đơn đang chờ thanh toán mới nhận kịch bản mô phỏng mới.',
    );
  }
  if (scenario === 'DUPLICATE_CALLBACK') {
    const receipt = await PaymentEvent.findOne({
      provider: 'LOCAL_SIMULATOR',
      paymentId: payment._id,
      paymentAttemptId: attempt._id,
      eventKind: 'VERIFIED_RECEIPT',
    })
      .sort({ createdAt: -1, _id: -1 })
      .exec();
    if (!receipt)
      throw orderConflict('SIMULATOR_RECEIPT_UNAVAILABLE', 'Chưa có khoản nhận mô phỏng để gửi lặp.');
    await settleVerifiedReceipt({
      orderId: String(order._id),
      eventId: String(receipt._id),
      configuredAccountScope: SIMULATOR_ACCOUNT_SCOPE,
      now,
    });
    return { status: receipt.statusAfter ?? payment.status, eventId: String(receipt._id), duplicate: true };
  }

  if (
    !order.paymentDueAt ||
    !order.verificationEndsAt ||
    (!receiptScenario && now.getTime() >= order.verificationEndsAt.getTime())
  ) {
    throw orderConflict(
      'SIMULATOR_VERIFICATION_WINDOW_CLOSED',
      'Thời gian mô phỏng của đơn hàng đã kết thúc.',
    );
  }
  const eventKind = receiptScenario ? 'VERIFIED_RECEIPT' : 'ATTEMPT_STATUS_TRANSITION';
  const eventKey = `${body.idempotencyKey}:${scenario}`;
  if (eventKey.length > 160) throw orderInvalid('Mã yêu cầu mô phỏng quá dài.');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        provider: 'LOCAL_SIMULATOR',
        orderId: String(order._id),
        paymentId: String(payment._id),
        attemptId: String(attempt._id),
        scenario,
        eventKey,
      }),
    )
    .digest('hex');
  const receivedAt =
    scenario === 'LATE_RECEIPT' ? order.paymentDueAt : (attempt.submittedAt ?? attempt.createdAt);
  const ingest = await ingestVerifiedPaymentEvent({
    provider: 'LOCAL_SIMULATOR',
    providerAccountScope: SIMULATOR_ACCOUNT_SCOPE,
    providerEventId: eventKey,
    ...(receiptScenario ? { providerTransactionId: eventKey } : {}),
    eventKind,
    paymentId: String(payment._id),
    orderId: String(order._id),
    paymentAttemptId: String(attempt._id),
    source: 'LOCAL_SIMULATOR',
    receivingAccountScope: SIMULATOR_ACCOUNT_SCOPE,
    orderMemo: order.orderCode,
    ...(receiptScenario
      ? { amountVnd: payment.amountDueVnd, currency: 'VND', receivedAt, verifiedAt: now }
      : {}),
    notificationReceivedAt: now,
    authenticated: true,
    payloadFingerprint: fingerprint,
  });
  const event = await PaymentEvent.findById(ingest.eventId).exec();
  if (!event) throw orderUnavailable('Không thể tải sự kiện mô phỏng đã lưu.');
  if (ingest.duplicate && event.processingStatus === 'PROCESSED') {
    return { status: event.statusAfter ?? attempt.status, eventId: String(event._id), duplicate: true };
  }
  if (ingest.duplicate && event.claimState !== 'UNCLAIMED') {
    return {
      status: event.statusAfter ?? 'RECONCILIATION_REQUIRED',
      eventId: String(event._id),
      duplicate: true,
    };
  }

  if (receiptScenario) {
    const result = await settleVerifiedReceipt({
      orderId: String(order._id),
      eventId: String(event._id),
      configuredAccountScope: SIMULATOR_ACCOUNT_SCOPE,
      now,
    });
    const status =
      result.status === 'SETTLED' || result.status === 'ALREADY_SETTLED'
        ? 'SUCCEEDED_VERIFIED'
        : 'RECONCILIATION_REQUIRED';
    await PaymentEvent.updateOne(
      { _id: event._id, processingStatus: 'PENDING' },
      {
        $set: {
          processingStatus: 'PROCESSED',
          processedAt: now,
          statusBefore: attempt.status,
          statusAfter: status,
        },
      },
    ).exec();
    return { status, eventId: String(event._id), duplicate: ingest.duplicate };
  }

  const transition =
    scenario === 'FAILURE'
      ? { attemptStatus: 'FAILED_CONFIRMED', paymentStatus: 'FAILED', failureCode: 'SIMULATED_FAILURE' }
      : scenario === 'PENDING'
        ? { attemptStatus: 'PENDING', paymentStatus: 'PENDING', failureCode: null }
        : { attemptStatus: 'UNKNOWN', paymentStatus: 'PENDING', failureCode: 'SIMULATED_UNKNOWN' };
  await mongoose.connection.transaction(async (session) => {
    const currentOrder = await Order.findOne({ _id: order._id, customerId: input.customerId })
      .session(session)
      .exec();
    const currentPayment = await Payment.findById(payment._id).session(session).exec();
    const currentAttempt = await PaymentAttempt.findById(attempt._id).session(session).exec();
    const currentEvent = await PaymentEvent.findById(event._id).session(session).exec();
    if (
      !currentOrder ||
      !currentPayment ||
      !currentAttempt ||
      !currentEvent ||
      currentOrder.simulationProviderId !== 'LOCAL_SIMULATOR' ||
      currentPayment.providerId !== 'LOCAL_SIMULATOR' ||
      currentAttempt.providerId !== 'LOCAL_SIMULATOR' ||
      currentEvent.provider !== 'LOCAL_SIMULATOR' ||
      currentOrder.status !== 'PENDING_PAYMENT' ||
      !['PENDING', 'UNKNOWN'].includes(currentAttempt.status)
    ) {
      throw orderConflict('SIMULATOR_STATE_CHANGED', 'Trạng thái đơn hoặc lần thử đã thay đổi.');
    }
    const attemptUpdate = await PaymentAttempt.updateOne(
      {
        _id: currentAttempt._id,
        version: currentAttempt.version,
        status: currentAttempt.status,
      },
      {
        $set: {
          status: transition.attemptStatus,
          failureCode: transition.failureCode,
          resultSource: 'LOCAL_SIMULATOR',
          ...(scenario === 'FAILURE' ? { resolvedAt: now } : {}),
        },
        $inc: { version: 1 },
      },
      { session, runValidators: true },
    ).exec();
    if (attemptUpdate.modifiedCount !== 1)
      throw orderConflict('SIMULATOR_STATE_CHANGED', 'Lần thử mô phỏng đã thay đổi.');
    const paymentUpdate = await Payment.updateOne(
      {
        _id: currentPayment._id,
        version: currentPayment.version,
        status: currentPayment.status,
      },
      { $set: { status: transition.paymentStatus }, $inc: { version: 1 } },
      { session, runValidators: true },
    ).exec();
    if (paymentUpdate.modifiedCount !== 1)
      throw orderConflict('SIMULATOR_STATE_CHANGED', 'Thanh toán mô phỏng đã thay đổi.');
    await PaymentEvent.updateOne(
      { _id: currentEvent._id, processingStatus: 'PENDING' },
      {
        $set: {
          processingStatus: 'PROCESSED',
          processedAt: now,
          statusBefore: currentAttempt.status,
          statusAfter: transition.attemptStatus,
        },
      },
      { session },
    ).exec();
  });
  return { status: transition.attemptStatus, eventId: String(event._id), duplicate: ingest.duplicate };
}
