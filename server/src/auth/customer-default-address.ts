import { isContactPhone } from '../shipping/contact-phone.js';
import { Types } from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import type { UserDocument } from '../models/User.js';
import { findCommuneWard } from '../shipping/commune-ward-catalog.js';
import { AuthError } from './errors.js';

export interface CustomerDefaultShippingAddress {
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
  wardCode: string;
}

type CustomerDefaultShippingAddressResponse = Omit<CustomerDefaultShippingAddress, 'wardCode'> & {
  wardCode?: string;
};

function readAddressText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng kiểm tra lại địa chỉ giao hàng.');
  }
  const text = value.trim();
  if (!text || text.length > maxLength || /[^\u0020-\u007e\u0080-\uffff]/.test(text)) {
    throw new AuthError(400, 'INVALID_INPUT', `${field} phải có từ 1 đến ${maxLength} ký tự.`);
  }
  return text;
}

export function parseCustomerDefaultShippingAddress(value: unknown): CustomerDefaultShippingAddress {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng kiểm tra lại địa chỉ giao hàng.');
  }

  const input = value as Record<string, unknown>;
  const allowedKeys = ['recipientName', 'phone', 'streetAddress', 'localityId', 'wardCode'];
  if (
    Object.keys(input).some((key) => !allowedKeys.includes(key)) ||
    typeof input.localityId !== 'string' ||
    !Types.ObjectId.isValid(input.localityId) ||
    typeof input.wardCode !== 'string' ||
    !/^\d{5}$/u.test(input.wardCode)
  ) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng chọn tỉnh/thành và phường/xã hợp lệ.');
  }

  const phone = readAddressText(input.phone, 'Số liên hệ', 40);
  if (!isContactPhone(phone))
    throw new AuthError(400, 'INVALID_INPUT', 'Số liên hệ cần có từ 9 đến 15 chữ số.');
  return {
    recipientName: readAddressText(input.recipientName, 'Tên người nhận', 100),
    phone,
    streetAddress: readAddressText(input.streetAddress, 'Địa chỉ', 300),
    localityId: new Types.ObjectId(input.localityId).toHexString(),
    wardCode: input.wardCode,
  };
}

export async function saveCustomerDefaultShippingAddress(
  user: UserDocument,
  value: unknown,
): Promise<CustomerDefaultShippingAddress> {
  if (user.role !== 'CUSTOMER') {
    throw new AuthError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.');
  }

  const address = parseCustomerDefaultShippingAddress(value);
  const catalogVersion = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).lean().exec();
  if (!catalogVersion) {
    throw new AuthError(503, 'LOCALITY_CATALOG_UNAVAILABLE', 'Danh sách tỉnh/thành hiện chưa sẵn sàng.');
  }
  const locality = await AdministrativeLocality.findOne({
    _id: new Types.ObjectId(address.localityId),
    catalogVersionId: catalogVersion._id,
    level: 'PROVINCE',
  })
    .select({ sourceLocalityCode: 1 })
    .lean()
    .exec();
  if (!locality) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng chọn tỉnh/thành đang có trong danh sách.');
  }
  if (!findCommuneWard(locality.sourceLocalityCode, address.wardCode)) {
    throw new AuthError(400, 'INVALID_INPUT', 'Phường/xã không thuộc tỉnh/thành đã chọn.');
  }

  user.defaultShippingAddress = address;
  await user.save();
  return address;
}

export function getCustomerDefaultShippingAddress(
  user: UserDocument,
): CustomerDefaultShippingAddressResponse | null {
  if (user.role !== 'CUSTOMER') {
    throw new AuthError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.');
  }
  const address = user.defaultShippingAddress;
  return address
    ? {
        recipientName: address.recipientName,
        phone: address.phone,
        streetAddress: address.streetAddress,
        localityId: address.localityId,
        ...(address.wardCode ? { wardCode: address.wardCode } : {}),
      }
    : null;
}
