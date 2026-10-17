import type { UserDocument, UserRole } from '../models/User.js';

export interface AccountDto {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive?: boolean;
  createdAt?: string;
}

export function toAccountDto(
  user: UserDocument,
  options: { includeStatus?: boolean } = {},
): AccountDto {
  const dto: AccountDto = {
    id: String(user._id),
    email: user.email,
    displayName: user.displayName,
    role: user.role,
  };

  if (options.includeStatus) {
    dto.isActive = user.isActive;
    dto.createdAt = user.createdAt.toISOString();
  }

  return dto;
}
