import type { TFunction } from 'i18next';
import type { CheckoutLocalityOption, CheckoutWardOption } from '../api';
import { isContactPhone } from '../lib/contact-phone';

export type AddressDraft = {
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
  wardCode: string;
};

type AddressField = keyof AddressDraft;

export function validateAddress(
  address: AddressDraft,
  localities: CheckoutLocalityOption[],
  wards: CheckoutWardOption[],
  t: TFunction<'account'>,
): Partial<Record<AddressField, string>> {
  const errors: Partial<Record<AddressField, string>> = {};
  if (!address.recipientName.trim() || address.recipientName.trim().length > 100) {
    errors.recipientName = t('address.recipientNameError');
  }
  if (!isContactPhone(address.phone)) {
    errors.phone = t('address.phoneError');
  }
  if (!address.streetAddress.trim() || address.streetAddress.trim().length > 300) {
    errors.streetAddress = t('address.streetAddressError');
  }
  if (!address.localityId || !localities.some((locality) => locality.id === address.localityId)) {
    errors.localityId = t('address.localityError');
  }
  if (!address.wardCode || !wards.some((ward) => ward.code === address.wardCode)) {
    errors.wardCode = t('address.wardError');
  }
  return errors;
}
