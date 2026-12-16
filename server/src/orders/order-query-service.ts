import { Types } from 'mongoose';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Variant from '../models/Variant.js';
import InventoryReservation from '../models/InventoryReservation.js';
import InventoryIssue from '../models/InventoryIssue.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import PaymentReconciliation from '../models/PaymentReconciliation.js';
import RefundCase from '../models/RefundCase.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import CustomerReturnRequest, { ACTIVE_RETURN_REQUEST_STATUSES } from '../models/CustomerReturnRequest.js';
import { ORDER_STATUSES, type OrderStatus } from './order-validation.js';
import { orderInvalid, orderNotFound } from './order-errors.js';
import { expireDueOrdersForOwner, expirePendingOrder } from './order-expiry-service.js';
import { clampPage, diacriticInsensitiveRegex, parseDateRange } from '../search-query.js';
import { buildAdminOrderFinancialSummary, summarizeRefundRecords } from './order-financial-summary.js';
import { currentOrderItemImageUrl } from './order-item-image.js';

interface OrderListQuery {
  page?: unknown;
  limit?: unknown;
  status?: unknown;
  search?: unknown;
  q?: unknown;
  from?: unknown;
  to?: unknown;
}

function parsePositiveQuery(value: unknown, fallback: number, maximum: number, label: string): number {
  if (value === undefined) return fallback;
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) throw orderInvalid(`${label} không hợp lệ.`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed > maximum)
    throw orderInvalid(`${label} vượt giới hạn cho phép.`);
  return parsed;
}

function parseStatus(value: unknown): OrderStatus | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !ORDER_STATUSES.includes(value as OrderStatus))
    throw orderInvalid('Trạng thái đơn hàng không hợp lệ.');
  return value as OrderStatus;
}

function parseSearch(value: unknown): RegExp | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length > 80)
    throw orderInvalid('Từ khóa tìm kiếm không hợp lệ.');
  return diacriticInsensitiveRegex(value.trim());
}

function safeVnd(value: unknown): string | null {
  if (typeof value === 'bigint' && value >= 0n) return value.toString();
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (
    (typeof value === 'string' ||
      (typeof value === 'object' && value !== null && typeof value.toString === 'function')) &&
    /^(0|[1-9]\d*)$/u.test(String(value))
  )
    return String(value);
  return null;
}

function isValidIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
  );
}

