import i18n from '../i18n';

export const returnReasonCodes = [
  'WRONG_PRODUCT',
  'MISSING_ACCESSORIES',
  'DAMAGED_ON_DELIVERY',
  'DEFECTIVE_PRODUCT',
  'NOT_AS_DESCRIBED',
] as const;
export function returnReasonLabel(code: string): string {
  return returnReasonCodes.includes(code as (typeof returnReasonCodes)[number])
    ? i18n.t(`order:return.reason.${code}`, { defaultValue: code })
    : i18n.t('order:return.otherReason');
}
