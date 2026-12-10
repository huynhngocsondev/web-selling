import type { UserDocument } from '../models/User.js';
import User from '../models/User.js';
import { AuthError } from './errors.js';
import { hashPassword, MAX_PASSWORD_BYTES, verifyPassword } from './password.js';

function passwordInput(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value, 'utf8') > MAX_PASSWORD_BYTES
  ) {
    throw new AuthError(400, 'INVALID_INPUT', 'Mật khẩu không hợp lệ hoặc vượt quá giới hạn cho phép.');
  }
  return value;
}

export async function changeOwnPassword(user: UserDocument, value: unknown): Promise<number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng kiểm tra lại thông tin đã nhập.');
  }

  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => key !== 'currentPassword' && key !== 'newPassword')) {
    throw new AuthError(400, 'INVALID_INPUT', 'Vui lòng kiểm tra lại thông tin đã nhập.');
  }

  const currentPassword = passwordInput(input.currentPassword);
  const newPassword = passwordInput(input.newPassword);
  const currentUser = await User.findById(user._id).select('+passwordHash +authVersion').exec();

  if (!currentUser || !currentUser.isActive || currentUser.authVersion !== user.authVersion) {
    throw new AuthError(
      401,
      'ACCOUNT_UNAVAILABLE',
      'Phiên đã hết hạn hoặc tài khoản không còn hoạt động. Vui lòng đăng nhập lại.',
    );
  }

  if (!(await verifyPassword(currentUser.passwordHash, currentPassword))) {
    throw new AuthError(401, 'CURRENT_PASSWORD_INVALID', 'Mật khẩu hiện tại không đúng.');
  }

  const passwordHash = await hashPassword(newPassword);
  const updatedUser = await User.findOneAndUpdate(
    {
      _id: currentUser._id,
      isActive: true,
      authVersion: currentUser.authVersion,
      passwordHash: currentUser.passwordHash,
    },
    {
      $set: { passwordHash },
      $inc: { authVersion: 1 },
    },
    { returnDocument: 'after', runValidators: true },
  )
    .select('+authVersion')
    .exec();

  if (!updatedUser) {
    throw new AuthError(
      409,
      'PASSWORD_CHANGE_CONFLICT',
      'Tài khoản vừa thay đổi. Hãy tải lại trang và thử lại.',
    );
  }

  return updatedUser.authVersion;
}
