import type { AdminVoucherDto } from '../api';
import { normalizeCheckoutVoucherCode } from '../checkout/voucher-code';

export type VoucherFormDraft = {
  code: string;
  name: string;
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: string;
  applicability: 'ALL' | 'CATEGORY' | 'PRODUCT' | 'MIXED';
  customerEligibility: 'ALL' | 'NEW_CUSTOMER' | 'SPECIFIC_CUSTOMERS';
  startsAt: string;
  endsAt: string;
  maxDiscountVnd: string;
  minOrderVnd: string;
  usageLimit: string;
  perCustomerLimit: string;
  status: 'ACTIVE' | 'INACTIVE';
};

export const emptyVoucherDraft: VoucherFormDraft = {
  code: '',
  name: '',
  discountType: 'PERCENTAGE',
  discountValue: '',
  applicability: 'ALL',
  customerEligibility: 'ALL',
  startsAt: '',
  endsAt: '',
  maxDiscountVnd: '',
  minOrderVnd: '',
  usageLimit: '',
  perCustomerLimit: '',
  status: 'ACTIVE',
};

export function normalizeVoucherCodeInput(value: string): string {
  return normalizeCheckoutVoucherCode(value);
}

function toDateTimeLocal(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toIsoDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

export function voucherDraftFromDto(voucher: AdminVoucherDto): VoucherFormDraft {
  return {
    code: voucher.code,
    name: voucher.name,
    discountType: voucher.discountType,
    discountValue: voucher.discountValue,
    applicability: voucher.applicability,
    customerEligibility: voucher.customerEligibility,
    startsAt: toDateTimeLocal(voucher.startsAt),
    endsAt: toDateTimeLocal(voucher.endsAt),
    maxDiscountVnd: voucher.maxDiscountVnd ?? '',
    minOrderVnd: voucher.minOrderVnd ?? '',
    usageLimit: voucher.usageLimit === null ? '' : String(voucher.usageLimit),
    perCustomerLimit: voucher.perCustomerLimit === null ? '' : String(voucher.perCustomerLimit),
    status: voucher.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  };
}

export function buildVoucherPayload(draft: VoucherFormDraft): Record<string, unknown> {
  const optionalNumber = (value: string) => (value.trim() === '' ? null : value.trim());
  return {
    code: normalizeVoucherCodeInput(draft.code),
    name: draft.name.trim(),
    discountType: draft.discountType,
    discountValue: draft.discountValue.trim(),
    applicability: draft.applicability,
    customerEligibility: draft.customerEligibility,
    maxDiscountVnd: optionalNumber(draft.maxDiscountVnd),
    minOrderVnd: optionalNumber(draft.minOrderVnd),
    usageLimit: optionalNumber(draft.usageLimit),
    perCustomerLimit: optionalNumber(draft.perCustomerLimit),
    status: draft.status,
    startsAt: toIsoDateTime(draft.startsAt),
    endsAt: toIsoDateTime(draft.endsAt),
  };
}
