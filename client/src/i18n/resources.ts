import type { Resource } from 'i18next';
import commonVi from '../locales/vi/common.json';
import layoutVi from '../locales/vi/layout.json';
import authVi from '../locales/vi/auth.json';
import accountVi from '../locales/vi/account.json';
import catalogVi from '../locales/vi/catalog.json';
import cartVi from '../locales/vi/cart.json';
import checkoutVi from '../locales/vi/checkout.json';
import orderVi from '../locales/vi/order.json';
import paymentVi from '../locales/vi/payment.json';
import inventoryVi from '../locales/vi/inventory.json';
import shippingVi from '../locales/vi/shipping.json';
import voucherVi from '../locales/vi/voucher.json';
import reportVi from '../locales/vi/report.json';
import adminVi from '../locales/vi/admin.json';

import commonEn from '../locales/en/common.json';
import layoutEn from '../locales/en/layout.json';
import authEn from '../locales/en/auth.json';
import accountEn from '../locales/en/account.json';
import catalogEn from '../locales/en/catalog.json';
import cartEn from '../locales/en/cart.json';
import checkoutEn from '../locales/en/checkout.json';
import orderEn from '../locales/en/order.json';
import paymentEn from '../locales/en/payment.json';
import inventoryEn from '../locales/en/inventory.json';
import shippingEn from '../locales/en/shipping.json';
import voucherEn from '../locales/en/voucher.json';
import reportEn from '../locales/en/report.json';
import adminEn from '../locales/en/admin.json';

export const resources = {
  vi: {
    common: commonVi,
    layout: layoutVi,
    auth: authVi,
    account: accountVi,
    catalog: catalogVi,
    cart: cartVi,
    checkout: checkoutVi,
    order: orderVi,
    payment: paymentVi,
    inventory: inventoryVi,
    shipping: shippingVi,
    voucher: voucherVi,
    report: reportVi,
    admin: adminVi,
  },
  en: {
    common: commonEn,
    layout: layoutEn,
    auth: authEn,
    account: accountEn,
    catalog: catalogEn,
    cart: cartEn,
    checkout: checkoutEn,
    order: orderEn,
    payment: paymentEn,
    inventory: inventoryEn,
    shipping: shippingEn,
    voucher: voucherEn,
    report: reportEn,
    admin: adminEn,
  },
} as const satisfies Resource;

export type AppNamespace = keyof typeof resources.vi;
