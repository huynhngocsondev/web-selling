import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import Order from '../models/Order.js';
import { ingestVnpayIpn } from '../payments/providers/vnpay-ipn-service.js';

const router = Router();

/**
 * VNPAY calls this URL with a signed GET query. The response body is the
 * VNPAY acknowledgement contract; a 200 with RspCode 00 only means the IPN was
 * accepted, never that a browser Return or query settled a payment.
 */
router.get('/ipn', async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const raw: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(request.query)) raw[key] = value;
    const result = await ingestVnpayIpn(raw, response.locals.vnpayIpnReceivedAt);
    response.status(200).json(result);
  } catch {
    response.status(200).json({ RspCode: '99', Message: 'Service unavailable' });
  }
});

router.get('/return-status', requireAuth, requireRole('CUSTOMER'), async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const reference = request.query.vnp_TxnRef ?? request.query.ref;
    if (typeof reference !== 'string' || !/^[A-Za-z0-9]{1,100}$/.test(reference)) {
      response.status(404).json({ error: { code: 'ORDER_NOT_FOUND', message: 'Không tìm thấy đơn hàng.' } });
      return;
    }
    const attempt = await PaymentAttempt.findOne({
      vnpTxnRef: reference,
      method: 'VNPAY',
      providerId: 'VNPAY',
    })
      .lean()
      .exec();
    const order = attempt
      ? await Order.findOne({ _id: attempt.orderId, customerId: request.authUser!._id })
          .select('_id')
          .lean()
          .exec()
      : null;
    if (!order) {
      response.status(404).json({ error: { code: 'ORDER_NOT_FOUND', message: 'Không tìm thấy đơn hàng.' } });
      return;
    }
    response.status(200).json({ orderId: String(order._id) });
  } catch {
    response
      .status(503)
      .json({ error: { code: 'ORDERING_UNAVAILABLE', message: 'Không thể tải trạng thái đơn hàng.' } });
  }
});

export default router;