function isSerializablePaymentSummary(
  value: Awaited<ReturnType<typeof orderDto>>['paymentSummary'],
): boolean {
  const paymentStatuses = ['UNPAID', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED'];
  const methods = ['BANK_TRANSFER', 'LOCAL_SIMULATOR', 'ADMIN_DEMO_FIXTURE', 'COD', 'VNPAY'];
  const attemptStatuses = [
    'READY_TO_SUBMIT',
    'SUBMITTING',
    'PENDING',
    'UNKNOWN',
    'FAILED_CONFIRMED',
    'SUCCEEDED_VERIFIED',
    'CANCELLED',
    'EXPIRED',
  ];
  const claimStates = ['UNCLAIMED', 'CLAIMED', 'RECONCILIATION'];
  const reconciliationStatuses = [
    'OPEN',
    'CONFIRMED_PAID',
    'LATE_REFUND_REQUIRED',
    'SURPLUS_REFUND_REQUIRED',
    'CLOSED_NO_MATCH',
  ];
  if (
    !value ||
    typeof value !== 'object' ||
    typeof value.id !== 'string' ||
    typeof value.method !== 'string' ||
    !methods.includes(value.method) ||
    typeof value.status !== 'string' ||
    !paymentStatuses.includes(value.status) ||
    safeVnd(value.amountDueVnd) === null ||
    safeVnd(value.verifiedReceivedAmountVnd) === null ||
    (value.providerId !== null && typeof value.providerId !== 'string') ||
    (value.demoOnly !== undefined && typeof value.demoOnly !== 'boolean') ||
    !Array.isArray(value.attempts) ||
    !Array.isArray(value.receipts) ||
    !Array.isArray(value.reconciliations)
  )
    return false;
  if (value.deadlinePolicyVersion === 'COD_V1') {
    if (
      value.method !== 'COD' ||
      value.providerId !== null ||
      value.paymentDueAt !== null ||
      value.verificationEndsAt !== null ||
      value.attempts.length !== 0
    )
      return false;
  } else if (
    value.deadlinePolicyVersion !== '008_V1' ||
    value.method === 'COD' ||
    !isValidIsoTimestamp(value.paymentDueAt) ||
    !isValidIsoTimestamp(value.verificationEndsAt) ||
    new Date(value.verificationEndsAt).getTime() - new Date(value.paymentDueAt).getTime() !== 5 * 60_000
  )
    return false;
  return (
    value.attempts.every(
      (attempt) =>
        attempt &&
        typeof attempt.id === 'string' &&
        typeof attempt.attemptId === 'string' &&
        attempt.method === value.method &&
        attemptStatuses.includes(attempt.status) &&
        isValidIsoTimestamp(attempt.createdAt) &&
        (attempt.providerId === null || typeof attempt.providerId === 'string') &&
        (attempt.demoOnly === undefined || typeof attempt.demoOnly === 'boolean') &&
        (attempt.submittedAt === null || isValidIsoTimestamp(attempt.submittedAt)) &&
        (attempt.lastCheckedAt === null || isValidIsoTimestamp(attempt.lastCheckedAt)) &&
        (attempt.resolvedAt === null || isValidIsoTimestamp(attempt.resolvedAt)) &&
        (attempt.failureCode === null || typeof attempt.failureCode === 'string'),
    ) &&
    value.receipts.every(
      (receipt) =>
        receipt &&
        typeof receipt.id === 'string' &&
        receipt.currency === 'VND' &&
        (receipt.amountVnd === null || safeVnd(receipt.amountVnd) !== null) &&
        (receipt.receivedAt === null || isValidIsoTimestamp(receipt.receivedAt)) &&
        (receipt.notificationReceivedAt === null || isValidIsoTimestamp(receipt.notificationReceivedAt)) &&
        (receipt.verifiedAt === null || isValidIsoTimestamp(receipt.verifiedAt)) &&
        claimStates.includes(receipt.claimState) &&
        (receipt.reasonCode === null || typeof receipt.reasonCode === 'string') &&
        (receipt.demoOnly === undefined || typeof receipt.demoOnly === 'boolean'),
    ) &&
    value.reconciliations.every(
      (entry) =>
        entry &&
        typeof entry.id === 'string' &&
        typeof entry.status === 'string' &&
        reconciliationStatuses.includes(entry.status) &&
        safeVnd(entry.verifiedReceiptTotalVnd) !== null &&
        safeVnd(entry.surplusVnd) !== null &&
        (entry.resolvedAt === null || isValidIsoTimestamp(entry.resolvedAt)),
    )
  );
}

async function orderDto(
  order: InstanceType<typeof Order>,
  options: {
    includeRefundSummary?: boolean;
    tolerateMissingFinancialData?: boolean;
    includeProductRefs?: boolean;
  } = {},
) {
  const isV1DeadlinePolicy = order.deadlinePolicyVersion === '008_V1';
  const includeRefundSummary = options.includeRefundSummary !== false;
  const tolerateMissingFinancialData = options.tolerateMissingFinancialData === true;
  const payment = await Payment.findOne({ orderId: order._id }).lean().exec();
  const paymentAttempts = payment
    ? await PaymentAttempt.find({ paymentId: payment._id }).sort({ createdAt: 1, _id: 1 }).lean().exec()
    : [];
  const refundCases = includeRefundSummary
    ? await RefundCase.find({ orderId: order._id }).sort({ createdAt: 1, _id: 1 }).lean().exec()
    : [];
  const returnObligations = includeRefundSummary
    ? await ReturnRefundObligation.find({ orderId: order._id }).sort({ createdAt: 1, _id: 1 }).lean().exec()
    : [];
  const reconciliationCases = payment
    ? await PaymentReconciliation.find({ paymentId: payment._id })
        .sort({ createdAt: 1, _id: 1 })
        .lean()
        .exec()
    : [];
  const paymentEvents = payment
    ? await PaymentEvent.find({
        $or: [
          { paymentId: payment._id },
          { orderId: order._id },
          { claimedOrderId: order._id },
          { refundCaseId: { $in: refundCases.map((refund) => refund._id) } },
          { returnRefundObligationId: { $in: returnObligations.map((refund) => refund._id) } },
          { reconciliationId: { $in: reconciliationCases.map((reconciliation) => reconciliation._id) } },
        ],
      })
        .sort({ createdAt: 1, _id: 1 })
        .lean()
        .exec()
    : [];
  const receipts = paymentEvents
    .filter((event) => event.eventKind === 'VERIFIED_RECEIPT')
    .map((event) => ({
      id: String(event._id),
      amountVnd: event.amountVnd === null || event.amountVnd === undefined ? null : String(event.amountVnd),
      currency: event.currency,
      receivedAt: event.receivedAt?.toISOString() ?? null,
      notificationReceivedAt: event.notificationReceivedAt?.toISOString() ?? null,
      verifiedAt: event.verifiedAt?.toISOString() ?? null,
      claimState: event.claimState,
      reasonCode: event.reasonCode,
      demoOnly: event.demoOnly === true,
    }));
  const paymentAmountsComplete =
    payment && safeVnd(payment.amountDueVnd) !== null && safeVnd(payment.verifiedReceivedAmountVnd) !== null;
  const paymentSummary =
    payment && (!tolerateMissingFinancialData || paymentAmountsComplete)
      ? {
          id: String(payment._id),
          demoOnly: payment.demoOnly === true,
          method: payment.method,
          providerId: payment.providerId ?? null,
          status: payment.status,
          amountDueVnd: String(payment.amountDueVnd),
          verifiedReceivedAmountVnd: String(payment.verifiedReceivedAmountVnd),
          deadlinePolicyVersion: payment.deadlinePolicyVersion,
          paymentDueAt: payment.paymentDueAt?.toISOString() ?? null,
          verificationEndsAt: payment.verificationEndsAt?.toISOString() ?? null,
          settlementTiming: payment.settlementTiming ?? null,
          attempts: paymentAttempts.map((attempt) => ({
            id: String(attempt._id),
            attemptId: attempt.attemptId,
            method: attempt.method,
            providerId: attempt.providerId ?? null,
            status: attempt.status,
            demoOnly: attempt.demoOnly === true,
            createdAt: attempt.createdAt.toISOString(),
            submittedAt: attempt.submittedAt?.toISOString() ?? null,
            lastCheckedAt: attempt.lastCheckedAt?.toISOString() ?? null,
            resolvedAt: attempt.resolvedAt?.toISOString() ?? null,
            failureCode: attempt.failureCode ?? null,
          })),
          receipts,
          reconciliations: reconciliationCases.map((reconciliation) => ({
            id: String(reconciliation._id),
            status: reconciliation.status,
            verifiedReceiptTotalVnd: String(reconciliation.verifiedReceiptTotalVnd),
            surplusVnd: String(reconciliation.surplusVnd),
            resolvedAt: reconciliation.resolvedAt?.toISOString() ?? null,
          })),
        }
      : null;
  const refundSummary =
    includeRefundSummary && refundCases.length > 0
      ? (() => {
          const mappedCases = refundCases.map((refund) => {
            const target = safeVnd(refund.targetAmountVnd);
            const refunded = safeVnd(refund.amountRefundedVnd);
            if (
              tolerateMissingFinancialData &&
              (target === null || refunded === null || BigInt(refunded) > BigInt(target))
            )
              return null;
            const safeTarget = target ?? BigInt(String(refund.targetAmountVnd)).toString();
            const safeRefunded = refunded ?? BigInt(String(refund.amountRefundedVnd)).toString();
            return {
              id: String(refund._id),
              status: refund.status,
              reason: refund.reason,
              demoOnly: refund.demoOnly === true,
              targetAmountVnd: safeTarget,
              amountRefundedVnd: safeRefunded,
              remainingAmountVnd: (BigInt(safeTarget) - BigInt(safeRefunded)).toString(),
              refundedAt: refund.refundedAt?.toISOString() ?? null,
            };
          });
          if (mappedCases.some((entry) => entry === null)) return null;
          return {
            cases: mappedCases,
            transfers: paymentEvents
              .filter((event) => event.eventKind === 'REFUND_TRANSFER_CONFIRMED')
              .map((event) => ({
                id: String(event._id),
                refundCaseId: event.refundCaseId ? String(event.refundCaseId) : null,
                amountVnd:
                  event.amountVnd === null || event.amountVnd === undefined ? null : String(event.amountVnd),
                reference: event.bankReference,
                refundMethod: event.refundMethod ?? null,
                cashVoucherCode: event.cashVoucherCode ?? null,
                evidenceIds: (event.refundEvidenceIds ?? []).map(String),
                note: event.refundNote ?? null,
                confirmedAt: event.verifiedAt?.toISOString() ?? null,
                actorId: event.actorId ? String(event.actorId) : null,
                demoOnly: event.demoOnly === true,
              })),
          };
        })()
      : null;
  const refundTotals = includeRefundSummary
    ? summarizeRefundRecords({
        orderId: String(order._id),
        paymentId: payment ? String(payment._id) : null,
        refundCases: refundCases.map((refund) => ({
          id: String(refund._id),
          orderId: String(refund.orderId),
          paymentId: refund.paymentId ? String(refund.paymentId) : null,
          status: refund.status,
          targetAmountVnd: refund.targetAmountVnd,
          amountRefundedVnd: refund.amountRefundedVnd,
          eventIds: (refund.eventIds ?? []).map(String),
          demoOnly: refund.demoOnly === true,
        })),
        returnRefundObligations: returnObligations.map((obligation) => ({
          id: String(obligation._id),
          requestId: obligation.requestId ? String(obligation.requestId) : null,
          orderId: String(obligation.orderId),
          paymentId: obligation.paymentId ? String(obligation.paymentId) : null,
          status: obligation.status,
          targetAmountVnd: obligation.targetAmountVnd,
          amountRefundedVnd: obligation.amountRefundedVnd,
          refundEventIds: (obligation.refundEventIds ?? []).map(String),
          demoOnly: order.demoOnly === true || payment?.demoOnly === true,
        })),
        transferEvents: paymentEvents
          .filter((event) =>
            [
              'REFUND_TRANSFER_CONFIRMED',
              'RETURN_REFUND_TRANSFER_CONFIRMED',
              'PROVIDER_REFUND_CONFIRMED',
            ].includes(event.eventKind),
          )
          .map((event) => ({
            id: String(event._id),
            orderId: event.orderId ? String(event.orderId) : null,
            paymentId: event.paymentId ? String(event.paymentId) : null,
            eventKind: event.eventKind,
            processingStatus: event.processingStatus,
            currency: event.currency,
            amountVnd: event.amountVnd,
            verifiedAt: event.verifiedAt ?? null,
            refundCaseId: event.refundCaseId ? String(event.refundCaseId) : null,
            returnRefundObligationId: event.returnRefundObligationId
              ? String(event.returnRefundObligationId)
              : null,
            provider: event.provider ?? null,
            providerAccountScope: event.providerAccountScope ?? null,
            providerTransactionId: event.providerTransactionId ?? null,
            bankReference: event.bankReference ?? null,
            demoOnly: event.demoOnly === true,
          })),
      })
    : null;
  return {
    id: String(order._id),
    orderCode: order.orderCode,
    demoOnly: order.demoOnly === true,
    status: order.status,
    version: order.version,
    createdAt: order.createdAt.toISOString(),
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
    deliveryFailure: order.deliveryFailureAction
      ? {
          reason: order.deliveryFailureAction.reason,
          actorId: String(order.deliveryFailureAction.actorId),
          at: order.deliveryFailureAction.at.toISOString(),
        }
      : null,
    deadlinePolicyVersion: isV1DeadlinePolicy
      ? '008_V1'
      : order.deadlinePolicyVersion === 'COD_V1'
        ? 'COD_V1'
        : null,
    simulationProviderId: order.simulationProviderId ?? null,
    paymentExpiresAt: isV1DeadlinePolicy ? null : (order.paymentExpiresAt?.toISOString() ?? null),
    paymentDueAt: isV1DeadlinePolicy ? order.paymentDueAt!.toISOString() : null,
    verificationEndsAt: isV1DeadlinePolicy ? order.verificationEndsAt!.toISOString() : null,
    subtotalVnd: tolerateMissingFinancialData ? safeVnd(order.subtotalVnd) : String(order.subtotalVnd),
    shippingFeeVnd: tolerateMissingFinancialData
      ? safeVnd(order.shippingFeeVnd)
      : String(order.shippingFeeVnd),
    discountVnd: tolerateMissingFinancialData ? safeVnd(order.discountVnd) : String(order.discountVnd ?? 0n),
    voucherCode: order.voucherCode ?? null,
    totalVnd: tolerateMissingFinancialData ? safeVnd(order.totalVnd) : String(order.totalVnd),
    shippingAddress: {
      recipientName: order.shippingAddress.recipientName,
      phone: order.shippingAddress.phone,
      streetAddress: order.shippingAddress.streetAddress,
      ...(order.shippingAddress.wardCode ? { wardCode: order.shippingAddress.wardCode } : {}),
      ...(order.shippingAddress.wardName ? { wardName: order.shippingAddress.wardName } : {}),
      localityId: String(order.shippingAddress.localityId),
      localityCode: order.shippingAddress.localityCode,
      localityName: order.shippingAddress.localityName,
      catalogVersionId: String(order.shippingAddress.catalogVersionId),
    },
    shippingRateSnapshot:
      tolerateMissingFinancialData &&
      (!order.shippingRateSnapshot ||
        !order.shippingRateSnapshot.localityId ||
        typeof order.shippingRateSnapshot.localityCode !== 'string' ||
        typeof order.shippingRateSnapshot.localityName !== 'string' ||
        !order.shippingRateSnapshot.catalogVersionId ||
        safeVnd(order.shippingRateSnapshot.baseFeeVnd) === null ||
        safeVnd(order.shippingRateSnapshot.groupSurchargeVnd) === null ||
        safeVnd(order.shippingRateSnapshot.totalShippingFeeVnd) === null ||
        !Number.isSafeInteger(order.shippingRateSnapshot.rateRevision) ||
        !Array.isArray(order.shippingRateSnapshot.groupRevisions) ||
        !Array.isArray(order.shippingRateSnapshot.assignmentRevisions))
        ? null
        : {
            localityId: String(order.shippingRateSnapshot.localityId),
            localityCode: order.shippingRateSnapshot.localityCode,
            localityName: order.shippingRateSnapshot.localityName,
            catalogVersionId: String(order.shippingRateSnapshot.catalogVersionId),
            baseFeeVnd: String(order.shippingRateSnapshot.baseFeeVnd),
            groupSurchargeVnd: String(order.shippingRateSnapshot.groupSurchargeVnd),
            totalShippingFeeVnd: String(order.shippingRateSnapshot.totalShippingFeeVnd),
            rateRevision: order.shippingRateSnapshot.rateRevision,
            groupRevisions: order.shippingRateSnapshot.groupRevisions,
            assignmentRevisions: order.shippingRateSnapshot.assignmentRevisions,
          },
    items: await (async () => {
      // Keep list reads lightweight. The customer detail resolves the current
      // catalog image for display only; order price/name/SKU remain snapshots.
      const variantProducts = new Map<string, { productId: string; imageUrl: string | null }>();
      const productDetails = new Map<string, { slug: string; imageUrl: string | null }>();
      if (options.includeProductRefs) {
        const variantIds = [
          ...new Set(
            order.items
              .map((item) => String(item.variantId))
              .filter((id: string) => Types.ObjectId.isValid(id)),
          ),
        ];
        const variants = variantIds.length
          ? await Variant.find({ _id: { $in: variantIds.map((id) => new Types.ObjectId(id as string)) } })
              .select('productId image')
              .lean<
                Array<{ _id: Types.ObjectId; productId: Types.ObjectId; image?: { url: string } | null }>
              >()
              .exec()
          : [];
        for (const variant of variants)
          variantProducts.set(String(variant._id), {
            productId: String(variant.productId),
            imageUrl: variant.image?.url ?? null,
          });
        const productIds = [
          ...new Set(
            [...variantProducts.values()]
              .map((entry) => entry.productId)
              .filter((id) => Types.ObjectId.isValid(id)),
          ),
        ];
        const products = productIds.length
          ? await Product.find({ _id: { $in: productIds.map((id) => new Types.ObjectId(id)) } })
              .select('slug images')
              .lean<Array<{ _id: Types.ObjectId; slug: string; images?: Array<{ url: string }> }>>()
              .exec()
          : [];
        for (const product of products)
          productDetails.set(String(product._id), {
            slug: product.slug,
            imageUrl: product.images?.[0]?.url ?? null,
          });
      }
      return order.items.map((item) => {
        const variant = variantProducts.get(String(item.variantId));
        const productId = variant?.productId ?? '';
        const product = productDetails.get(productId);
        return {
          id: String(item._id),
          variantId: String(item.variantId),
          ...(productId ? { productId, productSlug: product?.slug ?? '' } : {}),
          ...(options.includeProductRefs
            ? { imageUrl: product ? currentOrderItemImageUrl(variant?.imageUrl, product.imageUrl) : null }
            : {}),
          productName: item.productName,
          sku: item.sku,
          attributes: item.attributes instanceof Map ? Object.fromEntries(item.attributes) : item.attributes,
          unitPriceVnd: String(item.unitPriceVnd),
          quantity: String(item.quantity),
          lineTotalVnd: String(item.lineTotalVnd),
          shippingGroup: {
            code: item.shippingGroupSnapshot.groupCode,
            name: item.shippingGroupSnapshot.groupName,
            perUnitSurchargeVnd: String(item.shippingGroupSnapshot.perUnitSurchargeVnd),
            quantityCharged: String(item.shippingGroupSnapshot.quantityCharged),
            surchargeTotalVnd: String(item.shippingGroupSnapshot.surchargeTotalVnd),
          },
        };
      });
    })(),
    statusHistory: order.statusHistory.map((entry) => ({
      status: entry.status,
      at: entry.at.toISOString(),
      actorId: entry.actorId ? String(entry.actorId) : null,
      reason: entry.reason,
    })),
    paymentSummary,
    refundSummary,
    ...(refundTotals ? { refundTotals } : {}),
  };
}

function hasPaymentConfirmedProcessingHistory(order: InstanceType<typeof Order>): boolean {
  let confirmedIndex = -1;
  for (let index = 0; index < order.statusHistory.length; index += 1) {
    if (order.statusHistory[index]?.status === 'CONFIRMED') confirmedIndex = index;
  }
  return (
    confirmedIndex >= 0 &&
    order.statusHistory.slice(confirmedIndex + 1).some((entry) => entry.status === 'PROCESSING')
  );
}

async function adminOrderProjection(
  order: InstanceType<typeof Order>,
  options: { detailFinancial?: boolean; listProjection?: boolean } = {},
) {
  const reservations = await InventoryReservation.find({ orderId: order._id }).exec();
  const paidCancellationPending = Boolean(
    await CustomerReturnRequest.exists({
      orderId: order._id,
      type: 'CANCEL_PAID_BEFORE_SHIPPING',
      status: { $in: ACTIVE_RETURN_REQUEST_STATUSES },
    }),
  );
  const reservationsByLine = new Map(
    reservations.map((reservation) => [String(reservation.orderItemId), reservation]),
  );
  const shippingEligible =
    !paidCancellationPending &&
    order.status === 'PROCESSING' &&
    hasPaymentConfirmedProcessingHistory(order) &&
    reservations.length === order.items.length &&
    order.items.every((item) => {
      const reservation = reservationsByLine.get(String(item._id));
      return (
        reservation?.status === 'ALLOCATED' &&
        String(reservation.variantId) === String(item.variantId) &&
        String(reservation.quantity) === String(item.quantity)
      );
    });
  const postedIssue =
    order.status === 'SHIPPING'
      ? await InventoryIssue.exists({ orderId: order._id, status: 'POSTED' }).exec()
      : null;
  const dto = await orderDto(
    order,
    options.detailFinancial
      ? { includeRefundSummary: true, tolerateMissingFinancialData: true }
      : options.listProjection
        ? { includeRefundSummary: false }
        : undefined,
  );
  return {
    ...dto,
    shippingEligible,
    paidCancellationPending,
    completionEligible: order.status === 'SHIPPING' && Boolean(postedIssue),
  };
}

async function adminOrderFinancialSummary(order: InstanceType<typeof Order>) {
  const payment = await Payment.findOne({ orderId: order._id }).lean().exec();
  const [refundCases, obligations, receipts] = await Promise.all([
    RefundCase.find({ orderId: order._id }).sort({ createdAt: 1, _id: 1 }).lean().exec(),
    ReturnRefundObligation.find({ orderId: order._id }).sort({ createdAt: 1, _id: 1 }).lean().exec(),
    PaymentEvent.find({
      eventKind: 'VERIFIED_RECEIPT',
      $or: [
        { orderId: order._id },
        { claimedOrderId: order._id },
        ...(payment ? [{ paymentId: payment._id }] : []),
      ],
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean()
      .exec(),
  ]);
  const refundCaseIds = refundCases.map((item) => item._id);
  const obligationIds = obligations.map((item) => item._id);
  const transferEventIds = [
    ...refundCases.flatMap((item) => item.eventIds ?? []),
    ...obligations.flatMap((item) => item.refundEventIds ?? []),
  ];
  const transferEvents = await PaymentEvent.find({
    eventKind: {
      $in: ['REFUND_TRANSFER_CONFIRMED', 'RETURN_REFUND_TRANSFER_CONFIRMED', 'PROVIDER_REFUND_CONFIRMED'],
    },
    $or: [
      { orderId: order._id },
      ...(payment ? [{ paymentId: payment._id }] : []),
      ...(refundCaseIds.length ? [{ refundCaseId: { $in: refundCaseIds } }] : []),
      ...(obligationIds.length ? [{ returnRefundObligationId: { $in: obligationIds } }] : []),
      ...(transferEventIds.length ? [{ _id: { $in: transferEventIds } }] : []),
    ],
  })
    .sort({ verifiedAt: 1, _id: 1 })
    .lean()
    .exec();

  return buildAdminOrderFinancialSummary({
    orderId: String(order._id),
    order: {
      subtotalVnd: order.subtotalVnd,
      shippingFeeVnd: order.shippingFeeVnd,
      totalVnd: order.totalVnd,
      demoOnly: order.demoOnly === true,
      simulationProviderId: order.simulationProviderId ?? null,
    },
    payment: payment
      ? {
          id: String(payment._id),
          method: payment.method,
          status: payment.status,
          verifiedReceivedAmountVnd: payment.verifiedReceivedAmountVnd,
          providerId: payment.providerId ?? null,
          demoOnly: payment.demoOnly === true,
        }
      : null,
    receipts: receipts.map((event) => ({
      id: String(event._id),
      eventKind: event.eventKind,
      amountVnd: event.amountVnd,
      currency: event.currency,
      processingStatus: event.processingStatus,
      demoOnly: event.demoOnly === true,
    })),
    refundCases: refundCases.map((item) => ({
      id: String(item._id),
      orderId: String(item.orderId),
      paymentId: item.paymentId ? String(item.paymentId) : null,
      status: item.status ?? null,
      targetAmountVnd: item.targetAmountVnd,
      amountRefundedVnd: item.amountRefundedVnd,
      eventIds: (item.eventIds ?? []).map(String),
      demoOnly: item.demoOnly === true,
    })),
    returnRefundObligations: obligations.map((item) => ({
      id: String(item._id),
      requestId: item.requestId ? String(item.requestId) : null,
      orderId: String(item.orderId),
      paymentId: item.paymentId ? String(item.paymentId) : null,
      status: item.status ?? null,
      targetAmountVnd: item.targetAmountVnd,
      amountRefundedVnd: item.amountRefundedVnd,
      refundEventIds: (item.refundEventIds ?? []).map(String),
      demoOnly: false,
    })),
    transferEvents: transferEvents.map((event) => ({
      id: String(event._id),
      orderId: event.orderId ? String(event.orderId) : null,
      paymentId: event.paymentId ? String(event.paymentId) : null,
      eventKind: event.eventKind,
      processingStatus: event.processingStatus,
      currency: event.currency,
      amountVnd: event.amountVnd,
      verifiedAt: event.verifiedAt ?? null,
      refundCaseId: event.refundCaseId ? String(event.refundCaseId) : null,
      returnRefundObligationId: event.returnRefundObligationId
        ? String(event.returnRefundObligationId)
        : null,
      provider: event.provider ?? null,
      providerAccountScope: event.providerAccountScope ?? null,
      providerTransactionId: event.providerTransactionId ?? null,
      bankReference: event.bankReference ?? null,
      demoOnly: event.demoOnly === true,
    })),
  });
}

async function adminOrderDto(order: InstanceType<typeof Order>) {
  // List is intentionally a lightweight projection. Refund-source failure must not
  // take the whole queue down; detail still requires and validates those sources.
  return adminOrderProjection(order, { listProjection: true });
}

async function adminOrderDetailDto(order: InstanceType<typeof Order>) {
  const [base, financialSummary] = await Promise.all([
    adminOrderProjection(order, { detailFinancial: true }),
    adminOrderFinancialSummary(order),
  ]);
  return {
    ...base,
    paymentSummary: isSerializablePaymentSummary(base.paymentSummary) ? base.paymentSummary : null,
    financialSummary,
  };
}

async function listOrders(ownerId: string | undefined, query: OrderListQuery, admin = false) {
  const requestedPage = parsePositiveQuery(query.page, 1, 1_000_000, 'Trang');
  const limit = parsePositiveQuery(query.limit, 20, 100, 'Số dòng');
  const status = parseStatus(query.status);
  const search = parseSearch(query.q ?? query.search);
  const createdAt = parseDateRange(query.from, query.to, orderInvalid);
  await expireDueOrdersForOwner(ownerId);
  const filter: Record<string, unknown> = {};
  if (ownerId) filter.customerId = new Types.ObjectId(ownerId);
  if (status) filter.status = status;
  if (search) filter.orderCode = search;
  if (createdAt) filter.createdAt = createdAt;
  const totalItems = await Order.countDocuments(filter).exec();
  const page = clampPage(requestedPage, totalItems, limit);
  const orders = await Order.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .exec();
  return {
    orders: admin
      ? await Promise.all(orders.map((order) => adminOrderDto(order)))
      : await Promise.all(orders.map((order) => orderDto(order))),
    page,
    limit,
    totalItems,
    totalPages: Math.ceil(totalItems / limit),
  };
}

export function listCustomerOrders(customerId: string, query: OrderListQuery = {}) {
  if (!Types.ObjectId.isValid(customerId)) throw orderInvalid('Tài khoản hiện tại không hợp lệ.');
  return listOrders(customerId, query);
}

export function listAdminOrders(query: OrderListQuery = {}) {
  return listOrders(undefined, query, true);
}

export async function getCustomerOrder(customerId: string, orderId: string) {
  if (!Types.ObjectId.isValid(customerId) || !Types.ObjectId.isValid(orderId)) throw orderNotFound();
  const filter = { _id: new Types.ObjectId(orderId), customerId: new Types.ObjectId(customerId) };
  const exists = await Order.exists(filter).exec();
  if (!exists) throw orderNotFound();
  await expirePendingOrder(orderId);
  const order = await Order.findOne(filter).exec();
  if (!order) throw orderNotFound();
  return orderDto(order, { includeProductRefs: true });
}

export async function getAdminOrder(orderId: string) {
  if (!Types.ObjectId.isValid(orderId)) throw orderNotFound();
  await expirePendingOrder(orderId);
  const order = await Order.findById(orderId).exec();
  if (!order) throw orderNotFound();
  return adminOrderDetailDto(order);
}
