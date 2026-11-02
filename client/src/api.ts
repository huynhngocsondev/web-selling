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
import { isCartDto, type CartDto } from './cart/cart-state.js';

export type {
  ApiHealthResponse,
  ApiResult,
  DatabaseReadinessResponse,
  DatabaseStatus,
  DemoResponse,
} from './api-response.js';
export type { CartDto, CartLineDto, CartOwner } from './cart/cart-state.js';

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

export interface ManagedAccountsPage {
  accounts: ManagedAccount[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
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
  shippingGroupId?: string | null;
}

export interface CheckoutLocalityOption {
  id: string;
  code: string;
  name: string;
  available: boolean;
  baseFeeVnd: string | null;
}

export interface CheckoutLocalitiesResponse {
  catalogVersion: { id: string; sourceVersion: string; effectiveDate: unknown };
  localities: CheckoutLocalityOption[];
}

export interface CheckoutQuoteLine {
  lineId: string;
  variantId: string;
  sku: string;
  productName: string;
  productSlug: string;
  attributes: Record<string, string>;
  quantity: string;
  unitPriceVnd: string;
  lineTotalVnd: string;
  availableQuantity: string;
  shippingGroup: {
    id: string;
    code: string;
    name: string;
    perUnitSurchargeVnd: string;
    quantityCharged: string;
    surchargeTotalVnd: string;
  };
}

export interface CheckoutQuoteResponse {
  cartId: string;
  cartVersion: number;
  lines: CheckoutQuoteLine[];
  shippingAddress: { recipientName: string; phone: string; streetAddress: string };
  locality: { id: string; sourceLocalityCode: string; name: string; catalogVersionId: string };
  baseFeeVnd: string;
  groupSurchargeVnd: string;
  shippingFeeVnd: string;
  subtotalVnd: string;
  totalVnd: string;
  revisions: Record<string, unknown>;
  quoteFingerprint: string;
}

export interface ShippingGroupDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  perUnitSurchargeVnd: string;
  isActive: boolean;
  revision: number;
}

