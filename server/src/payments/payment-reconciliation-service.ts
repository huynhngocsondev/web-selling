import mongoose, { Types } from 'mongoose';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentEvent from '../models/PaymentEvent.js';
import PaymentReconciliation from '../models/PaymentReconciliation.js';
import { checkoutInvalid } from '../checkout/checkout-errors.js';
import { orderConflict } from '../orders/order-errors.js';
import { applyEligibleReceiptSettlementInSession } from './payment-settlement-service.js';

export interface ReconcilePaymentReceiptsInput {
  orderId: string;
  paymentId: string;
  adminId: string;
  receiptEventIds: string[];
  configuredAccountScope: string;
  expectedOrderVersion: number;
  expectedPaymentVersion: number;
  now: Date;
}

export type ReconcilePaymentReceiptsResult = {
  status: 'OPEN' | 'CONFIRMED_PAID' | 'SURPLUS_REFUND_REQUIRED' | 'LATE_REFUND_REQUIRED';
  reconciliationId: string;
  eligibleTotalVnd: string;
  excludedReceiptEventIds: string[];
  surplusVnd: string;
};

export async function reconcilePaymentReceipts(
  input: ReconcilePaymentReceiptsInput,
): Promise<ReconcilePaymentReceiptsResult> {
  if (
    !Types.ObjectId.isValid(input.orderId) ||
    !Types.ObjectId.isValid(input.paymentId) ||
    !Types.ObjectId.isValid(input.adminId) ||
    !Array.isArray(input.receiptEventIds) ||
    input.receiptEventIds.length === 0 ||
    input.receiptEventIds.some((id) => !Types.ObjectId.isValid(id)) ||
    new Set(input.receiptEventIds).size !== input.receiptEventIds.length ||
    !input.configuredAccountScope.trim() ||
    !Number.isSafeInteger(input.expectedOrderVersion) ||
    input.expectedOrderVersion < 0 ||
    !Number.isSafeInteger(input.expectedPaymentVersion) ||
    input.expectedPaymentVersion < 0 ||
    !Number.isFinite(input.now.getTime())
  ) {
    throw checkoutInvalid('Thông tin đối soát payment không hợp lệ.');
  }
  return mongoose.connection.transaction(async (session) => {
    const order = await Order.findById(input.orderId).session(session).exec();
    const payment = await Payment.findOne({ _id: input.paymentId, orderId: input.orderId })
      .session(session)
      .exec();
    if (!order || !payment) throw orderConflict('PAYMENT_NOT_FOUND', 'Không tìm thấy payment cần đối soát.');
    if (order.demoOnly || payment.demoOnly)
      throw orderConflict(
        'PAYMENT_DEMO_ONLY',
        'Dữ liệu thanh toán mẫu chỉ dùng để xem, không thể đối soát như giao dịch thật.',
      );
    if (order.version !== input.expectedOrderVersion || payment.version !== input.expectedPaymentVersion) {
      throw orderConflict(
        'RECONCILIATION_VERSION_CONFLICT',
        'Payment hoặc đơn hàng đã thay đổi. Hãy tải lại trước khi đối soát.',
      );
    }
    if (
      order.status !== 'PENDING_PAYMENT' ||
      payment.method !== 'BANK_TRANSFER' ||
      payment.deadlinePolicyVersion !== '008_V1' ||
      !payment.paymentDueAt ||
      !payment.verificationEndsAt
    ) {
      throw orderConflict('PAYMENT_NOT_RECONCILABLE', 'Đơn hàng không còn đủ điều kiện đối soát thanh toán.');
    }
    if (input.now.getTime() >= payment.verificationEndsAt.getTime()) {
      throw orderConflict(
        'RECONCILIATION_WINDOW_CLOSED',
        'Đã hết thời gian xác minh thanh toán cho đơn hàng này.',
      );
    }

    const existingReconciliation = await PaymentReconciliation.findOne({
      orderId: order._id,
      paymentId: payment._id,
      status: 'OPEN',
    })
      .sort({ createdAt: -1, _id: -1 })
      .session(session)
      .exec();
    const selectedIds = [
      ...new Set([...(existingReconciliation?.receiptEventIds.map(String) ?? []), ...input.receiptEventIds]),
    ].map((id) => new Types.ObjectId(id));
    const receipts = await PaymentEvent.find({ _id: { $in: selectedIds } })
      .session(session)
      .exec();
    if (
      receipts.length !== selectedIds.length ||
      receipts.some((receipt) => receipt.eventKind !== 'VERIFIED_RECEIPT')
    ) {
      throw orderConflict('RECEIPT_NOT_AVAILABLE', 'Một receipt không còn khả dụng để đối soát.');
    }

    const excludedReceiptEventIds: string[] = [];
    const eligible = [] as typeof receipts;
    for (const receipt of receipts) {
      if (receipt.claimState === 'CLAIMED') {
        const isThisOpenCase =
          existingReconciliation &&
          String(receipt.claimedOrderId) === String(order._id) &&
          String(receipt.reconciliationId) === String(existingReconciliation._id);
        if (!isThisOpenCase)
          throw orderConflict('RECEIPT_ALREADY_CLAIMED', 'Receipt đã được gắn với đơn hoặc hồ sơ khác.');
      } else if (receipt.claimState !== 'UNCLAIMED') {
        throw orderConflict('RECEIPT_ALREADY_CLAIMED', 'Receipt không còn ở trạng thái có thể đối soát.');
      }
      if (receipt.receivingAccountScope !== input.configuredAccountScope) {
        throw orderConflict(
          'RECEIPT_ACCOUNT_MISMATCH',
          'Receipt không thuộc tài khoản nhận tiền đang được đối soát.',
        );
      }
      if (receipt.currency !== 'VND' || typeof receipt.amountVnd !== 'bigint' || receipt.amountVnd <= 0n) {
        throw orderConflict('RECEIPT_AMOUNT_INVALID', 'Receipt không có số tiền VND hợp lệ.');
      }
      if (
        !(receipt.receivedAt instanceof Date) ||
        !Number.isFinite(receipt.receivedAt.getTime()) ||
        receipt.receivedAt.getTime() >= payment.paymentDueAt.getTime() ||
        !(receipt.verifiedAt instanceof Date) ||
        !Number.isFinite(receipt.verifiedAt.getTime()) ||
        receipt.verifiedAt.getTime() >= payment.verificationEndsAt.getTime()
      ) {
        excludedReceiptEventIds.push(String(receipt._id));
        continue;
      }
      eligible.push(receipt);
    }
    if (eligible.length === 0)
      throw orderConflict('NO_ELIGIBLE_RECEIPTS', 'Không có receipt đủ điều kiện trong thời hạn thanh toán.');
    const totalVnd = eligible.reduce((sum, receipt) => sum + BigInt(String(receipt.amountVnd)), 0n);
    if (totalVnd > 9_223_372_036_854_775_807n) {
      throw orderConflict('RECONCILIATION_AMOUNT_OVERFLOW', 'Tổng receipt vượt giới hạn VND được hỗ trợ.');
    }
    const reconciliationId = existingReconciliation?._id ?? new Types.ObjectId();

    if (totalVnd < payment.amountDueVnd) {
      if (existingReconciliation) {
        const update = await PaymentReconciliation.updateOne(
          {
            _id: existingReconciliation._id,
            status: 'OPEN',
            version: existingReconciliation.version,
          },
          {
            $set: {
              receiptEventIds: eligible.map((receipt) => receipt._id),
              amountDueVnd: payment.amountDueVnd,
              verifiedReceiptTotalVnd: totalVnd,
              surplusVnd: 0n,
              expectedOrderVersion: order.version,
            },
            $inc: { version: 1 },
          },
          { session, runValidators: true },
        ).exec();
        if (update.modifiedCount !== 1) throw orderConflict('RECONCILIATION_VERSION_CONFLICT');
      } else {
        await PaymentReconciliation.create(
          [
            {
              _id: reconciliationId,
              orderId: order._id,
              paymentId: payment._id,
              receiptEventIds: eligible.map((receipt) => receipt._id),
              amountDueVnd: payment.amountDueVnd,
              verifiedReceiptTotalVnd: totalVnd,
              surplusVnd: 0n,
              status: 'OPEN',
              createdBy: new Types.ObjectId(input.adminId),
              expectedOrderVersion: order.version,
              eventIds: [],
              version: 0,
            },
          ],
          { session, ordered: true },
        );
      }
      const paymentUpdate = await Payment.updateOne(
        { _id: payment._id, version: payment.version },
        {
          $set: { status: 'PENDING', verifiedReceivedAmountVnd: totalVnd },
          $inc: { version: 1 },
        },
        { session, runValidators: true },
      ).exec();
      if (paymentUpdate.modifiedCount !== 1) throw orderConflict('PAYMENT_STATE_CHANGED');
      for (const receipt of eligible) {
        if (receipt.claimState === 'UNCLAIMED') {
          const claimed = await PaymentEvent.updateOne(
            { _id: receipt._id, claimState: 'UNCLAIMED' },
            {
              $set: { claimState: 'CLAIMED', claimedOrderId: order._id, reconciliationId, reasonCode: null },
            },
            { session, runValidators: true },
          ).exec();
          if (claimed.modifiedCount !== 1) throw orderConflict('RECEIPT_ALREADY_CLAIMED');
        }
      }
      return {
        status: 'OPEN',
        reconciliationId: String(reconciliationId),
        eligibleTotalVnd: totalVnd.toString(),
        excludedReceiptEventIds,
        surplusVnd: '0',
      };
    }

    const applied = await applyEligibleReceiptSettlementInSession({
      order,
      payment,
      receiptEvents: eligible,
      now: input.now,
      session,
      allowSurplus: true,
      adminId: new Types.ObjectId(input.adminId),
      ...(existingReconciliation ? { existingReconciliation } : {}),
    });
    if (applied.status !== 'SETTLED' && applied.status !== 'SURPLUS_REFUND_REQUIRED') {
      throw orderConflict(
        'PAYMENT_NOT_RECONCILABLE',
        'Receipt hoặc giữ hàng không còn đủ điều kiện đối soát.',
      );
    }
    return {
      status: applied.status === 'SURPLUS_REFUND_REQUIRED' ? 'SURPLUS_REFUND_REQUIRED' : 'CONFIRMED_PAID',
      reconciliationId: applied.reconciliationId
        ? String(applied.reconciliationId)
        : String(reconciliationId),
      eligibleTotalVnd: applied.totalVnd.toString(),
      excludedReceiptEventIds,
      surplusVnd: applied.surplusVnd.toString(),
    };
  });
}
