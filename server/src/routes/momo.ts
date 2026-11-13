import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import Order from '../models/Order.js';
import { ingestMomoIpn } from '../payments/providers/momo-ipn-service.js';
import { awaitMomoIpnWork } from '../payments/providers/momo-ipn-ack-deadline.js';

const router = Router();

router.post('/ipn', async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    if (!request.is('application/json')) { response.status(415).end(); return; }
    const result = await awaitMomoIpnWork(ingestMomoIpn(request.body, response.locals.momoIpnReceivedAt));
    if (result.status !== 'COMPLETED') { response.status(503).end(); return; }
    if (result.value.status === 'ACK') { response.status(204).end(); return; }
    response.status(result.value.status === 'UNAVAILABLE' ? 503 : 400)
      .json({ resultCode: result.value.resultCode, message: result.value.message });
  } catch {
    response.status(503).end();
  }
});

router.get('/return-status', requireAuth, requireRole('CUSTOMER'), async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  try {
    const reference = request.query.ref;
    if (typeof reference !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(reference)) {
      response.status(404).json({ error: { code: 'ORDER_NOT_FOUND', message: 'Không tìm thấy đơn hàng.' } }); return;
    }
    const attempt = await PaymentAttempt.findOne({ attemptId: reference, method: 'MOMO', providerId: 'MOMO' }).lean().exec();
    const order = attempt ? await Order.findOne({ _id: attempt.orderId, customerId: request.authUser!._id }).select('_id').lean().exec() : null;
    if (!order) { response.status(404).json({ error: { code: 'ORDER_NOT_FOUND', message: 'Không tìm thấy đơn hàng.' } }); return; }
    response.status(200).json({ orderId: String(order._id) });
  } catch {
    response.status(503).json({ error: { code: 'ORDERING_UNAVAILABLE', message: 'Không thể tải trạng thái đơn hàng.' } });
  }
});

export default router;
