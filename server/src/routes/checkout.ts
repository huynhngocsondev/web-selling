import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { createCheckoutQuote, listCheckoutLocalities } from '../checkout/quote-service.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import { parseCheckoutQuoteRequest } from '../checkout/checkout-validation.js';
import { getPublicPaymentCapabilitySummaries } from '../payments/payment-capabilities.js';
import { listCommuneWards } from '../shipping/commune-ward-catalog.js';
import { checkoutInvalid } from '../checkout/checkout-errors.js';
import { voucherAttemptRateLimiter } from '../vouchers/voucher-rate-limit.js';

const checkoutRouter = Router();

checkoutRouter.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
checkoutRouter.use(requireAuth, requireRole('CUSTOMER'));

checkoutRouter.get('/localities', async (_request, response) => {
  try {
    response.status(200).json(await listCheckoutLocalities());
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

checkoutRouter.get('/wards', (request, response) => {
  const provinceCode = request.query.provinceCode;
  if (typeof provinceCode !== 'string' || !/^\d{2}$/u.test(provinceCode)) {
    sendCheckoutError(response, checkoutInvalid('Hãy chọn tỉnh/thành hợp lệ.'));
    return;
  }
  const wards = listCommuneWards(provinceCode);
  if (!wards) {
    sendCheckoutError(response, checkoutInvalid('Tỉnh/thành không có trong danh sách hiện hành.'));
    return;
  }
  response.status(200).json({ provinceCode, wards });
});

checkoutRouter.get('/payment-capabilities', (_request, response) => {
  response.status(200).json({ methods: getPublicPaymentCapabilitySummaries() });
});

checkoutRouter.post('/quote', requireCsrf, voucherAttemptRateLimiter, async (request, response) => {
  try {
    const input = parseCheckoutQuoteRequest(request.body);
    const quote = await createCheckoutQuote(String(request.authUser!._id), input);
    response.status(200).json(quote);
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

export default checkoutRouter;
