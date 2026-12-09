import i18n from '../i18n';

export function customerPaymentMethodLabel(method: string): string {
  switch (method) {
    case 'COD':
    case 'VNPAY':
    case 'ADMIN_DEMO_FIXTURE':
    case 'BANK_TRANSFER':
    case 'LOCAL_SIMULATOR':
      return i18n.t(`order:detail.method.${method}`);
    default:
      // Unknown future methods must never be presented as simulated payments.
      return method;
  }
}
