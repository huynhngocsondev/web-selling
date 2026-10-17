import mongoose from 'mongoose';
import User, { type UserDocument } from '../models/User.js';
import { canonicalEmail, displayNameValue, passwordValue } from './account-service.js';
import { AuthError } from './errors.js';
import { hashPassword } from './password.js';

export async function createStaffAccount(value: unknown): Promise<UserDocument> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng kiểm tra lại thông tin đã nhập.');
  }
  const input = value as Record<string, unknown>;
  const allowedKeys = ['email', 'displayName', 'password', 'role'];
  if (Object.keys(input).some((key) => !allowedKeys.includes(key))) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng kiểm tra lại thông tin đã nhập.');
  }

  const email = canonicalEmail(input.email);
  const displayName = displayNameValue(input.displayName);
  const passwordHash = await hashPassword(passwordValue(input.password));
  return User.create({
    email,
    displayName,
    passwordHash,
    role: 'STAFF',
    isActive: true,
    isInitialAdmin: false,
    authVersion: 0,
  });
}

export async function listManagedAccounts(filters: {
  role?: unknown;
  isActive?: unknown;
}): Promise<UserDocument[]> {
  const query: Record<string, unknown> = { role: { $in: ['CUSTOMER', 'STAFF'] } };

  if (filters.role !== undefined) {
    if (filters.role !== 'CUSTOMER' && filters.role !== 'STAFF') {
      throw new AuthError(400, 'INVALID_INPUT', 'Bộ lọc vai trò không hợp lệ.');
    }
    query.role = filters.role;
  }

  if (filters.isActive !== undefined) {
    if (filters.isActive !== 'true' && filters.isActive !== 'false') {
      throw new AuthError(400, 'INVALID_INPUT', 'Bộ lọc trạng thái không hợp lệ.');
    }
    query.isActive = filters.isActive === 'true';
  }

  return User.find(query).sort({ createdAt: -1 });
}

export async function setManagedAccountStatus(
  userId: string,
  value: unknown,
): Promise<UserDocument> {
  if (!mongoose.isValidObjectId(userId)) {
    throw new AuthError(404, 'ACCOUNT_NOT_FOUND', 'Không tìm thấy tài khoản.');
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== 'isActive') ||
    typeof (value as Record<string, unknown>).isActive !== 'boolean'
  ) {
    throw new AuthError(400, 'INVALID_INPUT', 'Trạng thái tài khoản không hợp lệ.');
  }

  const desiredStatus = (value as { isActive: boolean }).isActive;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const updated = await User.findOneAndUpdate(
      {
        _id: userId,
        role: { $in: ['CUSTOMER', 'STAFF'] },
        isActive: { $ne: desiredStatus },
      },
      {
        $set: { isActive: desiredStatus },
        $inc: { authVersion: 1 },
      },
      { returnDocument: 'after', runValidators: true },
    ).select('+authVersion');
    if (updated) return updated;

    const current = await User.findById(userId).select('+authVersion');
    if (!current) throw new AuthError(404, 'ACCOUNT_NOT_FOUND', 'Không tìm thấy tài khoản.');
    if (current.role === 'ADMIN') {
      throw new AuthError(403, 'FORBIDDEN', 'Không thể thay đổi trạng thái tài khoản ADMIN.');
    }
    if (current.role !== 'CUSTOMER' && current.role !== 'STAFF') {
      throw new AuthError(403, 'FORBIDDEN', 'Không thể thay đổi trạng thái tài khoản này.');
    }
    if (current.isActive === desiredStatus) return current;
  }

  throw new AuthError(409, 'ACCOUNT_STATUS_CONFLICT', 'Trạng thái tài khoản vừa thay đổi. Tải lại rồi thử lại.');
}
