import { Router } from 'express';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { createCheckoutQuote, listCheckoutLocalities } from '../checkout/quote-service.js';
import { sendCheckoutError } from '../checkout/checkout-errors.js';
import { parseCheckoutQuoteRequest } from '../checkout/checkout-validation.js';
import { getPublicPaymentCapabilitySummaries } from '../payments/payment-capabilities.js';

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

checkoutRouter.get('/payment-capabilities', (_request, response) => {
  response.status(200).json({ methods: getPublicPaymentCapabilitySummaries() });
});

checkoutRouter.post('/quote', requireCsrf, async (request, response) => {
  try {
    const input = parseCheckoutQuoteRequest(request.body);
    const quote = await createCheckoutQuote(String(request.authUser!._id), input);
    response.status(200).json(quote);
  } catch (error) {
    sendCheckoutError(response, error);
  }
});

export default checkoutRouter;
