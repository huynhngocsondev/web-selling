import {
  decodeApiResponse,
  isApiHealthResponse,
  isDatabaseReadinessResponse,
  isDemoResponse,
  type ApiResponseValidator,
  type ApiHealthResponse,
  type ApiResult,
  type DatabaseReadinessResponse,
  type DemoResponse,
} from './api-response.js';

export type {
  ApiHealthResponse,
  ApiResult,
  DatabaseReadinessResponse,
  DatabaseStatus,
  DemoResponse,
} from './api-response.js';

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
let csrfTokenInMemory: string | null = null;
const authInvalidationListeners = new Set<(code: string) => void>();

export interface AuthAccount {
  id: string;
  email: string;
  displayName: string;
  role: 'CUSTOMER' | 'STAFF' | 'ADMIN';
}

export interface ManagedAccount extends AuthAccount {
  isActive: boolean;
  createdAt: string;
}

export class AuthApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'AuthApiError';
  }
}

function authUrl(path: string): string {
  if (!apiBaseUrl) {
    throw new AuthApiError('Thiếu VITE_API_BASE_URL trong cấu hình frontend.', 0, 'CONFIGURATION_ERROR');
  }
  return `${apiBaseUrl.replace(/\/$/, '')}${path}`;
}

async function authRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(authUrl(path), {
      ...init,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new AuthApiError('Chưa kết nối được. Kiểm tra kết nối rồi thử lại.', 0, 'NETWORK_ERROR');
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    if (response.status === 204) return undefined as T;
    throw new AuthApiError('Backend trả về phản hồi không hợp lệ.', response.status, 'INVALID_RESPONSE');
  }

  if (!response.ok) {
    const payload = typeof body === 'object' && body !== null
      ? (body as { error?: { code?: unknown; message?: unknown } }).error
      : undefined;
    const code = typeof payload?.code === 'string' ? payload.code : undefined;
    if (
      response.status === 401 &&
      (code === 'AUTHENTICATION_REQUIRED' || code === 'ACCOUNT_UNAVAILABLE')
    ) {
      clearAuthMemory();
      for (const listener of authInvalidationListeners) listener(code);
    }
    throw new AuthApiError(
      typeof payload?.message === 'string'
        ? payload.message
        : `Không thể hoàn tất yêu cầu (HTTP ${response.status}).`,
      response.status,
      code,
      response.headers.get('retry-after') ?? undefined,
    );
  }

  return body as T;
}

function isAuthAccount(value: unknown): value is AuthAccount {
  if (typeof value !== 'object' || value === null) return false;
  const account = value as Record<string, unknown>;
  return typeof account.id === 'string' &&
    typeof account.email === 'string' &&
    typeof account.displayName === 'string' &&
    (account.role === 'CUSTOMER' || account.role === 'STAFF' || account.role === 'ADMIN');
}

function isManagedAccount(value: unknown): value is ManagedAccount {
  return isAuthAccount(value) && typeof (value as ManagedAccount).isActive === 'boolean' &&
    typeof (value as ManagedAccount).createdAt === 'string';
}

async function ensureCsrfToken(): Promise<string> {
  if (csrfTokenInMemory) return csrfTokenInMemory;
  const body = await authRequest<{ csrfToken?: unknown }>('/api/auth/csrf');
  if (typeof body.csrfToken !== 'string' || body.csrfToken.length < 32) {
    throw new AuthApiError('Backend chưa cấp được mã bảo vệ. Vui lòng thử lại.', 0, 'INVALID_RESPONSE');
  }
  csrfTokenInMemory = body.csrfToken;
  return csrfTokenInMemory;
}

export function clearAuthMemory(): void {
  csrfTokenInMemory = null;
}

export function subscribeToAuthInvalidation(listener: (code: string) => void): () => void {
  authInvalidationListeners.add(listener);
  return () => authInvalidationListeners.delete(listener);
}

export function getCsrfTokenInMemory(): string | null {
  return csrfTokenInMemory;
}

export async function registerAccount(input: {
  email: string;
  displayName: string;
  password: string;
}): Promise<AuthAccount> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<{ user?: unknown }>('/api/auth/register', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(input),
  });
  if (!isAuthAccount(body.user)) {
    throw new AuthApiError('Backend trả về thông tin tài khoản không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.user;
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<{ user: AuthAccount; csrfToken: string }> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<{ user?: unknown; csrfToken?: unknown }>('/api/auth/login', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(input),
  });
  if (!isAuthAccount(body.user) || typeof body.csrfToken !== 'string') {
    throw new AuthApiError('Backend trả về thông tin đăng nhập không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  csrfTokenInMemory = body.csrfToken;
  return { user: body.user, csrfToken: body.csrfToken };
}

export async function getCurrentAccount(): Promise<AuthAccount> {
  const body = await authRequest<{ user?: unknown }>('/api/auth/me');
  if (!isAuthAccount(body.user)) {
    throw new AuthApiError('Backend trả về thông tin tài khoản không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.user;
}

export async function logoutAccount(): Promise<void> {
  const csrfToken = await ensureCsrfToken();
  await authRequest<void>('/api/auth/logout', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
  });
  clearAuthMemory();
}

export async function createStaffAccount(input: {
  email: string;
  displayName: string;
  password: string;
}): Promise<AuthAccount> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<{ user?: unknown }>('/api/auth/admin/staff', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(input),
  });
  if (!isAuthAccount(body.user)) {
    throw new AuthApiError('Backend trả về thông tin nhân viên không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.user;
}

export async function getManagedAccounts(filters: {
  role?: 'CUSTOMER' | 'STAFF';
  isActive?: boolean;
} = {}): Promise<ManagedAccount[]> {
  const query = new URLSearchParams();
  if (filters.role) query.set('role', filters.role);
  if (filters.isActive !== undefined) query.set('isActive', String(filters.isActive));
  const suffix = query.size ? `?${query.toString()}` : '';
  const body = await authRequest<{ accounts?: unknown }>(`/api/auth/admin/accounts${suffix}`);
  if (!Array.isArray(body.accounts) || !body.accounts.every(isManagedAccount)) {
    throw new AuthApiError('Backend trả về danh sách tài khoản không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.accounts;
}

export async function setManagedAccountStatus(
  userId: string,
  isActive: boolean,
): Promise<ManagedAccount> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<{ account?: unknown }>(`/api/auth/admin/accounts/${encodeURIComponent(userId)}/status`, {
    method: 'PATCH',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ isActive }),
  });
  if (!isManagedAccount(body.account)) {
    throw new AuthApiError('Backend trả về trạng thái tài khoản không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.account;
}

async function getJson<T>(
  path: string,
  validator: ApiResponseValidator<T>,
): Promise<ApiResult<T>> {
  if (!apiBaseUrl) {
    return {
      ok: false,
      message: 'Thiếu VITE_API_BASE_URL trong cấu hình frontend.',
    };
  }

  try {
    const response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}${path}`, {
      headers: { Accept: 'application/json' },
    });
    return await decodeApiResponse(response, validator);
  } catch {
    return {
      ok: false,
      message: 'Không gọi được backend. Kiểm tra server và VITE_API_BASE_URL.',
    };
  }
}

export function getDemoResponse(): Promise<ApiResult<DemoResponse>> {
  return getJson('/api/demo', isDemoResponse);
}

export function getApiHealth(): Promise<ApiResult<ApiHealthResponse>> {
  return getJson('/api/health', isApiHealthResponse);
}

export function getDatabaseReadiness(): Promise<ApiResult<DatabaseReadinessResponse>> {
  return getJson('/api/health/database', isDatabaseReadinessResponse);
}