export interface ShippingGroupsPage {
  groups: ShippingGroupDto[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface AdminShippingLocality {
  id: string;
  sourceLocalityCode: string;
  name: string;
  level: string;
  rate: { id: string; baseFeeVnd: string; isServed: boolean; revision: number } | null;
}

export interface AdminShippingLocalitiesResponse {
  available: boolean;
  code?: string;
  catalogVersion?: { id: string; publisher: string; version: string; effectiveDate: unknown; checksumSha256: string };
  localities: AdminShippingLocality[];
}

export type OrderStatus = 'PENDING_PAYMENT' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPING' | 'COMPLETED' | 'CANCELLED';

export interface OrderItemSnapshot {
  id: string;
  variantId: string;
  productName: string;
  sku: string;
  attributes: Record<string, string>;
  unitPriceVnd: string;
  quantity: string;
  lineTotalVnd: string;
  shippingGroup: {
    code: string;
    name: string;
    perUnitSurchargeVnd: string;
    quantityCharged: string;
    surchargeTotalVnd: string;
  };
}

export interface OrderSnapshot {
  id: string;
  orderCode: string;
  status: OrderStatus;
  version: number;
  createdAt: string;
  paymentExpiresAt: string;
  subtotalVnd: string;
  shippingFeeVnd: string;
  totalVnd: string;
  shippingAddress: {
    recipientName: string;
    phone: string;
    streetAddress: string;
    localityId: string;
    localityCode: string;
    localityName: string;
    catalogVersionId: string;
  };
  shippingRateSnapshot: {
    localityId: string;
    localityCode: string;
    localityName: string;
    catalogVersionId: string;
    baseFeeVnd: string;
    groupSurchargeVnd: string;
    totalShippingFeeVnd: string;
    rateRevision: number;
    groupRevisions: unknown[];
    assignmentRevisions: unknown[];
  };
  items: OrderItemSnapshot[];
  statusHistory: Array<{ status: OrderStatus; at: string; actorId: string | null; reason: string | null }>;
  paymentSummary: null;
  refundSummary: null;
  shippingEligible?: boolean;
  completionEligible?: boolean;
}

export interface OrderListResponse {
  orders: OrderSnapshot[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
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

export type InventoryOpeningStatus = 'OPENING_PENDING' | 'OPENING_RECORDED';
export type InventoryVoucherStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';
export type InventoryMovementKind = 'OPENING_BALANCE' | 'RECEIPT' | 'ISSUE' | 'ADJUSTMENT' | 'REVERSAL' | 'RESERVATION' | 'RESERVATION_RELEASE';

export interface InventoryBalanceItem {
  variantId: string;
  sku: string;
  productName: string;
  attributes: Record<string, string>;
  variantActive: boolean;
  openingStatus: InventoryOpeningStatus;
  onHand: string | null;
  reserved: string | null;
  available: string | null;
}

export interface InventoryMovementItem {
  id: string;
  sku: string;
  kind: InventoryMovementKind;
  deltaOnHand: string;
  deltaReserved: string;
  onHandAfter: string;
  reservedAfter: string;
  voucherId: string;
  voucherLineId: string;
  actor: { id: string; displayName: string };
  createdAt: string;
  reason: string | null;
}

export interface InventoryVoucherLine {
  id: string;
  variantId: string;
  skuSnapshot: string;
  quantity: string;
  countSource: string;
  note: string;
}

export interface InventoryOpeningVoucher {
  id: string;
  version: number;
  receiptCode: string;
  kind: 'OPENING_BALANCE';
  status: InventoryVoucherStatus;
  receivedAt: string;
  createdBy: string;
  postedBy: string | null;
  postedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  note: string;
  lines: InventoryVoucherLine[];
  createdAt: string;
  updatedAt: string;
}

export interface InventoryReceiptVoucher extends Omit<InventoryOpeningVoucher, 'kind'> {
  kind: 'RECEIPT';
}

export interface InventoryIssueVoucher {
  id: string;
  version: number;
  issueCode: string;
  status: InventoryVoucherStatus;
  issuedAt: string;
  createdBy: string;
  postedBy: string | null;
  postedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  note: string;
  lines: InventoryIssueLine[];
  createdAt: string;
  updatedAt: string;
}

export interface InventoryAdjustmentLine {
  id: string;
  variantId: string;
  skuSnapshot: string;
  quantity: string;
  direction: 'INCREASE' | 'DECREASE';
  physicalGoodsConfirmed: boolean;
}

export interface InventoryAdjustmentVoucher {
  id: string;
  version: number;
  adjustmentCode: string;
  kind: 'COUNT_ADJUSTMENT' | 'REVERSAL';
  status: InventoryVoucherStatus;
  reason: string;
  sourceVoucherId: string | null;
  sourceLineId: string | null;
  createdBy: string;
  postedBy: string | null;
  postedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  lines: InventoryAdjustmentLine[];
  createdAt: string;
  updatedAt: string;
}

export interface InventoryIssueLine {
  id: string;
  variantId: string;
  skuSnapshot: string;
  quantity: string;
  note: string;
}

export class AuthApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly retryAfter?: string,
    readonly details?: unknown,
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
    const headers = new Headers(init.headers);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    response = await fetch(authUrl(path), {
      ...init,
      credentials: 'include',
      headers,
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
      ? (body as { error?: { code?: unknown; message?: unknown; details?: unknown } }).error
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
      payload?.details,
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

async function cartResponse(path: string, init: RequestInit = {}): Promise<CartDto> {
  const method = init.method?.toUpperCase() ?? 'GET';
  const headers = new Headers(init.headers);
  if (method !== 'GET' && method !== 'HEAD') headers.set('X-CSRF-Token', await ensureCsrfToken());
  const body = await authRequest<unknown>(path, { ...init, headers });
  if (!isCartDto(body)) {
    throw new AuthApiError('Backend trả về thông tin giỏ hàng không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body;
}

export function getCart(): Promise<CartDto> {
  return cartResponse('/api/cart');
}

export function putCartItem(input: {
  variantId: string;
  expectedOwner: CartDto['owner'];
  expectedCartId: string;
  expectedVersion: number;
  quantity: string;
}): Promise<CartDto> {
  const { variantId, ...payload } = input;
  return cartResponse(`/api/cart/items/${encodeURIComponent(variantId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function putCartItems(input: {
  expectedOwner: CartDto['owner'];
  expectedCartId: string;
  expectedVersion: number;
  items: Array<{ variantId: string; quantity: string }>;
}): Promise<CartDto> {
  return cartResponse('/api/cart/items', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function deleteCartItem(input: {
  variantId: string;
  expectedOwner: CartDto['owner'];
  expectedCartId: string;
  expectedVersion: number;
}): Promise<CartDto> {
  const { variantId, ...payload } = input;
  return cartResponse(`/api/cart/items/${encodeURIComponent(variantId)}`, {
    method: 'DELETE',
    body: JSON.stringify(payload),
  });
}

const decimalIntegerPattern = /^(0|[1-9]\d*)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCheckoutLocality(value: unknown): value is CheckoutLocalityOption {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.code === 'string' && typeof value.name === 'string' &&
    typeof value.available === 'boolean' &&
    (value.baseFeeVnd === null || (typeof value.baseFeeVnd === 'string' && decimalIntegerPattern.test(value.baseFeeVnd)));
}

function isCheckoutLocalities(value: unknown): value is CheckoutLocalitiesResponse {
  return isRecord(value) && isRecord(value.catalogVersion) && typeof value.catalogVersion.id === 'string' &&
    typeof value.catalogVersion.sourceVersion === 'string' && Array.isArray(value.localities) && value.localities.every(isCheckoutLocality);
}

function isCheckoutQuoteLine(value: unknown): value is CheckoutQuoteLine {
  if (!isRecord(value) || !isRecord(value.shippingGroup) || !isRecord(value.attributes)) return false;
  const group = value.shippingGroup;
  const moneyFields = ['unitPriceVnd', 'lineTotalVnd', 'quantity', 'availableQuantity'];
  const groupMoneyFields = ['perUnitSurchargeVnd', 'quantityCharged', 'surchargeTotalVnd'];
  return typeof value.lineId === 'string' && typeof value.variantId === 'string' && typeof value.sku === 'string' &&
    typeof value.productName === 'string' && typeof value.productSlug === 'string' &&
    Object.values(value.attributes).every((item) => typeof item === 'string') &&
    moneyFields.every((field) => typeof value[field] === 'string' && decimalIntegerPattern.test(value[field] as string)) &&
    typeof value.shippingGroup.id === 'string' && typeof value.shippingGroup.code === 'string' &&
    typeof value.shippingGroup.name === 'string' &&
    groupMoneyFields.every((field) => typeof group[field] === 'string' && decimalIntegerPattern.test(group[field] as string));
}

function isCheckoutQuote(value: unknown): value is CheckoutQuoteResponse {
  if (!isRecord(value) || !isRecord(value.shippingAddress) || !isRecord(value.locality) || !isRecord(value.revisions)) return false;
  const moneyFields = ['baseFeeVnd', 'groupSurchargeVnd', 'shippingFeeVnd', 'subtotalVnd', 'totalVnd'];
  return typeof value.cartId === 'string' && Number.isSafeInteger(value.cartVersion) &&
    Array.isArray(value.lines) && value.lines.length > 0 && value.lines.every(isCheckoutQuoteLine) &&
    typeof value.shippingAddress.recipientName === 'string' && typeof value.shippingAddress.phone === 'string' &&
    typeof value.shippingAddress.streetAddress === 'string' && typeof value.locality.id === 'string' &&
    typeof value.locality.sourceLocalityCode === 'string' && typeof value.locality.name === 'string' &&
    typeof value.locality.catalogVersionId === 'string' &&
    moneyFields.every((field) => typeof value[field] === 'string' && decimalIntegerPattern.test(value[field] as string)) &&
    typeof value.quoteFingerprint === 'string' && /^[a-f0-9]{64}$/.test(value.quoteFingerprint);
}

export async function getCheckoutLocalities(): Promise<CheckoutLocalitiesResponse> {
  const result = await authRequest<unknown>('/api/checkout/localities');
  if (!isCheckoutLocalities(result)) throw new AuthApiError('Danh sách tỉnh/thành trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return result;
}

export async function requestCheckoutQuote(input: {
  expectedCartId: string;
  expectedCartVersion: number;
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
}): Promise<CheckoutQuoteResponse> {
  const body = await authRequest<unknown>('/api/checkout/quote', {
    method: 'POST',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: JSON.stringify(input),
  });
  if (!isCheckoutQuote(body)) throw new AuthApiError('Báo giá trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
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
    (variant.shippingGroupId === undefined || variant.shippingGroupId === null || typeof variant.shippingGroupId === 'string') &&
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

function isObjectIdString(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value);
}

function isInt64String(value: unknown, allowZero = true): value is string {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) return false;
  try {
    const parsed = BigInt(value);
    return parsed <= 9_223_372_036_854_775_807n && (allowZero || parsed > 0n);
  } catch {
    return false;
  }
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isInventoryVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isInventoryBalanceItem(value: unknown): value is InventoryBalanceItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (!isObjectIdString(item.variantId) || typeof item.sku !== 'string' || typeof item.productName !== 'string' ||
      typeof item.variantActive !== 'boolean' ||
      (item.openingStatus !== 'OPENING_PENDING' && item.openingStatus !== 'OPENING_RECORDED') ||
      typeof item.attributes !== 'object' || item.attributes === null || Array.isArray(item.attributes) ||
      !Object.values(item.attributes as Record<string, unknown>).every((attribute) => typeof attribute === 'string')) return false;
  if (item.openingStatus === 'OPENING_PENDING') {
    return item.onHand === null && item.reserved === null && item.available === null;
  }
  return isInt64String(item.onHand) && isInt64String(item.reserved) && isInt64String(item.available);
}

function isInventoryMovementItem(value: unknown): value is InventoryMovementItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  const actor = item.actor as Record<string, unknown> | null;
  return isObjectIdString(item.id) && typeof item.sku === 'string' &&
    ['OPENING_BALANCE', 'RECEIPT', 'ISSUE', 'ADJUSTMENT', 'REVERSAL'].includes(String(item.kind)) &&
    typeof item.deltaOnHand === 'string' && /^-?(0|[1-9]\d*)$/.test(item.deltaOnHand) &&
    typeof item.deltaReserved === 'string' && /^-?(0|[1-9]\d*)$/.test(item.deltaReserved) &&
    isInt64String(item.onHandAfter) && isInt64String(item.reservedAfter) &&
    isObjectIdString(item.voucherId) && isObjectIdString(item.voucherLineId) &&
    Boolean(actor && isObjectIdString(actor.id) && typeof actor.displayName === 'string') &&
    isIsoDate(item.createdAt) && (item.reason === null || typeof item.reason === 'string');
}

function isInventoryVoucherLine(value: unknown): value is InventoryVoucherLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Record<string, unknown>;
  return isObjectIdString(line.id) && isObjectIdString(line.variantId) && typeof line.skuSnapshot === 'string' &&
    isInt64String(line.quantity) && typeof line.countSource === 'string' && typeof line.note === 'string';
}

function isInventoryOpeningVoucher(value: unknown): value is InventoryOpeningVoucher {
  if (!value || typeof value !== 'object') return false;
  const voucher = value as Record<string, unknown>;
  return isObjectIdString(voucher.id) && isInventoryVersion(voucher.version) && typeof voucher.receiptCode === 'string' && voucher.kind === 'OPENING_BALANCE' &&
    ['DRAFT', 'POSTED', 'CANCELLED'].includes(String(voucher.status)) && isIsoDate(voucher.receivedAt) &&
    isObjectIdString(voucher.createdBy) && (voucher.postedBy === null || isObjectIdString(voucher.postedBy)) &&
    (voucher.postedAt === null || isIsoDate(voucher.postedAt)) &&
    (voucher.cancelledBy === null || isObjectIdString(voucher.cancelledBy)) &&
    (voucher.cancelledAt === null || isIsoDate(voucher.cancelledAt)) &&
    (voucher.cancelReason === null || typeof voucher.cancelReason === 'string') && typeof voucher.note === 'string' &&
    Array.isArray(voucher.lines) && voucher.lines.every(isInventoryVoucherLine) &&
    isIsoDate(voucher.createdAt) && isIsoDate(voucher.updatedAt);
}

function isInventoryReceiptVoucher(value: unknown): value is InventoryReceiptVoucher {
  if (!value || typeof value !== 'object') return false;
  const voucher = value as Record<string, unknown>;
  return isObjectIdString(voucher.id) && isInventoryVersion(voucher.version) && typeof voucher.receiptCode === 'string' && voucher.kind === 'RECEIPT' &&
    ['DRAFT', 'POSTED', 'CANCELLED'].includes(String(voucher.status)) && isIsoDate(voucher.receivedAt) &&
    isObjectIdString(voucher.createdBy) && (voucher.postedBy === null || isObjectIdString(voucher.postedBy)) &&
    (voucher.postedAt === null || isIsoDate(voucher.postedAt)) &&
    (voucher.cancelledBy === null || isObjectIdString(voucher.cancelledBy)) &&
    (voucher.cancelledAt === null || isIsoDate(voucher.cancelledAt)) &&
    (voucher.cancelReason === null || typeof voucher.cancelReason === 'string') && typeof voucher.note === 'string' &&
    Array.isArray(voucher.lines) && voucher.lines.every(isInventoryVoucherLine) &&
    isIsoDate(voucher.createdAt) && isIsoDate(voucher.updatedAt);
}

function isInventoryIssueVoucher(value: unknown): value is InventoryIssueVoucher {
  if (!value || typeof value !== 'object') return false;
  const voucher = value as Record<string, unknown>;
  return isObjectIdString(voucher.id) && isInventoryVersion(voucher.version) && typeof voucher.issueCode === 'string' &&
    ['DRAFT', 'POSTED', 'CANCELLED'].includes(String(voucher.status)) && isIsoDate(voucher.issuedAt) &&
    isObjectIdString(voucher.createdBy) && (voucher.postedBy === null || isObjectIdString(voucher.postedBy)) &&
    (voucher.postedAt === null || isIsoDate(voucher.postedAt)) &&
    (voucher.cancelledBy === null || isObjectIdString(voucher.cancelledBy)) &&
    (voucher.cancelledAt === null || isIsoDate(voucher.cancelledAt)) &&
    (voucher.cancelReason === null || typeof voucher.cancelReason === 'string') && typeof voucher.note === 'string' &&
    Array.isArray(voucher.lines) && voucher.lines.every(isInventoryIssueLine) &&
    isIsoDate(voucher.createdAt) && isIsoDate(voucher.updatedAt);
}

function isInventoryIssueLine(value: unknown): value is InventoryIssueLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Record<string, unknown>;
  return isObjectIdString(line.id) && isObjectIdString(line.variantId) && typeof line.skuSnapshot === 'string' &&
    isInt64String(line.quantity, false) && typeof line.note === 'string';
}

function isInventoryAdjustmentLine(value: unknown): value is InventoryAdjustmentLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Record<string, unknown>;
  return isObjectIdString(line.id) && isObjectIdString(line.variantId) && typeof line.skuSnapshot === 'string' &&
    isInt64String(line.quantity, false) && (line.direction === 'INCREASE' || line.direction === 'DECREASE') &&
    typeof line.physicalGoodsConfirmed === 'boolean';
}

function isInventoryAdjustmentVoucher(value: unknown): value is InventoryAdjustmentVoucher {
  if (!value || typeof value !== 'object') return false;
  const voucher = value as Record<string, unknown>;
  return isObjectIdString(voucher.id) && isInventoryVersion(voucher.version) && typeof voucher.adjustmentCode === 'string' &&
    (voucher.kind === 'COUNT_ADJUSTMENT' || voucher.kind === 'REVERSAL') &&
    ['DRAFT', 'POSTED', 'CANCELLED'].includes(String(voucher.status)) && typeof voucher.reason === 'string' &&
    (voucher.sourceVoucherId === null || isObjectIdString(voucher.sourceVoucherId)) &&
    (voucher.sourceLineId === null || isObjectIdString(voucher.sourceLineId)) &&
    isObjectIdString(voucher.createdBy) && (voucher.postedBy === null || isObjectIdString(voucher.postedBy)) &&
    (voucher.postedAt === null || isIsoDate(voucher.postedAt)) &&
    (voucher.cancelledBy === null || isObjectIdString(voucher.cancelledBy)) &&
    (voucher.cancelledAt === null || isIsoDate(voucher.cancelledAt)) &&
    (voucher.cancelReason === null || typeof voucher.cancelReason === 'string') &&
    Array.isArray(voucher.lines) && voucher.lines.every(isInventoryAdjustmentLine) &&
    isIsoDate(voucher.createdAt) && isIsoDate(voucher.updatedAt);
}

function isInventoryPage<T>(value: unknown, itemValidator: (item: unknown) => item is T): value is CatalogPage<T> {
  return isCatalogPage(value, itemValidator);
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

function isShippingGroup(value: unknown): value is ShippingGroupDto {
  return isRecord(value) && typeof value.id === 'string' && typeof value.code === 'string' &&
    typeof value.name === 'string' && (value.description === null || typeof value.description === 'string') &&
    typeof value.perUnitSurchargeVnd === 'string' && decimalIntegerPattern.test(value.perUnitSurchargeVnd) &&
    typeof value.isActive === 'boolean' && Number.isSafeInteger(value.revision);
}

function isAdminShippingLocality(value: unknown): value is AdminShippingLocality {
  if (!isRecord(value)) return false;
  const rate = value.rate;
  return typeof value.id === 'string' && typeof value.sourceLocalityCode === 'string' &&
    typeof value.name === 'string' && typeof value.level === 'string' &&
    (rate === null || isRecord(rate) && typeof rate.id === 'string' && typeof rate.baseFeeVnd === 'string' &&
      decimalIntegerPattern.test(rate.baseFeeVnd) && typeof rate.isServed === 'boolean' && Number.isSafeInteger(rate.revision));
}

async function shippingAdminMutation<T>(path: string, method: 'POST' | 'PATCH', payload: unknown, validator: (value: unknown) => value is T): Promise<T> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(path, {
    method,
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(payload),
  });
  if (!validator(body)) throw new AuthApiError('Backend trả về cấu hình giao hàng không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export async function getAdminShippingGroups(): Promise<ShippingGroupDto[]> {
  const body = await authRequest<unknown>('/api/admin/shipping/groups');
  if (!isRecord(body) || !Array.isArray(body.groups) || !body.groups.every(isShippingGroup)) {
    throw new AuthApiError('Danh sách nhóm vận chuyển không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.groups;
}

export async function getAdminShippingGroupsPage(filters: { q?: string; isActive?: boolean; page?: number; limit?: 10 | 20 | 50 } = {}): Promise<ShippingGroupsPage> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query.set(key, String(value));
  const body = await authRequest<unknown>(`/api/admin/shipping/groups?${query.toString()}`);
  if (!isRecord(body) || !Array.isArray(body.groups) || !body.groups.every(isShippingGroup) ||
      !Number.isSafeInteger(body.page) || !Number.isSafeInteger(body.pageSize) ||
      !Number.isSafeInteger(body.totalItems) || !Number.isSafeInteger(body.totalPages)) {
    throw new AuthApiError('Danh sách nhóm vận chuyển không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as ShippingGroupsPage;
}

export function saveAdminShippingGroup(input: {
  code?: string;
  name?: string;
  description?: string | null;
  perUnitSurchargeVnd: string;
  isActive: boolean;
  expectedRevision?: number;
}, id?: string): Promise<{ group: ShippingGroupDto }> {
  const path = id ? `/api/admin/shipping/groups/${encodeURIComponent(id)}` : '/api/admin/shipping/groups';
  return shippingAdminMutation(path, id ? 'PATCH' : 'POST', input, (value): value is { group: ShippingGroupDto } =>
    isRecord(value) && isShippingGroup(value.group));
}

export async function getAdminShippingLocalities(): Promise<AdminShippingLocalitiesResponse> {
  const body = await authRequest<unknown>('/api/admin/shipping/localities');
  if (!isRecord(body) || typeof body.available !== 'boolean' || !Array.isArray(body.localities) || !body.localities.every(isAdminShippingLocality)) {
    throw new AuthApiError('Danh sách khu vực giao hàng không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  if (body.available && (!isRecord(body.catalogVersion) || typeof body.catalogVersion.id !== 'string' ||
      typeof body.catalogVersion.publisher !== 'string' || typeof body.catalogVersion.version !== 'string' ||
      typeof body.catalogVersion.checksumSha256 !== 'string')) {
    throw new AuthApiError('Thông tin phiên bản danh sách địa phương không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as AdminShippingLocalitiesResponse;
}

export function saveAdminShippingRate(input: {
  localityId?: string;
  baseFeeVnd: string;
  isServed: boolean;
  expectedRevision?: number;
}, id?: string): Promise<{ rate: { id: string; localityId: string; baseFeeVnd: string; isServed: boolean; revision: number } }> {
  const path = id ? `/api/admin/shipping/rates/${encodeURIComponent(id)}` : '/api/admin/shipping/rates';
  return shippingAdminMutation(path, id ? 'PATCH' : 'POST', input, (value): value is { rate: { id: string; localityId: string; baseFeeVnd: string; isServed: boolean; revision: number } } => {
    if (!isRecord(value) || !isRecord(value.rate)) return false;
    return typeof value.rate.id === 'string' && typeof value.rate.localityId === 'string' &&
      typeof value.rate.baseFeeVnd === 'string' && decimalIntegerPattern.test(value.rate.baseFeeVnd) &&
      typeof value.rate.isServed === 'boolean' && Number.isSafeInteger(value.rate.revision);
  });
}

const orderStatuses = new Set<OrderStatus>(['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING', 'SHIPPING', 'COMPLETED', 'CANCELLED']);

function isOrderItemSnapshot(value: unknown): value is OrderItemSnapshot {
  if (!isRecord(value) || !isRecord(value.attributes) || !isRecord(value.shippingGroup)) return false;
  const group = value.shippingGroup;
  const decimalFields = ['unitPriceVnd', 'quantity', 'lineTotalVnd'];
  const feeFields = ['perUnitSurchargeVnd', 'quantityCharged', 'surchargeTotalVnd'];
  return typeof value.id === 'string' && typeof value.variantId === 'string' &&
    typeof value.productName === 'string' && typeof value.sku === 'string' &&
    Object.values(value.attributes).every((item) => typeof item === 'string') &&
    decimalFields.every((field) => typeof value[field] === 'string' && decimalIntegerPattern.test(value[field] as string)) &&
    typeof group.code === 'string' && typeof group.name === 'string' &&
    feeFields.every((field) => typeof group[field] === 'string' && decimalIntegerPattern.test(group[field] as string));
}

function isOrderSnapshot(value: unknown): value is OrderSnapshot {
  if (!isRecord(value) || !isRecord(value.shippingAddress) || !isRecord(value.shippingRateSnapshot)) return false;
  const shippingAddress = value.shippingAddress;
  const shippingRateSnapshot = value.shippingRateSnapshot;
  const addressFields = ['recipientName', 'phone', 'streetAddress', 'localityId', 'localityCode', 'localityName', 'catalogVersionId'];
  const rateFields = ['localityId', 'localityCode', 'localityName', 'catalogVersionId'];
  const amounts = ['subtotalVnd', 'shippingFeeVnd', 'totalVnd'];
  return typeof value.id === 'string' && typeof value.orderCode === 'string' &&
    typeof value.status === 'string' && orderStatuses.has(value.status as OrderStatus) &&
    Number.isSafeInteger(value.version) && typeof value.createdAt === 'string' && typeof value.paymentExpiresAt === 'string' &&
    amounts.every((field) => typeof value[field] === 'string' && decimalIntegerPattern.test(value[field] as string)) &&
    addressFields.every((field) => typeof shippingAddress[field] === 'string') &&
    rateFields.every((field) => typeof shippingRateSnapshot[field] === 'string') &&
    ['baseFeeVnd', 'groupSurchargeVnd', 'totalShippingFeeVnd'].every((field) => typeof shippingRateSnapshot[field] === 'string' && decimalIntegerPattern.test(shippingRateSnapshot[field] as string)) &&
    Number.isSafeInteger(shippingRateSnapshot.rateRevision) && Array.isArray(shippingRateSnapshot.groupRevisions) &&
    Array.isArray(shippingRateSnapshot.assignmentRevisions) && Array.isArray(value.items) && value.items.every(isOrderItemSnapshot) &&
    Array.isArray(value.statusHistory) && value.statusHistory.every((entry) => isRecord(entry) && typeof entry.status === 'string' && orderStatuses.has(entry.status as OrderStatus) && typeof entry.at === 'string') &&
    value.paymentSummary === null && value.refundSummary === null &&
    (value.shippingEligible === undefined || typeof value.shippingEligible === 'boolean') &&
    (value.completionEligible === undefined || typeof value.completionEligible === 'boolean');
}

function isOrderListResponse(value: unknown): value is OrderListResponse {
  return isRecord(value) && Array.isArray(value.orders) && value.orders.every(isOrderSnapshot) &&
    Number.isSafeInteger(value.page) && Number.isSafeInteger(value.limit) &&
    Number.isSafeInteger(value.totalItems) && Number.isSafeInteger(value.totalPages);
}

function orderQuery(filters: { page?: number; limit?: number; status?: OrderStatus; q?: string; from?: string; to?: string } = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query.set(key, String(value));
  return query.size ? `?${query.toString()}` : '';
}

export async function getCustomerOrders(filters: { page?: number; limit?: number; status?: OrderStatus; q?: string; from?: string; to?: string } = {}): Promise<OrderListResponse> {
  const body = await authRequest<unknown>(`/api/orders${orderQuery(filters)}`);
  if (!isOrderListResponse(body)) throw new AuthApiError('Danh sách đơn hàng trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export async function getCustomerOrder(orderId: string): Promise<OrderSnapshot> {
  const body = await authRequest<unknown>(`/api/orders/${encodeURIComponent(orderId)}`);
  if (!isRecord(body) || !isOrderSnapshot(body.order)) throw new AuthApiError('Chi tiết đơn hàng trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.order;
}

export async function cancelCustomerOrder(orderId: string, expectedVersion: number): Promise<{ status: 'CANCELLED'; reason: 'CUSTOMER_REQUEST'; idempotent: boolean }> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ expectedVersion }),
  });
  if (!isRecord(body) || body.status !== 'CANCELLED' || body.reason !== 'CUSTOMER_REQUEST' || typeof body.idempotent !== 'boolean') {
    throw new AuthApiError('Kết quả hủy đơn trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as { status: 'CANCELLED'; reason: 'CUSTOMER_REQUEST'; idempotent: boolean };
}

export async function getAdminOrders(filters: { page?: number; limit?: number; status?: OrderStatus; q?: string; from?: string; to?: string } = {}): Promise<OrderListResponse> {
  const body = await authRequest<unknown>(`/api/admin/orders${orderQuery(filters)}`);
  if (!isOrderListResponse(body)) throw new AuthApiError('Danh sách đơn hàng quản trị trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export async function getAdminOrder(orderId: string): Promise<OrderSnapshot> {
  const body = await authRequest<unknown>(`/api/admin/orders/${encodeURIComponent(orderId)}`);
  if (!isRecord(body) || !isOrderSnapshot(body.order)) throw new AuthApiError('Chi tiết đơn hàng quản trị trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.order;
}

export async function updateAdminOrderStatus(orderId: string, expectedVersion: number, toStatus: 'PROCESSING' | 'SHIPPING' | 'COMPLETED'): Promise<OrderSnapshot> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ expectedVersion, toStatus }),
  });
  if (!isRecord(body) || !isOrderSnapshot(body.order)) throw new AuthApiError('Trạng thái đơn hàng trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.order;
}

async function inventoryRequest<T>(path: string, validator: (value: unknown) => value is T): Promise<T> {
  const body = await authRequest<unknown>(path);
  if (!validator(body)) throw new AuthApiError('Backend trả về dữ liệu kho không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

async function inventoryMutation<T>(path: string, method: 'POST' | 'PATCH', payload: unknown, validator: (value: unknown) => value is T): Promise<T> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(path, {
    method,
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(payload),
  });
  if (!validator(body)) throw new AuthApiError('Backend trả về dữ liệu kho không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

function inventoryBalancePath(scope: 'admin' | 'staff', filters: {
  q?: string;
  openingStatus?: InventoryOpeningStatus;
  variantActive?: boolean;
  page?: number;
} = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) query.set(key, String(value));
  }
  return `/api/${scope}/inventory/balances${query.size ? `?${query.toString()}` : ''}`;
}

function inventoryMovementPath(scope: 'admin' | 'staff', filters: {
  sku?: string;
  kind?: InventoryMovementKind;
  from?: string;
  to?: string;
  page?: number;
} = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  return `/api/${scope}/inventory/movements${query.size ? `?${query.toString()}` : ''}`;
}

export function getAdminInventoryBalances(filters: Parameters<typeof inventoryBalancePath>[1] = {}): Promise<CatalogPage<InventoryBalanceItem>> {
  return inventoryRequest(inventoryBalancePath('admin', filters), (value): value is CatalogPage<InventoryBalanceItem> =>
    isInventoryPage(value, isInventoryBalanceItem));
}

export function getStaffInventoryBalances(filters: Parameters<typeof inventoryBalancePath>[1] = {}): Promise<CatalogPage<InventoryBalanceItem>> {
  return inventoryRequest(inventoryBalancePath('staff', filters), (value): value is CatalogPage<InventoryBalanceItem> =>
    isInventoryPage(value, isInventoryBalanceItem));
}

export function getAdminInventoryMovements(filters: Parameters<typeof inventoryMovementPath>[1] = {}): Promise<CatalogPage<InventoryMovementItem>> {
  return inventoryRequest(inventoryMovementPath('admin', filters), (value): value is CatalogPage<InventoryMovementItem> =>
    isInventoryPage(value, isInventoryMovementItem));
}

export function getStaffInventoryMovements(filters: Parameters<typeof inventoryMovementPath>[1] = {}): Promise<CatalogPage<InventoryMovementItem>> {
  return inventoryRequest(inventoryMovementPath('staff', filters), (value): value is CatalogPage<InventoryMovementItem> =>
    isInventoryPage(value, isInventoryMovementItem));
}

export function getOpeningBalances(filters: { q?: string; status?: InventoryVoucherStatus; from?: string; to?: string; page?: number } = {}): Promise<CatalogPage<InventoryOpeningVoucher>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) query.set(key, String(value));
  }
  const path = `/api/admin/inventory/opening-balances${query.size ? `?${query.toString()}` : ''}`;
  return inventoryRequest(path, (value): value is CatalogPage<InventoryOpeningVoucher> =>
    isInventoryPage(value, isInventoryOpeningVoucher));
}

export async function getOpeningBalance(voucherId: string): Promise<InventoryOpeningVoucher> {
  const body = await inventoryRequest(`/api/admin/inventory/opening-balances/${encodeURIComponent(voucherId)}`,
    (value): value is { voucher: InventoryOpeningVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryOpeningVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

export async function saveOpeningBalance(input: {
  version?: number;
  receivedAt?: string;
  note?: string;
  lines: Array<{ variantId: string; quantity: string; countSource: string; note?: string }>;
}, voucherId?: string): Promise<InventoryOpeningVoucher> {
  const body = await inventoryMutation(
    voucherId ? `/api/admin/inventory/opening-balances/${encodeURIComponent(voucherId)}` : '/api/admin/inventory/opening-balances',
    voucherId ? 'PATCH' : 'POST',
    input,
    (value): value is { voucher: InventoryOpeningVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryOpeningVoucher((value as { voucher?: unknown }).voucher)),
  );
  return body.voucher;
}

export async function postOpeningBalance(voucherId: string): Promise<InventoryOpeningVoucher> {
  const body = await inventoryMutation(`/api/admin/inventory/opening-balances/${encodeURIComponent(voucherId)}/post`, 'POST', {},
    (value): value is { voucher: InventoryOpeningVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryOpeningVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

export async function cancelOpeningBalance(voucherId: string, version: number, reason?: string): Promise<InventoryOpeningVoucher> {
  const body = await inventoryMutation(`/api/admin/inventory/opening-balances/${encodeURIComponent(voucherId)}/cancel`, 'POST', { reason, version },
    (value): value is { voucher: InventoryOpeningVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryOpeningVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

function receiptPath(scope: 'admin' | 'staff', filters: { q?: string; status?: InventoryVoucherStatus; from?: string; to?: string; page?: number } = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  return `/api/${scope}/inventory/receipts${query.size ? `?${query.toString()}` : ''}`;
}

export function getInventoryReceipts(scope: 'admin' | 'staff', filters: { q?: string; status?: InventoryVoucherStatus; from?: string; to?: string; page?: number } = {}): Promise<CatalogPage<InventoryReceiptVoucher>> {
  return inventoryRequest(receiptPath(scope, filters), (value): value is CatalogPage<InventoryReceiptVoucher> =>
    isInventoryPage(value, isInventoryReceiptVoucher));
}

export async function getInventoryReceipt(scope: 'admin' | 'staff', receiptId: string): Promise<InventoryReceiptVoucher> {
  const body = await inventoryRequest(`${receiptPath(scope)}/${encodeURIComponent(receiptId)}`,
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

export async function saveInventoryReceipt(
  scope: 'admin' | 'staff',
  input: { version?: number; receivedAt?: string; note?: string; lines: Array<{ variantId: string; quantity: string; note?: string }> },
  receiptId?: string,
): Promise<InventoryReceiptVoucher> {
  const body = await inventoryMutation(
    receiptId ? `${receiptPath(scope)}/${encodeURIComponent(receiptId)}` : receiptPath(scope),
    receiptId ? 'PATCH' : 'POST',
    input,
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher)),
  );
  return body.voucher;
}

export async function postInventoryReceipt(scope: 'admin' | 'staff', receiptId: string): Promise<InventoryReceiptVoucher> {
  const body = await inventoryMutation(`${receiptPath(scope)}/${encodeURIComponent(receiptId)}/post`, 'POST', {},
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

export async function cancelInventoryReceipt(scope: 'admin' | 'staff', receiptId: string, version: number, reason?: string): Promise<InventoryReceiptVoucher> {
  const body = await inventoryMutation(`${receiptPath(scope)}/${encodeURIComponent(receiptId)}/cancel`, 'POST', { reason, version },
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

function issuePath(scope: 'admin' | 'staff', filters: { q?: string; status?: InventoryVoucherStatus; from?: string; to?: string; page?: number } = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  return `/api/${scope}/inventory/issues${query.size ? `?${query.toString()}` : ''}`;
}

export function getInventoryIssues(scope: 'admin' | 'staff', filters: { q?: string; status?: InventoryVoucherStatus; from?: string; to?: string; page?: number } = {}): Promise<CatalogPage<InventoryIssueVoucher>> {
  return inventoryRequest(issuePath(scope, filters), (value): value is CatalogPage<InventoryIssueVoucher> =>
    isInventoryPage(value, isInventoryIssueVoucher));
}

export async function getInventoryIssue(scope: 'admin' | 'staff', issueId: string): Promise<InventoryIssueVoucher> {
  const body = await inventoryRequest(`${issuePath(scope)}/${encodeURIComponent(issueId)}`,
    (value): value is { voucher: InventoryIssueVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryIssueVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

export async function saveInventoryIssue(
  scope: 'admin' | 'staff',
  input: { version?: number; issuedAt?: string; note?: string; lines: Array<{ variantId: string; quantity: string; note?: string }> },
  issueId?: string,
): Promise<InventoryIssueVoucher> {
  const body = await inventoryMutation(
    issueId ? `${issuePath(scope)}/${encodeURIComponent(issueId)}` : issuePath(scope),
    issueId ? 'PATCH' : 'POST',
    input,
    (value): value is { voucher: InventoryIssueVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryIssueVoucher((value as { voucher?: unknown }).voucher)),
  );
  return body.voucher;
}

export async function postInventoryIssue(scope: 'admin' | 'staff', issueId: string): Promise<InventoryIssueVoucher> {
  const body = await inventoryMutation(`${issuePath(scope)}/${encodeURIComponent(issueId)}/post`, 'POST', {},
    (value): value is { voucher: InventoryIssueVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryIssueVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

export async function cancelInventoryIssue(scope: 'admin' | 'staff', issueId: string, version: number, reason?: string): Promise<InventoryIssueVoucher> {
  const body = await inventoryMutation(`${issuePath(scope)}/${encodeURIComponent(issueId)}/cancel`, 'POST', { reason, version },
    (value): value is { voucher: InventoryIssueVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryIssueVoucher((value as { voucher?: unknown }).voucher)));
  return body.voucher;
}

export function getInventoryAdjustments(filters: { q?: string; status?: InventoryVoucherStatus; kind?: 'COUNT_ADJUSTMENT' | 'REVERSAL'; from?: string; to?: string; page?: number } = {}): Promise<CatalogPage<InventoryAdjustmentVoucher>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  const path = `/api/admin/inventory/adjustments${query.size ? `?${query.toString()}` : ''}`;
  return inventoryRequest(path, (value): value is CatalogPage<InventoryAdjustmentVoucher> =>
    isInventoryPage(value, isInventoryAdjustmentVoucher));
}

export async function getInventoryAdjustment(adjustmentId: string): Promise<InventoryAdjustmentVoucher> {
  const body = await inventoryRequest(`/api/admin/inventory/adjustments/${encodeURIComponent(adjustmentId)}`,
    (value): value is { adjustment: InventoryAdjustmentVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryAdjustmentVoucher((value as { adjustment?: unknown }).adjustment)));
  return body.adjustment;
}

export async function saveInventoryAdjustment(input: {
  version?: number;
  kind: 'COUNT_ADJUSTMENT' | 'REVERSAL';
  reason: string;
  sourceVoucherId?: string;
  sourceLineId?: string;
  lines: Array<{ variantId: string; quantity: string; direction: 'INCREASE' | 'DECREASE'; physicalGoodsConfirmed?: boolean }>;
}, adjustmentId?: string): Promise<InventoryAdjustmentVoucher> {
  const body = await inventoryMutation(
    adjustmentId ? `/api/admin/inventory/adjustments/${encodeURIComponent(adjustmentId)}` : '/api/admin/inventory/adjustments',
    adjustmentId ? 'PATCH' : 'POST',
    input,
    (value): value is { adjustment: InventoryAdjustmentVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryAdjustmentVoucher((value as { adjustment?: unknown }).adjustment)),
  );
  return body.adjustment;
}

export async function postInventoryAdjustment(adjustmentId: string): Promise<InventoryAdjustmentVoucher> {
  const body = await inventoryMutation(`/api/admin/inventory/adjustments/${encodeURIComponent(adjustmentId)}/post`, 'POST', {},
    (value): value is { adjustment: InventoryAdjustmentVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryAdjustmentVoucher((value as { adjustment?: unknown }).adjustment)));
  return body.adjustment;
}

export async function cancelInventoryAdjustment(adjustmentId: string, version: number, reason?: string): Promise<InventoryAdjustmentVoucher> {
  const body = await inventoryMutation(`/api/admin/inventory/adjustments/${encodeURIComponent(adjustmentId)}/cancel`, 'POST', { reason, version },
    (value): value is { adjustment: InventoryAdjustmentVoucher } =>
      Boolean(value && typeof value === 'object' && isInventoryAdjustmentVoucher((value as { adjustment?: unknown }).adjustment)));
  return body.adjustment;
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
  q?: string;
  page?: number;
  limit?: number;
} = {}): Promise<ManagedAccountsPage> {
  const query = new URLSearchParams();
  if (filters.role) query.set('role', filters.role);
  if (filters.isActive !== undefined) query.set('isActive', String(filters.isActive));
  if (filters.q) query.set('q', filters.q);
  if (filters.page !== undefined) query.set('page', String(filters.page));
  if (filters.limit !== undefined) query.set('limit', String(filters.limit));
  const suffix = query.size ? `?${query.toString()}` : '';
  const body = await authRequest<unknown>(`/api/auth/admin/accounts${suffix}`);
  if (!isRecord(body) || !Array.isArray(body.accounts) || !body.accounts.every(isManagedAccount) ||
      !Number.isSafeInteger(body.page) || !Number.isSafeInteger(body.limit) ||
      !Number.isSafeInteger(body.totalItems) || !Number.isSafeInteger(body.totalPages)) {
    throw new AuthApiError('Backend trả về danh sách tài khoản không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as ManagedAccountsPage;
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
