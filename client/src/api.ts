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

export interface CatalogCategory {
  id: string;
  name: string;
  parentId: string | null;
  isActive?: boolean;
  canReceiveChild?: boolean;
  children: CatalogCategory[];
}

export interface CatalogImage {
  url: string;
  altText: string;
}

export interface CatalogVariant {
  id: string;
  sku: string;
  attributes: Record<string, string>;
  priceVnd: string;
  isActive: boolean;
}

export interface CatalogProductSummary {
  id: string;
  name: string;
  productCode: string;
  slug: string;
  categoryId: string;
  businessStatus: 'ACTIVE' | 'DISCONTINUED';
  images: CatalogImage[];
  startingPriceVnd: string | null;
  hasPriceRange: boolean;
}

export interface CatalogProduct extends CatalogProductSummary {
  description: string;
  variants: CatalogVariant[];
}

export interface CatalogPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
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

function isCatalogCategory(value: unknown): value is CatalogCategory {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string' && typeof item.name === 'string' &&
    (item.parentId === undefined || item.parentId === null || typeof item.parentId === 'string') &&
    (item.isActive === undefined || typeof item.isActive === 'boolean') &&
    (item.canReceiveChild === undefined || typeof item.canReceiveChild === 'boolean') &&
    Array.isArray(item.children) && item.children.every(isCatalogCategory);
}

function isCatalogImage(value: unknown): value is CatalogImage {
  if (!value || typeof value !== 'object') return false;
  const image = value as Record<string, unknown>;
  return typeof image.url === 'string' && typeof image.altText === 'string';
}

function isCatalogVariant(value: unknown): value is CatalogVariant {
  if (!value || typeof value !== 'object') return false;
  const variant = value as Record<string, unknown>;
  return typeof variant.id === 'string' && typeof variant.sku === 'string' &&
    typeof variant.priceVnd === 'string' && typeof variant.isActive === 'boolean' &&
    typeof variant.attributes === 'object' && variant.attributes !== null && !Array.isArray(variant.attributes);
}

function isCatalogProduct(value: unknown): value is CatalogProduct {
  if (!value || typeof value !== 'object') return false;
  const product = value as Record<string, unknown>;
  return typeof product.id === 'string' && typeof product.name === 'string' &&
    typeof product.productCode === 'string' && typeof product.slug === 'string' &&
    typeof product.categoryId === 'string' &&
    (product.businessStatus === 'ACTIVE' || product.businessStatus === 'DISCONTINUED') &&
    Array.isArray(product.images) && product.images.every(isCatalogImage) &&
    (product.startingPriceVnd === null || typeof product.startingPriceVnd === 'string') &&
    typeof product.hasPriceRange === 'boolean' &&
    typeof product.description === 'string' && Array.isArray(product.variants) && product.variants.every(isCatalogVariant);
}

function isCatalogProductSummary(value: unknown): value is CatalogProductSummary {
  if (!value || typeof value !== 'object') return false;
  const product = value as Record<string, unknown>;
  return typeof product.id === 'string' && typeof product.name === 'string' &&
    typeof product.productCode === 'string' && typeof product.slug === 'string' &&
    typeof product.categoryId === 'string' &&
    (product.businessStatus === 'ACTIVE' || product.businessStatus === 'DISCONTINUED') &&
    Array.isArray(product.images) && product.images.every(isCatalogImage) &&
    (product.startingPriceVnd === null || typeof product.startingPriceVnd === 'string') &&
    typeof product.hasPriceRange === 'boolean';
}

