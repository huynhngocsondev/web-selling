// Import the runtime entrypoint, not just createApp(): on Vercel this starts
// database-backed readiness (auth/cart/inventory/order/shipping) on cold start.
import app from '../src/index.js';

export default app;
