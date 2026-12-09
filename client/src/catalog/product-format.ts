import i18n from '../i18n';
import { formatVnd as formatCurrency } from '../lib/format';

export function formatVnd(value: string | null): string {
  return value === null ? i18n.t('catalog:product.priceMissing') : formatCurrency(value);
}