async function catalogRequest<T>(path: string, validator: (value: unknown) => value is T, init: RequestInit = {}): Promise<T> {
  const body = await authRequest<unknown>(path, init);
  if (!validator(body)) throw new AuthApiError('Backend trả về dữ liệu danh mục không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

function isCatalogPage<T>(value: unknown, itemValidator: (item: unknown) => item is T): value is CatalogPage<T> {
  if (!value || typeof value !== 'object') return false;
  const page = value as Record<string, unknown>;
  return Array.isArray(page.items) && page.items.every(itemValidator) &&
    Number.isSafeInteger(page.page) && Number.isSafeInteger(page.pageSize) &&
    Number.isSafeInteger(page.totalItems) && Number.isSafeInteger(page.totalPages);
}

export async function getCatalogCategories(): Promise<CatalogCategory[]> {
  const body = await catalogRequest('/api/catalog/categories', (value): value is { categories: CatalogCategory[] } =>
    Boolean(value && typeof value === 'object' && Array.isArray((value as { categories?: unknown }).categories) &&
      (value as { categories: unknown[] }).categories.every(isCatalogCategory)));
  return body.categories;
}

export async function getCatalogProducts(filters: {
  q?: string;
  categoryId?: string;
  sort?: 'name' | 'price';
  direction?: 'asc' | 'desc';
  page?: number;
} = {}): Promise<CatalogPage<CatalogProductSummary>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  const suffix = query.size ? `?${query.toString()}` : '';
  return catalogRequest(`/api/catalog/products${suffix}`, (value): value is CatalogPage<CatalogProductSummary> =>
    isCatalogPage(value, isCatalogProductSummary));
}

export async function getCatalogProduct(slug: string): Promise<CatalogProduct> {
  const body = await catalogRequest(`/api/catalog/products/${encodeURIComponent(slug)}`,
    (value): value is { product: CatalogProduct } =>
      Boolean(value && typeof value === 'object' && isCatalogProduct((value as { product?: unknown }).product)));
  return body.product;
}

async function catalogMutation<T>(path: string, method: 'POST' | 'PATCH', payload: unknown, validator: (value: unknown) => value is T): Promise<T> {
  const csrfToken = await ensureCsrfToken();
  return catalogRequest(path, validator, {
    method,
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(payload),
  });
}

export async function getAdminCatalogCategories(): Promise<CatalogCategory[]> {
  const body = await catalogRequest('/api/admin/catalog/categories', (value): value is { categories: CatalogCategory[] } =>
    Boolean(value && typeof value === 'object' && Array.isArray((value as { categories?: unknown }).categories) &&
      (value as { categories: unknown[] }).categories.every(isCatalogCategory)));
  return body.categories;
}

export async function getAdminCatalogProducts(filters: {
  q?: string;
  categoryId?: string;
  businessStatus?: 'ACTIVE' | 'DISCONTINUED';
  variantActive?: boolean;
  page?: number;
} = {}): Promise<CatalogPage<CatalogProduct>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  const suffix = query.size ? `?${query.toString()}` : '';
  return catalogRequest(`/api/admin/catalog/products${suffix}`, (value): value is CatalogPage<CatalogProduct> =>
    isCatalogPage(value, isCatalogProduct));
}

export async function getAdminCatalogProduct(id: string): Promise<CatalogProduct> {
  const body = await catalogRequest(`/api/admin/catalog/products/${encodeURIComponent(id)}`,
    (value): value is { product: CatalogProduct } =>
      Boolean(value && typeof value === 'object' && isCatalogProduct((value as { product?: unknown }).product)));
  return body.product;
}

export async function saveAdminCategory(input: { name?: string; parentId?: string | null; isActive?: boolean }, id?: string): Promise<CatalogCategory> {
  const body = await catalogMutation(id ? `/api/admin/catalog/categories/${encodeURIComponent(id)}` : '/api/admin/catalog/categories', id ? 'PATCH' : 'POST', input,
    (value): value is { category: CatalogCategory } => Boolean(value && typeof value === 'object' && isCatalogCategory((value as { category?: unknown }).category)));
  return body.category;
}

export async function saveAdminProduct(input: Record<string, unknown>, id?: string): Promise<CatalogProduct> {
  const body = await catalogMutation(id ? `/api/admin/catalog/products/${encodeURIComponent(id)}` : '/api/admin/catalog/products', id ? 'PATCH' : 'POST', input,
    (value): value is { product: CatalogProduct } => Boolean(value && typeof value === 'object' && isCatalogProduct((value as { product?: unknown }).product)));
  return body.product;
}

export async function saveAdminVariant(productId: string, input: Record<string, unknown>, id?: string): Promise<CatalogVariant> {
  const body = await catalogMutation(id ? `/api/admin/catalog/variants/${encodeURIComponent(id)}` : `/api/admin/catalog/products/${encodeURIComponent(productId)}/variants`, id ? 'PATCH' : 'POST', input,
    (value): value is { variant: CatalogVariant } => Boolean(value && typeof value === 'object' && isCatalogVariant((value as { variant?: unknown }).variant)));
  return body.variant;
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
