import { Router } from 'express';
import adminUsersRouter from './admin-users.js';
import authRouter from './auth.js';
import demoRouter from './demo.js';
import healthRouter from './health.js';
import catalogRouter from './catalog.js';
import adminCatalogRouter from './admin-catalog.js';
import adminInventoryRouter from './admin-inventory.js';
import staffInventoryRouter from './staff-inventory.js';
import cartRouter from './cart.js';
import checkoutRouter from './checkout.js';
import adminShippingRouter from './admin-shipping.js';
import { adminOrdersRouter, customerOrdersRouter } from './orders.js';

export const apiRouter = Router();

apiRouter.use(healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/auth/admin', adminUsersRouter);
apiRouter.use('/catalog', catalogRouter);
apiRouter.use('/admin/catalog', adminCatalogRouter);
apiRouter.use('/admin/inventory', adminInventoryRouter);
apiRouter.use('/staff/inventory', staffInventoryRouter);
apiRouter.use('/cart', cartRouter);
apiRouter.use('/checkout', checkoutRouter);
apiRouter.use('/admin/shipping', adminShippingRouter);
apiRouter.use('/orders', customerOrdersRouter);
apiRouter.use('/admin/orders', adminOrdersRouter);
apiRouter.use(demoRouter);
