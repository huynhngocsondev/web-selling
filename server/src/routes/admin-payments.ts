import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import { orderConflict, orderNotFound } from '../orders/order-errors.js';
import Payment from '../models/Payment.js';
import PaymentEvent from '../models/PaymentEvent.js';
import { parseAdminReconciliationRequest } from '../payments/payment-validation.js';
import { reconcilePaymentReceipts } from '../payments/payment-reconciliation-service.js';
import { getAdminPayment, listAdminPayments } from '../payments/payment-admin-service.js';
import { createVnpayExceptionRefund } from '../payments/vnpay-exception-refund-service.js';

const adminPaymentsRouter = Router();
adminPaymentsRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
adminPaymentsRouter.use(requireAuth, requireRole('ADMIN'));

adminPaymentsRouter.get('/', async (request, response) => {
  try {
    response.status(200).json(await listAdminPayments(request.query as Record<string, unknown>));
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminPaymentsRouter.get('/:paymentId', async (request, response) => {
  try {
    const paymentId = request.params.paymentId;
    if (typeof paymentId !== 'string') throw orderNotFound();
    response.status(200).json({ payment: await getAdminPayment(paymentId) });
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminPaymentsRouter.post('/:paymentId/reconciliations', requireCsrf, async (request, response) => {
  try {
    const paymentId = request.params.paymentId;
    if (typeof paymentId !== 'string' || !/^[a-f\d]{24}$/i.test(paymentId)) throw orderNotFound();
    const input = parseAdminReconciliationRequest(request.body);
    const payment = await Payment.findById(paymentId).lean().exec();
    if (!payment) throw orderNotFound();
    if (payment.method !== 'BANK_TRANSFER')
      throw orderConflict(
        'PAYMENT_NOT_RECONCILABLE',
        'Chỉ receipt chuyển khoản được đối soát theo luồng này.',
      );

    const selectedReceipts = await PaymentEvent.find({
      _id: { $in: input.receiptEventIds },
      eventKind: 'VERIFIED_RECEIPT',
    })
      .select('receivingAccountScope')
      .lean()
      .exec();
    if (selectedReceipts.length !== input.receiptEventIds.length) {
      throw orderConflict('RECEIPT_NOT_AVAILABLE', 'Một receipt không còn khả dụng để đối soát.');
    }
    const accountScopes = new Set(
      selectedReceipts.map((receipt) => receipt.receivingAccountScope?.trim()).filter(Boolean),
    );
    if (accountScopes.size !== 1)
      throw orderConflict(
        'RECEIPT_ACCOUNT_MISMATCH',
        'Các receipt cần được đối soát thuộc nhiều tài khoản nhận tiền.',
      );
    const configuredAccountScope = [...accountScopes][0]!;

    const result = await reconcilePaymentReceipts({
      orderId: String(payment.orderId),
      paymentId: String(payment._id),
      adminId: String(request.authUser!._id),
      ...input,
      configuredAccountScope,
      now: new Date(),
    });
    response.status(200).json(result);
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

adminPaymentsRouter.post('/:paymentId/vnpay-exception-refunds', requireCsrf, async (request, response) => {
  try {
    const paymentId = request.params.paymentId;
    if (typeof paymentId !== 'string') throw orderNotFound();
    response
      .status(200)
      .json(await createVnpayExceptionRefund(String(request.authUser!._id), paymentId, request.body));
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

export default adminPaymentsRouter;
