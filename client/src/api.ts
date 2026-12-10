import {
  decodeApiResponse,
  isApiHealthResponse,
  isDatabaseReadinessResponse,
  isDemoResponse,
  isVercelProtectedResponse,
  type ApiResponseValidator,
  type ApiHealthResponse,
  type ApiResult,
  type DatabaseReadinessResponse,
  type DemoResponse,
} from './api-response.js';
import { isCartDto, type CartDto } from './cart/cart-state.js';
import {
  isRecentlyViewedMergeResponseDto,
  isRecentlyViewedResponseDto,
  isSavedProductProjection,
  isWishlistPageDto,
  isWishlistStatusResponseDto,
} from './customer-products/dto.js';
import {
  isCustomerPaymentSummaryDto,
  isCustomerRefundSummaryDto,
  type CustomerPaymentSummaryDto,
  type CustomerRefundSummaryDto,
} from './orders/payment-dto.js';
import {
  isAdminOrderFinancialSummaryDto,
  type AdminOrderFinancialSummaryDto,
} from './orders/admin-financial-dto.js';
import {
  isInventoryMovementItem,
  type InventoryMovementItem,
  type InventoryMovementKind,
} from './inventory/movement-dto.js';
import i18n from './i18n';

export type {
  ApiHealthResponse,
  ApiResult,
  DatabaseReadinessResponse,
  DatabaseStatus,
  DemoResponse,
} from './api-response.js';
export type { CartDto, CartLineDto, CartOwner } from './cart/cart-state.js';
export type { CustomerPaymentSummaryDto, CustomerRefundSummaryDto } from './orders/payment-dto.js';
export type {
  AdminOrderFinancialSummaryDto,
  AdminFinancialRefundRecordDto,
} from './orders/admin-financial-dto.js';
export type { InventoryMovementItem, InventoryMovementKind } from './inventory/movement-dto.js';

const apiBaseUrl = (import.meta.env?.VITE_API_BASE_URL ?? '').trim().replace(/\/$/, '');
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
  isArchived?: boolean;
  lastArchivedAt?: string | null;
  lastArchivedBy?: string | null;
  lastRestoredAt?: string | null;
  lastRestoredBy?: string | null;
  canReceiveChild?: boolean;
  children: CatalogCategory[];
}

export interface AdminSelectableProductCategory {
  id: string;
  name: string;
  parentId: string;
  parentName: string;
  path: string;
}

export interface CatalogImage {
  url: string;
  altText: string;
}

export interface CatalogVariant {
  colorHex?: string;
  id: string;
  sku: string;
  attributes: Record<string, string>;
  attributeLabels?: Record<string, string>;
  priceVnd: string;
  isActive: boolean;
  availability?: 'AVAILABLE' | 'OUT_OF_STOCK' | 'STOCK_NOT_CONFIRMED';
  isArchived?: boolean;
  lastArchivedAt?: string;
  lastArchivedBy?: string;
  lastRestoredAt?: string;
  lastRestoredBy?: string;
  shippingGroupId?: string | null;
  image?: CatalogImage | null;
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

export interface CheckoutWardOption {
  code: string;
  name: string;
}

export interface CustomerDefaultShippingAddress {
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
  wardCode?: string;
}

export type CheckoutPaymentMethod = 'COD' | 'VNPAY';

export interface CheckoutPaymentCapability {
  method: CheckoutPaymentMethod;
  providerId?: string | null;
  available: boolean;
  reasonCode: string | null;
}

export interface CheckoutPaymentCapabilitiesResponse {
  methods: CheckoutPaymentCapability[];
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
    demoOnly?: boolean;
    perUnitSurchargeVnd: string;
    quantityCharged: string;
    surchargeTotalVnd: string;
  };
}

export interface CheckoutQuoteResponse {
  cartId: string;
  cartVersion: number;
  lines: CheckoutQuoteLine[];
  shippingAddress: {
    recipientName: string;
    phone: string;
    streetAddress: string;
    wardCode: string;
    wardName: string;
  };
  locality: {
    id: string;
    sourceLocalityCode: string;
    name: string;
    catalogVersionId: string;
    demoOnly?: boolean;
  };
  baseFeeVnd: string;
  groupSurchargeVnd: string;
  shippingFeeVnd: string;
  subtotalVnd: string;
  discountVnd: string;
  voucherCode: string | null;
  voucherId: string | null;
  voucherType: string | null;
  voucherValue: string | null;
  voucherApplicability: string | null;
  voucherAppliedLines: Array<{
    orderItemId: string;
    productId: string | null;
    quantity: string;
    eligibleSubtotalVnd: string;
    discountAllocationVnd: string;
  }>;
  totalVnd: string;
  revisions: Record<string, unknown>;
  quoteFingerprint: string;
}

export interface ShippingGroupDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  demoOnly?: boolean;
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
  rate: { id: string; baseFeeVnd: string; isServed: boolean; demoOnly?: boolean; revision: number } | null;
}

export interface AdminShippingLocalitiesResponse {
  available: boolean;
  code?: string;
  catalogVersion?: {
    id: string;
    publisher: string;
    version: string;
    effectiveDate: unknown;
    checksumSha256: string;
  };
  localities: AdminShippingLocality[];
}

export type OrderStatus =
  'PENDING_PAYMENT' | 'CONFIRMED' | 'PROCESSING' | 'SHIPPING' | 'COMPLETED' | 'CANCELLED';

export interface OrderItemSnapshot {
  id: string;
  variantId: string;
  productId?: string;
  productSlug?: string;
  /** Current catalog image for display; not an order-time snapshot. */
  imageUrl?: string | null;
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
  demoOnly?: boolean;
  status: OrderStatus;
  version: number;
  createdAt: string;
  deliveredAt?: string | null;
  deliveryFailure?: { reason: string; actorId: string; at: string } | null;
  deadlinePolicyVersion: '008_V1' | 'COD_V1' | null;
  simulationProviderId?: 'LOCAL_SIMULATOR' | null;
  paymentExpiresAt: string | null;
  paymentDueAt: string | null;
  verificationEndsAt: string | null;
  subtotalVnd: string;
  shippingFeeVnd: string;
  discountVnd: string;
  voucherCode: string | null;
  totalVnd: string;
  shippingAddress: {
    recipientName: string;
    phone: string;
    streetAddress: string;
    wardCode?: string;
    wardName?: string;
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
  paymentSummary: CustomerPaymentSummaryDto | null;
  refundSummary: CustomerRefundSummaryDto | null;
  refundTotals?: {
    dataState: 'NONE' | 'AVAILABLE' | 'INCOMPLETE';
    targetAmountVnd: string | null;
    refundedAmountVnd: string | null;
    remainingAmountVnd: string | null;
  };
  shippingEligible?: boolean;
  paidCancellationPending?: boolean;
  completionEligible?: boolean;
}

export interface AdminOrderDetailSnapshot extends Omit<
  OrderSnapshot,
  'subtotalVnd' | 'shippingFeeVnd' | 'totalVnd' | 'shippingRateSnapshot'
> {
  subtotalVnd: string | null;
  shippingFeeVnd: string | null;
  totalVnd: string | null;
  shippingRateSnapshot: OrderSnapshot['shippingRateSnapshot'] | null;
  financialSummary: AdminOrderFinancialSummaryDto;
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
  isArchived?: boolean;
  lastArchivedAt?: string;
  lastArchivedBy?: string;
  lastRestoredAt?: string;
  lastRestoredBy?: string;
  images: CatalogImage[];
  startingPriceVnd: string | null;
  hasPriceRange: boolean;
  availability?: 'AVAILABLE' | 'OUT_OF_STOCK' | 'STOCK_NOT_CONFIRMED';
}

export interface CatalogProduct extends CatalogProductSummary {
  description: string;
  variants: CatalogVariant[];
}

/**
 * Admin editor payload. Older records may omit enrichment fields; the admin
 * wrappers normalize them to empty values so the editor can always render
 * controlled inputs without inventing content.
 */
export interface AdminCatalogProduct extends CatalogProduct {
  shortDescription: string;
  highlights: string[];
  specifications: ProductSpecification[];
}

export type ReviewRating = 1 | 2 | 3 | 4 | 5;
export type ReviewDistribution = Record<ReviewRating, number>;

export interface ProductReviewSummary {
  count: number;
  average: number | null;
  distribution: ReviewDistribution;
  helpfulCount: number;
  reviewsWithImages: number;
}

export interface ProductSpecification {
  label: string;
  value: string;
}

/** A real best-seller row from the detail endpoint, not a fabricated product summary. */
export interface BestSellerItem {
  productId: string;
  name: string;
  slug: string;
  startingPriceVnd: string | null;
  /** Backend may serialize quantities as decimal strings; neither form is fabricated. */
  soldQuantity: number | string;
  imageUrl: string | null;
}

/**
 * Public detail payload. The base CatalogProduct validator is deliberately left
 * untouched for wishlist / recently-viewed projections; only this endpoint
 * requires the expanded fields.
 */
export interface CatalogProductDetail extends CatalogProduct {
  shortDescription: string;
  highlights: string[];
  specifications: ProductSpecification[];
  relatedProducts: CatalogProductSummary[];
  bestSellers: BestSellerItem[];
  reviewSummary: ProductReviewSummary;
}

export interface CatalogProductReview {
  id: string;
  rating: ReviewRating;
  title: string;
  content: string;
  createdAt: string;
  reviewerLabel: string;
  reviewerName: string;
  variantAttributes: Record<string, string>;
  images: string[];
  helpfulCount: number;
}

export interface CatalogProductReviewPage {
  items: CatalogProductReview[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  summary: ProductReviewSummary;
}

export type CustomerReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface CustomerReview {
  id: string;
  productId: string;
  orderItemId: string | null;
  rating: ReviewRating;
  title: string;
  content: string;
  status: CustomerReviewStatus;
  reviewerName: string;
  submittedAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
  version: number;
  productName: string | null;
  variantAttributes: Record<string, string>;
  images?: string[];
}

export interface CustomerReviewPage {
  items: CustomerReview[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface ReviewEligibilityItem {
  orderId: string;
  orderItemId: string;
  productId: string;
  productName: string;
  sku: string;
  orderedQuantity: number;
  reviewedQuantity: number;
  remainingReviews: number;
  variantAttributes: Record<string, string>;
}

export interface ReviewEligibility {
  productId: string;
  items: ReviewEligibilityItem[];
}

export interface AdminReviewItem {
  id: string;
  productId: string;
  productName: string;
  rating: ReviewRating;
  title: string;
  content: string;
  status: CustomerReviewStatus;
  reviewerLabel: string;
  reviewerName: string;
  version: number;
  submittedAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
  sku: string;
}

export interface AdminReviewPage {
  items: AdminReviewItem[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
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

export interface InventoryBalanceItem {
  variantId: string;
  sku: string;
  productName: string;
  attributes: Record<string, string>;
  attributeLabels?: Record<string, string>;
  variantActive: boolean;
  openingStatus: InventoryOpeningStatus;
  onHand: string | null;
  reserved: string | null;
  available: string | null;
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
  lines: Array<
    InventoryVoucherLine & {
      costOrigin?: 'PURCHASE' | null;
      unitCostVnd?: string | null;
      zeroCostReason?: string | null;
      zeroCostSource?: string | null;
      priceApproval?: 'MISSING' | 'STALE' | 'APPROVED';
      priceReviewState?: 'MISSING' | 'STALE' | 'READY' | null;
    }
  >;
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
    // Do not replace a specific local diagnostic with a generic contract
    // error. Unmapped messages retain their original meaning.
    super(message);
    this.name = 'AuthApiError';
  }
}

function authUrl(path: string): string {
  return `${apiBaseUrl}${path}`;
}

export function catalogImageSrc(path: string): string {
  if (!path.startsWith('/api/catalog/images/')) return path;
  return `${apiBaseUrl}${path}`;
}

async function authRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type'))
      headers.set('Content-Type', 'application/json');
    response = await fetch(authUrl(path), {
      ...init,
      credentials: 'include',
      headers,
    });
  } catch {
    throw new AuthApiError(i18n.t('common:api.network'), 0, 'NETWORK_ERROR');
  }

  const protectionCheck = isVercelProtectedResponse(response);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    if (await protectionCheck) {
      throw new AuthApiError(i18n.t('common:api.vercelProtection'), response.status, 'VERCEL_PROTECTION');
    }
    if (response.status === 204) return undefined as T;
    throw new AuthApiError(i18n.t('common:api.invalidResponse'), response.status, 'INVALID_RESPONSE');
  }

  if (!response.ok) {
    const payload =
      typeof body === 'object' && body !== null
        ? (body as { error?: { code?: unknown; message?: unknown; details?: unknown } }).error
        : undefined;
    const code = typeof payload?.code === 'string' ? payload.code : undefined;
    if (response.status === 401 && (code === 'AUTHENTICATION_REQUIRED' || code === 'ACCOUNT_UNAVAILABLE')) {
      clearAuthMemory();
      for (const listener of authInvalidationListeners) listener(code);
    }
    throw new AuthApiError(
      typeof payload?.message === 'string'
        ? payload.message
        : i18n.t('common:api.httpFailure', { status: response.status }),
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
  return (
    typeof account.id === 'string' &&
    typeof account.email === 'string' &&
    typeof account.displayName === 'string' &&
    (account.role === 'CUSTOMER' || account.role === 'STAFF' || account.role === 'ADMIN')
  );
}

function isManagedAccount(value: unknown): value is ManagedAccount {
  return (
    isAuthAccount(value) &&
    typeof (value as ManagedAccount).isActive === 'boolean' &&
    typeof (value as ManagedAccount).createdAt === 'string'
  );
}

async function ensureCsrfToken(): Promise<string> {
  if (csrfTokenInMemory) return csrfTokenInMemory;
  const body = await authRequest<{ csrfToken?: unknown }>('/api/auth/csrf');
  if (typeof body.csrfToken !== 'string' || body.csrfToken.length < 32) {
    throw new AuthApiError(i18n.t('common:api.csrfUnavailable'), 0, 'INVALID_RESPONSE');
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
  return (
    typeof value.id === 'string' &&
    typeof value.code === 'string' &&
    typeof value.name === 'string' &&
    typeof value.available === 'boolean' &&
    (value.baseFeeVnd === null ||
      (typeof value.baseFeeVnd === 'string' && decimalIntegerPattern.test(value.baseFeeVnd)))
  );
}

function isCheckoutLocalities(value: unknown): value is CheckoutLocalitiesResponse {
  return (
    isRecord(value) &&
    isRecord(value.catalogVersion) &&
    typeof value.catalogVersion.id === 'string' &&
    typeof value.catalogVersion.sourceVersion === 'string' &&
    Array.isArray(value.localities) &&
    value.localities.every(isCheckoutLocality)
  );
}

function isCheckoutWard(value: unknown): value is CheckoutWardOption {
  return (
    isRecord(value) &&
    typeof value.code === 'string' &&
    /^\d{5}$/u.test(value.code) &&
    typeof value.name === 'string' &&
    value.name.length > 0
  );
}

export type CustomerHandoffStatus =
  'HANDOFF_CREATED' | 'FAILED_CONFIRMED' | 'UNKNOWN' | 'REPLAY' | 'NOT_CHARGEABLE' | 'METHOD_MISMATCH';

export interface CustomerOrderPlacementResponse {
  order: OrderSnapshot;
  payment: CustomerPaymentSummaryDto;
  handoffStatus: CustomerHandoffStatus | null;
  handoffUrl?: string | null;
}

export interface AdminPaymentDto {
  id: string;
  demoOnly?: boolean;
  order: {
    id: string;
    orderCode: string;
    status: OrderStatus;
    version: number;
    customerId: string;
    totalVnd: string;
    createdAt: string;
    paymentDueAt: string | null;
    verificationEndsAt: string | null;
    demoOnly?: boolean;
  };
  customerId: string;
  method: 'BANK_TRANSFER' | 'LOCAL_SIMULATOR' | 'ADMIN_DEMO_FIXTURE' | 'COD' | 'VNPAY';
  providerId?: string | null;
  status: string;
  amountDueVnd: string;
  verifiedReceivedAmountVnd: string;
  paymentDueAt: string | null;
  verificationEndsAt: string | null;
  version: number;
  attempts: Array<Record<string, unknown>>;
  receipts: Array<Record<string, unknown>>;
  reconciliations: Array<Record<string, unknown>>;
  refunds: Array<Record<string, unknown>>;
}

export interface AdminPaymentPage {
  payments: AdminPaymentDto[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export type RefundWorkflowStepState = 'complete' | 'pending' | 'rejected' | 'not-applicable' | 'missing';
export interface RefundWorkflowStageDto {
  state: RefundWorkflowStepState;
}

export interface AdminRefundDto {
  id: string;
  status: string;
  reason: string;
  demoOnly: boolean;
  targetAmountVnd: string;
  amountRefundedVnd: string;
  remainingAmountVnd: string;
  version: number;
  createdAt?: string;
  refundedAt?: string | null;
  order: { id: string; orderCode: string; status: OrderStatus; version: number };
  customerName?: string | null;
  payment: {
    id: string;
    method: 'BANK_TRANSFER' | 'LOCAL_SIMULATOR' | 'ADMIN_DEMO_FIXTURE' | 'COD' | 'VNPAY';
    providerId?: string | null;
    demoOnly?: boolean;
    status: string;
  };
  receiptEventIds: string[];
  transfers: Array<Record<string, unknown>>;
  workflowStages: RefundWorkflowStageDto[];
}

export interface AdminRefundPage {
  refunds: AdminRefundDto[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface RefundEvidenceUploadDto {
  id: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
}

export interface AdminRefundRecordDto {
  kind: 'CASE' | 'RETURN';
  id: string;
  status: string;
  reason: string;
  demoOnly: boolean;
  targetAmountVnd: string | null;
  amountRefundedVnd: string | null;
  remainingAmountVnd: string | null;
  createdAt: string | null;
  order: { id: string; orderCode: string; status: OrderStatus } | null;
  customerName: string | null;
  requestId: string | null;
}

export interface AdminRefundRecordPage {
  refunds: AdminRefundRecordDto[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface AdminRefundWorkspaceRecordDto {
  kind: 'CASE' | 'RETURN' | 'UNLINKED_RETURN_OBLIGATION';
  id: string;
  requestId: string | null;
  obligationId: string | null;
  status: string;
  reason: string;
  demoOnly: boolean;
  targetAmountVnd: string | null;
  amountRefundedVnd: string | null;
  remainingAmountVnd: string | null;
  createdAt: string | null;
  order: { id: string; orderCode: string; status: OrderStatus } | null;
  customerName: string | null;
}

export interface AdminRefundWorkspacePage {
  records: AdminRefundWorkspaceRecordDto[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

function isCheckoutPaymentCapabilities(value: unknown): value is CheckoutPaymentCapabilitiesResponse {
  if (!isRecord(value) || !Array.isArray(value.methods) || value.methods.length !== 2) return false;
  const methods = value.methods;
  if (
    !methods.every(
      (method) =>
        isRecord(method) &&
        (method.method === 'COD' || method.method === 'VNPAY') &&
        (method.providerId === undefined ||
          method.providerId === null ||
          typeof method.providerId === 'string') &&
        typeof method.available === 'boolean' &&
        (method.reasonCode === null || typeof method.reasonCode === 'string'),
    )
  )
    return false;
  return (
    methods.some((method) => method.method === 'COD') &&
    methods.some((method) => method.method === 'VNPAY') &&
    methods.every((method) =>
      method.available ? method.reasonCode === null : typeof method.reasonCode === 'string',
    )
  );
}

function isCheckoutQuoteLine(value: unknown): value is CheckoutQuoteLine {
  if (!isRecord(value) || !isRecord(value.shippingGroup) || !isRecord(value.attributes)) return false;
  const group = value.shippingGroup;
  const moneyFields = ['unitPriceVnd', 'lineTotalVnd', 'quantity', 'availableQuantity'];
  const groupMoneyFields = ['perUnitSurchargeVnd', 'quantityCharged', 'surchargeTotalVnd'];
  return (
    typeof value.lineId === 'string' &&
    typeof value.variantId === 'string' &&
    typeof value.sku === 'string' &&
    typeof value.productName === 'string' &&
    typeof value.productSlug === 'string' &&
    Object.values(value.attributes).every((item) => typeof item === 'string') &&
    moneyFields.every(
      (field) => typeof value[field] === 'string' && decimalIntegerPattern.test(value[field] as string),
    ) &&
    typeof value.shippingGroup.id === 'string' &&
    typeof value.shippingGroup.code === 'string' &&
    typeof value.shippingGroup.name === 'string' &&
    (value.shippingGroup.demoOnly === undefined || typeof value.shippingGroup.demoOnly === 'boolean') &&
    groupMoneyFields.every(
      (field) => typeof group[field] === 'string' && decimalIntegerPattern.test(group[field] as string),
    )
  );
}

function isCheckoutQuote(value: unknown): value is CheckoutQuoteResponse {
  if (
    !isRecord(value) ||
    !isRecord(value.shippingAddress) ||
    !isRecord(value.locality) ||
    !isRecord(value.revisions)
  )
    return false;
  const moneyFields = [
    'baseFeeVnd',
    'groupSurchargeVnd',
    'shippingFeeVnd',
    'subtotalVnd',
    'discountVnd',
    'totalVnd',
  ];
  return (
    typeof value.cartId === 'string' &&
    Number.isSafeInteger(value.cartVersion) &&
    Array.isArray(value.lines) &&
    value.lines.length > 0 &&
    value.lines.every(isCheckoutQuoteLine) &&
    typeof value.shippingAddress.recipientName === 'string' &&
    typeof value.shippingAddress.phone === 'string' &&
    typeof value.shippingAddress.streetAddress === 'string' &&
    typeof value.locality.id === 'string' &&
    typeof value.shippingAddress.wardCode === 'string' &&
    /^\d{5}$/u.test(value.shippingAddress.wardCode) &&
    typeof value.shippingAddress.wardName === 'string' &&
    typeof value.locality.sourceLocalityCode === 'string' &&
    typeof value.locality.name === 'string' &&
    typeof value.locality.catalogVersionId === 'string' &&
    (value.locality.demoOnly === undefined || typeof value.locality.demoOnly === 'boolean') &&
    moneyFields.every(
      (field) => typeof value[field] === 'string' && decimalIntegerPattern.test(value[field] as string),
    ) &&
    (value.voucherCode === null || typeof value.voucherCode === 'string') &&
    (value.voucherId === null || typeof value.voucherId === 'string') &&
    (value.voucherType === null || typeof value.voucherType === 'string') &&
    (value.voucherValue === null || typeof value.voucherValue === 'string') &&
    (value.voucherApplicability === null || typeof value.voucherApplicability === 'string') &&
    Array.isArray(value.voucherAppliedLines) &&
    typeof value.quoteFingerprint === 'string' &&
    /^[a-f0-9]{64}$/.test(value.quoteFingerprint)
  );
}

export async function getCheckoutLocalities(): Promise<CheckoutLocalitiesResponse> {
  const result = await authRequest<unknown>('/api/checkout/localities');
  if (!isCheckoutLocalities(result))
    throw new AuthApiError('Danh sách tỉnh/thành trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return result;
}

export async function getCheckoutWards(provinceCode: string): Promise<CheckoutWardOption[]> {
  const result = await authRequest<unknown>(
    `/api/checkout/wards?provinceCode=${encodeURIComponent(provinceCode)}`,
  );
  if (
    !isRecord(result) ||
    result.provinceCode !== provinceCode ||
    !Array.isArray(result.wards) ||
    !result.wards.every(isCheckoutWard)
  ) {
    throw new AuthApiError('Danh sách phường/xã trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return result.wards;
}

export async function getCheckoutPaymentCapabilities(): Promise<CheckoutPaymentCapabilitiesResponse> {
  const result = await authRequest<unknown>('/api/checkout/payment-capabilities');
  if (!isCheckoutPaymentCapabilities(result)) {
    throw new AuthApiError('Trạng thái phương thức thanh toán trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return result;
}

function isCustomerDefaultShippingAddress(value: unknown): value is CustomerDefaultShippingAddress {
  return (
    isRecord(value) &&
    typeof value.recipientName === 'string' &&
    typeof value.phone === 'string' &&
    typeof value.streetAddress === 'string' &&
    typeof value.localityId === 'string' &&
    isObjectIdString(value.localityId) &&
    (value.wardCode === undefined || (typeof value.wardCode === 'string' && /^\d{5}$/u.test(value.wardCode)))
  );
}

export async function getCustomerDefaultShippingAddress(): Promise<CustomerDefaultShippingAddress | null> {
  const result = await authRequest<unknown>('/api/auth/customer/default-shipping-address');
  if (!isRecord(result) || (result.address !== null && !isCustomerDefaultShippingAddress(result.address))) {
    throw new AuthApiError('Địa chỉ mặc định trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return result.address;
}

export async function saveCustomerDefaultShippingAddress(
  address: CustomerDefaultShippingAddress,
): Promise<CustomerDefaultShippingAddress> {
  const result = await authRequest<unknown>('/api/auth/customer/default-shipping-address', {
    method: 'PUT',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: JSON.stringify(address),
  });
  if (!isRecord(result) || !isCustomerDefaultShippingAddress(result.address)) {
    throw new AuthApiError('Địa chỉ mặc định trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return result.address;
}

export async function requestCheckoutQuote(input: {
  expectedCartId: string;
  expectedCartVersion: number;
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
  wardCode: string;
  voucherCode?: string;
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
  return (
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    (item.parentId === undefined || item.parentId === null || typeof item.parentId === 'string') &&
    (item.isActive === undefined || typeof item.isActive === 'boolean') &&
    (item.isArchived === undefined || typeof item.isArchived === 'boolean') &&
    (item.lastArchivedAt === undefined || item.lastArchivedAt === null || isIsoDate(item.lastArchivedAt)) &&
    (item.lastArchivedBy === undefined ||
      item.lastArchivedBy === null ||
      isObjectIdString(item.lastArchivedBy)) &&
    (item.lastRestoredAt === undefined || item.lastRestoredAt === null || isIsoDate(item.lastRestoredAt)) &&
    (item.lastRestoredBy === undefined ||
      item.lastRestoredBy === null ||
      isObjectIdString(item.lastRestoredBy)) &&
    (item.canReceiveChild === undefined || typeof item.canReceiveChild === 'boolean') &&
    Array.isArray(item.children) &&
    item.children.every(isCatalogCategory)
  );
}

function isCatalogImage(value: unknown): value is CatalogImage {
  if (!value || typeof value !== 'object') return false;
  const image = value as Record<string, unknown>;
  return typeof image.url === 'string' && typeof image.altText === 'string';
}

function isCatalogVariant(value: unknown): value is CatalogVariant {
  if (!value || typeof value !== 'object') return false;
  const variant = value as Record<string, unknown>;
  return (
    typeof variant.id === 'string' &&
    typeof variant.sku === 'string' &&
    typeof variant.priceVnd === 'string' &&
    typeof variant.isActive === 'boolean' &&
    (variant.isArchived === undefined || typeof variant.isArchived === 'boolean') &&
    (variant.lastArchivedAt === undefined || isIsoDate(variant.lastArchivedAt)) &&
    (variant.lastArchivedBy === undefined || isObjectIdString(variant.lastArchivedBy)) &&
    (variant.lastRestoredAt === undefined || isIsoDate(variant.lastRestoredAt)) &&
    (variant.lastRestoredBy === undefined || isObjectIdString(variant.lastRestoredBy)) &&
    (variant.shippingGroupId === undefined ||
      variant.shippingGroupId === null ||
      typeof variant.shippingGroupId === 'string') &&
    (variant.image === undefined || variant.image === null || isCatalogImage(variant.image)) &&
    typeof variant.attributes === 'object' &&
    variant.attributes !== null &&
    !Array.isArray(variant.attributes) &&
    (variant.attributeLabels === undefined ||
      (isRecord(variant.attributeLabels) &&
        Object.values(variant.attributeLabels).every((label) => typeof label === 'string')))
  );
}

function isCatalogProduct(value: unknown): value is CatalogProduct {
  if (!value || typeof value !== 'object') return false;
  const product = value as Record<string, unknown>;
  return (
    typeof product.id === 'string' &&
    typeof product.name === 'string' &&
    typeof product.productCode === 'string' &&
    typeof product.slug === 'string' &&
    typeof product.categoryId === 'string' &&
    (product.businessStatus === 'ACTIVE' || product.businessStatus === 'DISCONTINUED') &&
    (product.isArchived === undefined || typeof product.isArchived === 'boolean') &&
    (product.lastArchivedAt === undefined || isIsoDate(product.lastArchivedAt)) &&
    (product.lastArchivedBy === undefined || isObjectIdString(product.lastArchivedBy)) &&
    (product.lastRestoredAt === undefined || isIsoDate(product.lastRestoredAt)) &&
    (product.lastRestoredBy === undefined || isObjectIdString(product.lastRestoredBy)) &&
    Array.isArray(product.images) &&
    product.images.every(isCatalogImage) &&
    (product.startingPriceVnd === null || typeof product.startingPriceVnd === 'string') &&
    typeof product.hasPriceRange === 'boolean' &&
    typeof product.description === 'string' &&
    Array.isArray(product.variants) &&
    product.variants.every(isCatalogVariant)
  );
}

function isOptionalStringArray(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every((item) => typeof item === 'string'));
}

function isOptionalSpecifications(value: unknown): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.every(
        (entry) => isRecord(entry) && typeof entry.label === 'string' && typeof entry.value === 'string',
      ))
  );
}

/** Enrichment is optional on old records, but malformed enrichment is rejected. */
export function isAdminCatalogProduct(value: unknown): value is AdminCatalogProduct {
  if (!isCatalogProduct(value)) return false;
  const product = value as unknown as Record<string, unknown>;
  return (
    (product.shortDescription === undefined || typeof product.shortDescription === 'string') &&
    isOptionalStringArray(product.highlights) &&
    isOptionalSpecifications(product.specifications)
  );
}

function normalizeAdminCatalogProduct(value: unknown): AdminCatalogProduct | null {
  if (!isAdminCatalogProduct(value)) return null;
  const product = value as AdminCatalogProduct & Record<string, unknown>;
  return {
    ...product,
    shortDescription: product.shortDescription ?? '',
    highlights: product.highlights ?? [],
    specifications: product.specifications ?? [],
  };
}

function normalizeAdminCatalogProductPage(value: unknown): CatalogPage<AdminCatalogProduct> | null {
  if (!isCatalogPage(value, isAdminCatalogProduct)) return null;
  const page = value as CatalogPage<AdminCatalogProduct>;
  const items = page.items.map((item) => normalizeAdminCatalogProduct(item));
  if (items.some((item) => item === null)) return null;
  return { ...page, items: items as AdminCatalogProduct[] };
}

function isCatalogProductSummary(value: unknown): value is CatalogProductSummary {
  if (!value || typeof value !== 'object') return false;
  const product = value as Record<string, unknown>;
  return (
    typeof product.id === 'string' &&
    typeof product.name === 'string' &&
    typeof product.productCode === 'string' &&
    typeof product.slug === 'string' &&
    typeof product.categoryId === 'string' &&
    (product.businessStatus === 'ACTIVE' || product.businessStatus === 'DISCONTINUED') &&
    (product.isArchived === undefined || typeof product.isArchived === 'boolean') &&
    Array.isArray(product.images) &&
    product.images.every(isCatalogImage) &&
    (product.startingPriceVnd === null || typeof product.startingPriceVnd === 'string') &&
    typeof product.hasPriceRange === 'boolean' &&
    (product.availability === undefined ||
      ['AVAILABLE', 'OUT_OF_STOCK', 'STOCK_NOT_CONFIRMED'].includes(String(product.availability)))
  );
}

function isReviewRating(value: unknown): value is ReviewRating {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string');
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isSafeCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function isProductReviewSummary(value: unknown): value is ProductReviewSummary {
  if (
    !isRecord(value) ||
    !isRecord(value.distribution) ||
    !isSafeCount(value.helpfulCount) ||
    !isSafeCount(value.reviewsWithImages)
  )
    return false;
  const distribution = value.distribution;
  const ratings: ReviewRating[] = [1, 2, 3, 4, 5];
  const keys = Object.keys(distribution);
  if (
    keys.length !== ratings.length ||
    !keys.every((key) => ratings.some((rating) => String(rating) === key))
  )
    return false;
  if (!ratings.every((rating) => isSafeCount(distribution[String(rating)]))) return false;
  const total = ratings.reduce((sum, rating) => sum + Number(distribution[String(rating)]), 0);
  if (!isSafeCount(value.count) || total !== value.count) return false;
  if (value.count === 0) return value.average === null && isSafeCount(value.helpfulCount);
  return (
    typeof value.average === 'number' &&
    Number.isFinite(value.average) &&
    value.average >= 1 &&
    value.average <= 5 &&
    isSafeCount(value.helpfulCount)
  );
}

export function isCatalogProductReview(value: unknown): value is CatalogProductReview {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    isReviewRating(value.rating) &&
    typeof value.title === 'string' &&
    typeof value.content === 'string' &&
    isIsoDate(value.createdAt) &&
    value.reviewerLabel === 'Khách hàng đã mua' &&
    typeof value.reviewerName === 'string' &&
    value.reviewerName.length > 0 &&
    isStringRecord(value.variantAttributes) &&
    isSafeCount(value.helpfulCount) &&
    Array.isArray(value.images) &&
    value.images.every((item) => typeof item === 'string')
  );
}

function isNonNegativeCatalogPage<T>(
  value: unknown,
  itemValidator: (item: unknown) => item is T,
): value is CatalogPage<T> {
  if (!isCatalogPage(value, itemValidator)) return false;
  const page = value as CatalogPage<T>;
  return (
    isSafeCount(page.page) &&
    isSafeCount(page.pageSize) &&
    isSafeCount(page.totalItems) &&
    isSafeCount(page.totalPages)
  );
}

export function isCatalogProductReviewPage(value: unknown): value is CatalogProductReviewPage {
  return (
    isNonNegativeCatalogPage(value, isCatalogProductReview) &&
    isProductReviewSummary((value as CatalogProductReviewPage).summary)
  );
}

function isBestSellerItem(value: unknown): value is BestSellerItem {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyText(value.productId) &&
    typeof value.name === 'string' &&
    isNonEmptyText(value.slug) &&
    (value.startingPriceVnd === null ||
      (typeof value.startingPriceVnd === 'string' && decimalIntegerPattern.test(value.startingPriceVnd))) &&
    (isSafeCount(value.soldQuantity) ||
      (typeof value.soldQuantity === 'string' && /^(0|[1-9]\d*)$/.test(value.soldQuantity))) &&
    (value.imageUrl === null || typeof value.imageUrl === 'string')
  );
}

/** Strict detail validator; existing CatalogProduct validation is unchanged. */
export function isCatalogProductDetail(value: unknown): value is CatalogProductDetail {
  if (!isCatalogProduct(value) || !isRecord(value)) return false;
  return (
    typeof value.shortDescription === 'string' &&
    Array.isArray(value.highlights) &&
    value.highlights.every(isNonEmptyText) &&
    Array.isArray(value.specifications) &&
    value.specifications.every(
      (entry) => isRecord(entry) && isNonEmptyText(entry.label) && typeof entry.value === 'string',
    ) &&
    Array.isArray(value.relatedProducts) &&
    value.relatedProducts.every(isCatalogProductSummary) &&
    Array.isArray(value.bestSellers) &&
    value.bestSellers.every(isBestSellerItem) &&
    isProductReviewSummary(value.reviewSummary)
  );
}

/**
 * The detail endpoint may put enrichment either inside `product` or beside it.
 * Both are validated by the same strict detail guard after normalization, so
 * the UI never invents missing content.
 */
function normalizeCatalogProductDetail(body: unknown): CatalogProductDetail | null {
  if (!isRecord(body) || !isCatalogProduct(body.product)) return null;
  const product = body.product as unknown as Record<string, unknown>;
  const pick = (key: string): unknown =>
    Object.prototype.hasOwnProperty.call(product, key) ? product[key] : body[key];
  const detail = {
    ...product,
    shortDescription: pick('shortDescription'),
    highlights: pick('highlights'),
    specifications: pick('specifications'),
    relatedProducts: pick('relatedProducts'),
    bestSellers: pick('bestSellers'),
    reviewSummary: pick('reviewSummary'),
  };
  return isCatalogProductDetail(detail) ? detail : null;
}

export function isCustomerReview(value: unknown): value is CustomerReview {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyText(value.id) &&
    isNonEmptyText(value.productId) &&
    (value.orderItemId === null || typeof value.orderItemId === 'string') &&
    isReviewRating(value.rating) &&
    typeof value.title === 'string' &&
    typeof value.content === 'string' &&
    (value.status === 'PENDING' || value.status === 'APPROVED' || value.status === 'REJECTED') &&
    typeof value.reviewerName === 'string' &&
    value.reviewerName.length > 0 &&
    isIsoDate(value.submittedAt) &&
    (value.reviewedAt === null || isIsoDate(value.reviewedAt)) &&
    (value.rejectionReason === null || typeof value.rejectionReason === 'string') &&
    typeof value.version === 'number' &&
    Number.isSafeInteger(value.version) &&
    value.version >= 0 &&
    (value.productName === null || typeof value.productName === 'string') &&
    isStringRecord(value.variantAttributes) &&
    (value.images === undefined ||
      (Array.isArray(value.images) && value.images.every((item) => typeof item === 'string')))
  );
}

export function isCustomerReviewPage(value: unknown): value is CustomerReviewPage {
  return isNonNegativeCatalogPage(value, isCustomerReview);
}

export function isReviewEligibilityItem(value: unknown): value is ReviewEligibilityItem {
  return (
    isRecord(value) &&
    isNonEmptyText(value.orderId) &&
    isNonEmptyText(value.orderItemId) &&
    isNonEmptyText(value.productId) &&
    typeof value.productName === 'string' &&
    typeof value.sku === 'string' &&
    isSafeCount(value.orderedQuantity) &&
    value.orderedQuantity >= 1 &&
    isSafeCount(value.reviewedQuantity) &&
    isSafeCount(value.remainingReviews) &&
    value.remainingReviews >= 1 &&
    isStringRecord(value.variantAttributes)
  );
}

export function isReviewEligibility(value: unknown): value is ReviewEligibility {
  return (
    isRecord(value) &&
    isNonEmptyText(value.productId) &&
    Array.isArray(value.items) &&
    value.items.every(isReviewEligibilityItem)
  );
}

export function isAdminReviewItem(value: unknown): value is AdminReviewItem {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyText(value.id) &&
    isNonEmptyText(value.productId) &&
    typeof value.productName === 'string' &&
    typeof value.sku === 'string' &&
    isReviewRating(value.rating) &&
    typeof value.title === 'string' &&
    typeof value.content === 'string' &&
    (value.status === 'PENDING' || value.status === 'APPROVED' || value.status === 'REJECTED') &&
    typeof value.reviewerLabel === 'string' &&
    value.reviewerLabel.length > 0 &&
    typeof value.reviewerName === 'string' &&
    value.reviewerName.length > 0 &&
    typeof value.version === 'number' &&
    Number.isSafeInteger(value.version) &&
    value.version >= 0 &&
    isIsoDate(value.submittedAt) &&
    (value.reviewedAt === null || isIsoDate(value.reviewedAt)) &&
    (value.rejectionReason === null || typeof value.rejectionReason === 'string')
  );
}

export function isAdminReviewPage(value: unknown): value is AdminReviewPage {
  return isNonNegativeCatalogPage(value, isAdminReviewItem);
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
  if (
    !isObjectIdString(item.variantId) ||
    typeof item.sku !== 'string' ||
    typeof item.productName !== 'string' ||
    typeof item.variantActive !== 'boolean' ||
    (item.openingStatus !== 'OPENING_PENDING' && item.openingStatus !== 'OPENING_RECORDED') ||
    typeof item.attributes !== 'object' ||
    item.attributes === null ||
    Array.isArray(item.attributes) ||
    !Object.values(item.attributes as Record<string, unknown>).every(
      (attribute) => typeof attribute === 'string',
    ) ||
    (item.attributeLabels !== undefined &&
      (!isRecord(item.attributeLabels) ||
        !Object.values(item.attributeLabels).every((label) => typeof label === 'string')))
  )
    return false;
  if (item.openingStatus === 'OPENING_PENDING') {
    return item.onHand === null && item.reserved === null && item.available === null;
  }
  return isInt64String(item.onHand) && isInt64String(item.reserved) && isInt64String(item.available);
}

function isInventoryVoucherLine(value: unknown): value is InventoryVoucherLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Record<string, unknown>;
  return (
    isObjectIdString(line.id) &&
    isObjectIdString(line.variantId) &&
    typeof line.skuSnapshot === 'string' &&
    isInt64String(line.quantity) &&
    typeof line.countSource === 'string' &&
    typeof line.note === 'string'
  );
}

function isInventoryOpeningVoucher(value: unknown): value is InventoryOpeningVoucher {
  if (!value || typeof value !== 'object') return false;
  const voucher = value as Record<string, unknown>;
  return (
    isObjectIdString(voucher.id) &&
    isInventoryVersion(voucher.version) &&
    typeof voucher.receiptCode === 'string' &&
    voucher.kind === 'OPENING_BALANCE' &&
    ['DRAFT', 'POSTED', 'CANCELLED'].includes(String(voucher.status)) &&
    isIsoDate(voucher.receivedAt) &&
    isObjectIdString(voucher.createdBy) &&
    (voucher.postedBy === null || isObjectIdString(voucher.postedBy)) &&
    (voucher.postedAt === null || isIsoDate(voucher.postedAt)) &&
    (voucher.cancelledBy === null || isObjectIdString(voucher.cancelledBy)) &&
    (voucher.cancelledAt === null || isIsoDate(voucher.cancelledAt)) &&
    (voucher.cancelReason === null || typeof voucher.cancelReason === 'string') &&
    typeof voucher.note === 'string' &&
    Array.isArray(voucher.lines) &&
    voucher.lines.every(isInventoryVoucherLine) &&
    isIsoDate(voucher.createdAt) &&
    isIsoDate(voucher.updatedAt)
  );
}

function isInventoryReceiptVoucher(value: unknown): value is InventoryReceiptVoucher {
  if (!value || typeof value !== 'object') return false;
  const voucher = value as Record<string, unknown>;
  return (
    isObjectIdString(voucher.id) &&
    isInventoryVersion(voucher.version) &&
    typeof voucher.receiptCode === 'string' &&
    voucher.kind === 'RECEIPT' &&
    ['DRAFT', 'POSTED', 'CANCELLED'].includes(String(voucher.status)) &&
    isIsoDate(voucher.receivedAt) &&
    isObjectIdString(voucher.createdBy) &&
    (voucher.postedBy === null || isObjectIdString(voucher.postedBy)) &&
    (voucher.postedAt === null || isIsoDate(voucher.postedAt)) &&
    (voucher.cancelledBy === null || isObjectIdString(voucher.cancelledBy)) &&
    (voucher.cancelledAt === null || isIsoDate(voucher.cancelledAt)) &&
    (voucher.cancelReason === null || typeof voucher.cancelReason === 'string') &&
    typeof voucher.note === 'string' &&
    Array.isArray(voucher.lines) &&
    voucher.lines.every((entry: unknown) => {
      if (!isInventoryVoucherLine(entry)) return false;
      const line = entry as unknown as Record<string, unknown>;
      return (
        (line.costOrigin === undefined || line.costOrigin === null || line.costOrigin === 'PURCHASE') &&
        (line.unitCostVnd === undefined ||
          line.unitCostVnd === null ||
          (typeof line.unitCostVnd === 'string' && /^\d+$/.test(line.unitCostVnd))) &&
        (line.priceApproval === undefined ||
          ['MISSING', 'STALE', 'APPROVED'].includes(String(line.priceApproval))) &&
        (line.priceReviewState === undefined ||
          line.priceReviewState === null ||
          ['MISSING', 'STALE', 'READY'].includes(String(line.priceReviewState)))
      );
    }) &&
    isIsoDate(voucher.createdAt) &&
    isIsoDate(voucher.updatedAt)
  );
}

function isInventoryIssueVoucher(value: unknown): value is InventoryIssueVoucher {
  if (!value || typeof value !== 'object') return false;
  const voucher = value as Record<string, unknown>;
  return (
    isObjectIdString(voucher.id) &&
    isInventoryVersion(voucher.version) &&
    typeof voucher.issueCode === 'string' &&
    ['DRAFT', 'POSTED', 'CANCELLED'].includes(String(voucher.status)) &&
    isIsoDate(voucher.issuedAt) &&
    isObjectIdString(voucher.createdBy) &&
    (voucher.postedBy === null || isObjectIdString(voucher.postedBy)) &&
    (voucher.postedAt === null || isIsoDate(voucher.postedAt)) &&
    (voucher.cancelledBy === null || isObjectIdString(voucher.cancelledBy)) &&
    (voucher.cancelledAt === null || isIsoDate(voucher.cancelledAt)) &&
    (voucher.cancelReason === null || typeof voucher.cancelReason === 'string') &&
    typeof voucher.note === 'string' &&
    Array.isArray(voucher.lines) &&
    voucher.lines.every(isInventoryIssueLine) &&
    isIsoDate(voucher.createdAt) &&
    isIsoDate(voucher.updatedAt)
  );
}

function isInventoryIssueLine(value: unknown): value is InventoryIssueLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Record<string, unknown>;
  return (
    isObjectIdString(line.id) &&
    isObjectIdString(line.variantId) &&
    typeof line.skuSnapshot === 'string' &&
    isInt64String(line.quantity, false) &&
    typeof line.note === 'string'
  );
}

function isInventoryAdjustmentLine(value: unknown): value is InventoryAdjustmentLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Record<string, unknown>;
  return (
    isObjectIdString(line.id) &&
    isObjectIdString(line.variantId) &&
    typeof line.skuSnapshot === 'string' &&
    isInt64String(line.quantity, false) &&
    (line.direction === 'INCREASE' || line.direction === 'DECREASE') &&
    typeof line.physicalGoodsConfirmed === 'boolean'
  );
}

function isInventoryAdjustmentVoucher(value: unknown): value is InventoryAdjustmentVoucher {
  if (!value || typeof value !== 'object') return false;
  const voucher = value as Record<string, unknown>;
  return (
    isObjectIdString(voucher.id) &&
    isInventoryVersion(voucher.version) &&
    typeof voucher.adjustmentCode === 'string' &&
    (voucher.kind === 'COUNT_ADJUSTMENT' || voucher.kind === 'REVERSAL') &&
    ['DRAFT', 'POSTED', 'CANCELLED'].includes(String(voucher.status)) &&
    typeof voucher.reason === 'string' &&
    (voucher.sourceVoucherId === null || isObjectIdString(voucher.sourceVoucherId)) &&
    (voucher.sourceLineId === null || isObjectIdString(voucher.sourceLineId)) &&
    isObjectIdString(voucher.createdBy) &&
    (voucher.postedBy === null || isObjectIdString(voucher.postedBy)) &&
    (voucher.postedAt === null || isIsoDate(voucher.postedAt)) &&
    (voucher.cancelledBy === null || isObjectIdString(voucher.cancelledBy)) &&
    (voucher.cancelledAt === null || isIsoDate(voucher.cancelledAt)) &&
    (voucher.cancelReason === null || typeof voucher.cancelReason === 'string') &&
    Array.isArray(voucher.lines) &&
    voucher.lines.every(isInventoryAdjustmentLine) &&
    isIsoDate(voucher.createdAt) &&
    isIsoDate(voucher.updatedAt)
  );
}

function isInventoryPage<T>(
  value: unknown,
  itemValidator: (item: unknown) => item is T,
): value is CatalogPage<T> {
  return isCatalogPage(value, itemValidator);
}

async function catalogRequest<T>(
  path: string,
  validator: (value: unknown) => value is T,
  init: RequestInit = {},
): Promise<T> {
  const body = await authRequest<unknown>(path, init);
  if (!validator(body))
    throw new AuthApiError('Backend trả về dữ liệu danh mục không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

function isCatalogPage<T>(
  value: unknown,
  itemValidator: (item: unknown) => item is T,
): value is CatalogPage<T> {
  if (!value || typeof value !== 'object') return false;
  const page = value as Record<string, unknown>;
  return (
    Array.isArray(page.items) &&
    page.items.every(itemValidator) &&
    Number.isSafeInteger(page.page) &&
    Number.isSafeInteger(page.pageSize) &&
    Number.isSafeInteger(page.totalItems) &&
    Number.isSafeInteger(page.totalPages)
  );
}

export async function getCatalogCategories(): Promise<CatalogCategory[]> {
  const body = await catalogRequest(
    '/api/catalog/categories',
    (value): value is { categories: CatalogCategory[] } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        Array.isArray((value as { categories?: unknown }).categories) &&
        (value as { categories: unknown[] }).categories.every(isCatalogCategory),
      ),
  );
  return body.categories;
}

export async function getCatalogProducts(
  filters: {
    q?: string;
    categoryId?: string;
    sort?: 'name' | 'price';
    direction?: 'asc' | 'desc';
    page?: number;
  } = {},
): Promise<CatalogPage<CatalogProductSummary>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  const suffix = query.size ? `?${query.toString()}` : '';
  return catalogRequest(
    `/api/catalog/products${suffix}`,
    (value): value is CatalogPage<CatalogProductSummary> => isCatalogPage(value, isCatalogProductSummary),
  );
}

export async function getCatalogProduct(slug: string): Promise<CatalogProductDetail> {
  const body = await authRequest<unknown>(`/api/catalog/products/${encodeURIComponent(slug)}`);
  const detail = normalizeCatalogProductDetail(body);
  if (!detail)
    throw new AuthApiError('Backend trả về dữ liệu chi tiết sản phẩm không hợp lệ.', 0, 'INVALID_RESPONSE');
  return detail;
}

export async function getCatalogProductById(productId: string): Promise<CatalogProduct> {
  const body = await catalogRequest(
    `/api/catalog/products/by-id/${encodeURIComponent(productId)}`,
    (value): value is { product: CatalogProduct } =>
      Boolean(isRecord(value) && isCatalogProduct((value as { product?: unknown }).product)),
  );
  if (body.product.id !== productId)
    throw new AuthApiError('Backend trả về sai sản phẩm.', 0, 'INVALID_RESPONSE');
  return body.product;
}

export async function getCatalogProductReviews(
  slug: string,
  options: {
    rating?: ReviewRating | '';
    sort?: 'newest' | 'oldest' | 'highest' | 'lowest' | 'helpful';
    hasImages?: boolean;
    page?: number;
    limit?: number;
  } = {},
): Promise<CatalogProductReviewPage> {
  const query = new URLSearchParams();
  if (options.rating) query.set('rating', String(options.rating));
  if (options.sort) query.set('sort', options.sort);
  if (options.hasImages) query.set('hasImages', 'true');
  if (options.page !== undefined) query.set('page', String(options.page));
  if (options.limit !== undefined) query.set('limit', String(options.limit));
  const suffix = query.size ? `?${query.toString()}` : '';
  return catalogRequest(
    `/api/catalog/products/${encodeURIComponent(slug)}/reviews${suffix}`,
    isCatalogProductReviewPage,
  );
}

export async function getReviewEligibility(productId: string): Promise<ReviewEligibility> {
  if (!isObjectIdString(productId)) {
    throw new AuthApiError('Sản phẩm yêu cầu đánh giá không hợp lệ.', 400, 'INVALID_INPUT');
  }
  const body = await authRequest<unknown>(
    `/api/customer/reviews/eligibility?productId=${encodeURIComponent(productId)}`,
  );
  if (
    !isReviewEligibility(body) ||
    body.productId !== productId ||
    body.items.some((item) => item.productId !== productId)
  ) {
    throw new AuthApiError('Backend trả về thông tin đánh giá không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body;
}

export async function listMyReviews(
  productId: string,
  options: { page?: number; limit?: number } = {},
): Promise<CustomerReviewPage> {
  if (!isObjectIdString(productId)) {
    throw new AuthApiError('Sản phẩm yêu cầu đánh giá không hợp lệ.', 400, 'INVALID_INPUT');
  }
  const query = new URLSearchParams({ productId });
  if (options.page !== undefined) query.set('page', String(options.page));
  if (options.limit !== undefined) query.set('limit', String(options.limit));
  const body = await authRequest<unknown>(`/api/customer/reviews?${query.toString()}`);
  if (!isCustomerReviewPage(body) || body.items.some((item) => item.productId !== productId)) {
    throw new AuthApiError('Backend trả về danh sách đánh giá của bạn không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body;
}

function customerReviewResponse(value: unknown): CustomerReview | null {
  if (isCustomerReview(value)) return value;
  if (isRecord(value) && isCustomerReview(value.review)) return value.review;
  return null;
}

function optionalReviewTitle(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && value.length <= 120);
}

export async function createProductReview(input: {
  orderItemId: string;
  rating: ReviewRating;
  title?: string;
  content: string;
  imageUrls?: string[];
  idempotencyKey: string;
}): Promise<CustomerReview> {
  if (
    !isNonEmptyText(input.orderItemId) ||
    !isReviewRating(input.rating) ||
    !optionalReviewTitle(input.title) ||
    !isNonEmptyText(input.content) ||
    !isNonEmptyText(input.idempotencyKey)
  ) {
    throw new AuthApiError('Thông tin đánh giá chưa đầy đủ.', 400, 'INVALID_INPUT');
  }
  const csrfToken = await ensureCsrfToken();
  const payload = {
    orderItemId: input.orderItemId,
    rating: input.rating,
    ...(input.title === undefined ? {} : { title: input.title }),
    content: input.content,
    ...(input.imageUrls === undefined ? {} : { imageUrls: input.imageUrls }),
    idempotencyKey: input.idempotencyKey,
  };
  const body = await authRequest<unknown>('/api/customer/reviews', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(payload),
  });
  const review = customerReviewResponse(body);
  if (!review) throw new AuthApiError('Backend không xác nhận đã lưu đánh giá.', 0, 'INVALID_RESPONSE');
  return review;
}

export async function toggleReviewHelpful(
  reviewId: string,
): Promise<{ helpful: boolean; helpfulCount: number }> {
  if (!isNonEmptyText(reviewId)) throw new AuthApiError('Đánh giá không hợp lệ.', 400, 'INVALID_INPUT');
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/customer/reviews/${encodeURIComponent(reviewId)}/helpful`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
  });
  if (!isRecord(body) || typeof body.helpful !== 'boolean' || !isSafeCount(body.helpfulCount)) {
    throw new AuthApiError('Backend trả về kết quả đánh dấu hữu ích không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return { helpful: body.helpful, helpfulCount: body.helpfulCount };
}

export async function uploadReviewImage(
  file: File,
): Promise<{ url: string; contentType: string; sizeBytes: number }> {
  const csrfToken = await ensureCsrfToken();
  const formData = new FormData();
  formData.append('file', file);
  const response = await authRequest<unknown>('/api/customer/reviews/images', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: formData,
  });
  if (
    !isRecord(response) ||
    typeof response.url !== 'string' ||
    typeof response.contentType !== 'string' ||
    !isSafeCount(response.sizeBytes)
  ) {
    throw new AuthApiError('Backend trả về ảnh đánh giá không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return { url: response.url, contentType: response.contentType, sizeBytes: response.sizeBytes };
}

export async function getMyHelpfulReviews(productId: string): Promise<string[]> {
  if (!isObjectIdString(productId)) {
    throw new AuthApiError('Sản phẩm yêu cầu đánh giá không hợp lệ.', 400, 'INVALID_INPUT');
  }
  const body = await authRequest<unknown>(
    `/api/customer/reviews/helpful?productId=${encodeURIComponent(productId)}`,
  );
  if (
    !isRecord(body) ||
    !Array.isArray(body.reviewIds) ||
    !body.reviewIds.every((item) => typeof item === 'string')
  ) {
    throw new AuthApiError('Backend trả về danh sách đánh dấu hữu ích không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.reviewIds;
}

export async function updateProductReview(
  id: string,
  input: {
    expectedVersion: number;
    rating: ReviewRating;
    title?: string;
    content: string;
    imageUrls?: string[];
  },
): Promise<CustomerReview> {
  if (
    !isNonEmptyText(id) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    input.expectedVersion < 0 ||
    !isReviewRating(input.rating) ||
    !optionalReviewTitle(input.title) ||
    !isNonEmptyText(input.content)
  ) {
    throw new AuthApiError('Thông tin cập nhật đánh giá chưa đầy đủ.', 400, 'INVALID_INPUT');
  }
  const csrfToken = await ensureCsrfToken();
  const payload = {
    expectedVersion: input.expectedVersion,
    rating: input.rating,
    ...(input.title === undefined ? {} : { title: input.title }),
    content: input.content,
    ...(input.imageUrls === undefined ? {} : { imageUrls: input.imageUrls }),
  };
  const body = await authRequest<unknown>(`/api/customer/reviews/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(payload),
  });
  const review = customerReviewResponse(body);
  if (!review || review.id !== id)
    throw new AuthApiError('Backend không xác nhận đã cập nhật đánh giá.', 0, 'INVALID_RESPONSE');
  return review;
}

export async function getCustomerWishlist(
  options: { page?: number; limit?: number } = {},
): Promise<WishlistPageDto> {
  const query = new URLSearchParams();
  if (options.page !== undefined) query.set('page', String(options.page));
  if (options.limit !== undefined) query.set('limit', String(options.limit));
  const suffix = query.size ? `?${query}` : '';
  const body = await authRequest<unknown>(`/api/customer/wishlist${suffix}`);
  if (!isWishlistPageDto(body))
    throw new AuthApiError('Backend trả về danh sách yêu thích không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export async function getCustomerWishlistStatus(
  productIds: readonly string[],
): Promise<WishlistStatusResponseDto> {
  if (productIds.length === 0 || productIds.length > 50 || productIds.some((id) => !isObjectIdString(id))) {
    throw new AuthApiError('Danh sách sản phẩm yêu cầu kiểm tra không hợp lệ.', 400, 'INVALID_INPUT');
  }
  const query = new URLSearchParams({ productIds: productIds.join(',') });
  const body = await authRequest<unknown>(`/api/customer/wishlist/status?${query}`);
  if (
    !isWishlistStatusResponseDto(body) ||
    body.items.length !== productIds.length ||
    body.items.some((item, index) => item.productId !== productIds[index])
  ) {
    throw new AuthApiError('Backend trả về trạng thái yêu thích không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body;
}

export async function addCustomerWishlistItem(
  productId: string,
): Promise<SavedProductProjection & { productId: string }> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/customer/wishlist/${encodeURIComponent(productId)}`, {
    method: 'PUT',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({}),
  });
  if (
    !body ||
    typeof body !== 'object' ||
    (body as { productId?: unknown }).productId !== productId ||
    !isSavedProductProjection(body)
  ) {
    throw new AuthApiError('Backend trả về trạng thái yêu thích không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as SavedProductProjection & { productId: string };
}

export async function removeCustomerWishlistItem(productId: string): Promise<void> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/customer/wishlist/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
    headers: { 'X-CSRF-Token': csrfToken },
  });
  if (!body || typeof body !== 'object' || (body as { removed?: unknown }).removed !== true) {
    throw new AuthApiError('Backend không xác nhận đã bỏ yêu thích.', 0, 'INVALID_RESPONSE');
  }
}

export async function getCustomerRecentlyViewed(): Promise<RecentlyViewedResponseDto> {
  const body = await authRequest<unknown>('/api/customer/recently-viewed');
  if (!isRecentlyViewedResponseDto(body))
    throw new AuthApiError('Backend trả về lịch sử xem không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export async function recordCustomerRecentlyViewed(productId: string): Promise<void> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>('/api/customer/recently-viewed/view', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ productId }),
  });
  if (
    !body ||
    typeof body !== 'object' ||
    (body as { productId?: unknown }).productId !== productId ||
    !isSavedProductProjection(body)
  ) {
    throw new AuthApiError('Backend không xác nhận đã ghi nhận lượt xem.', 0, 'INVALID_RESPONSE');
  }
}

export async function removeCustomerRecentlyViewed(productId: string): Promise<void> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/customer/recently-viewed/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
    headers: { 'X-CSRF-Token': csrfToken },
  });
  if (!body || typeof body !== 'object' || (body as { removed?: unknown }).removed !== true) {
    throw new AuthApiError('Backend không xác nhận đã xóa lượt xem.', 0, 'INVALID_RESPONSE');
  }
}

export async function clearCustomerRecentlyViewed(): Promise<void> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>('/api/customer/recently-viewed', {
    method: 'DELETE',
    headers: { 'X-CSRF-Token': csrfToken },
  });
  if (!body || typeof body !== 'object' || (body as { cleared?: unknown }).cleared !== true) {
    throw new AuthApiError('Backend không xác nhận đã xóa lịch sử xem.', 0, 'INVALID_RESPONSE');
  }
}

export async function mergeCustomerRecentlyViewed(
  snapshot: GuestHistorySyncSnapshot,
): Promise<RecentlyViewedMergeResponseDto> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>('/api/customer/recently-viewed/merge', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({
      syncAttemptId: snapshot.syncAttemptId,
      targetCustomerId: snapshot.targetCustomerId,
      items: snapshot.items,
    }),
  });
  if (!isRecentlyViewedMergeResponseDto(body))
    throw new AuthApiError('Backend trả về xác nhận đồng bộ không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

async function catalogMutation<T>(
  path: string,
  method: 'POST' | 'PATCH',
  payload: unknown,
  validator: (value: unknown) => value is T,
): Promise<T> {
  const csrfToken = await ensureCsrfToken();
  return catalogRequest(path, validator, {
    method,
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(payload),
  });
}

export async function getAdminReviews(
  query: {
    status?: 'PENDING' | 'APPROVED' | 'REJECTED' | '';
    q?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<AdminReviewPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const suffix = params.size ? `?${params.toString()}` : '';
  return catalogRequest(`/api/admin/reviews${suffix}`, isAdminReviewPage);
}

export async function moderateAdminReview(
  id: string,
  input: {
    expectedVersion: number;
    decision: 'APPROVE' | 'REJECT';
    reason?: string;
    idempotencyKey: string;
  },
): Promise<AdminReviewItem> {
  if (
    !isNonEmptyText(id) ||
    !Number.isSafeInteger(input.expectedVersion) ||
    input.expectedVersion < 0 ||
    (input.decision !== 'APPROVE' && input.decision !== 'REJECT') ||
    !isNonEmptyText(input.idempotencyKey)
  ) {
    throw new AuthApiError('Thông tin duyệt đánh giá chưa đầy đủ.', 400, 'INVALID_INPUT');
  }
  return catalogMutation(
    `/api/admin/reviews/${encodeURIComponent(id)}/review`,
    'PATCH',
    input,
    (value): value is AdminReviewItem => isAdminReviewItem(value) && value.id === id,
  );
}

export async function getAdminCatalogCategories(): Promise<CatalogCategory[]> {
  const body = await catalogRequest(
    '/api/admin/catalog/categories',
    (value): value is { categories: CatalogCategory[] } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        Array.isArray((value as { categories?: unknown }).categories) &&
        (value as { categories: unknown[] }).categories.every(isCatalogCategory),
      ),
  );
  return body.categories;
}

export async function getAdminSelectableProductCategories(
  filters: { q?: string; page?: number; limit?: 10 | 20 | 50 } = {},
): Promise<CatalogPage<AdminSelectableProductCategory>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') query.set(key, String(value));
  const suffix = query.size ? `?${query.toString()}` : '';
  return catalogRequest(
    `/api/admin/catalog/categories/selectable${suffix}`,
    (value): value is CatalogPage<AdminSelectableProductCategory> =>
      isCatalogPage(value, isAdminSelectableProductCategory),
  );
}

export async function getAdminCatalogProducts(
  filters: {
    q?: string;
    view?: 'active' | 'archived';
    categoryId?: string;
    businessStatus?: 'ACTIVE' | 'DISCONTINUED';
    variantActive?: boolean;
    page?: number;
    limit?: number;
  } = {},
): Promise<CatalogPage<AdminCatalogProduct>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  const suffix = query.size ? `?${query.toString()}` : '';
  const body = await catalogRequest(
    `/api/admin/catalog/products${suffix}`,
    (value): value is CatalogPage<AdminCatalogProduct> =>
      Boolean(isCatalogPage(value, isAdminCatalogProduct)),
  );
  const page = normalizeAdminCatalogProductPage(body);
  if (!page) throw new AuthApiError('Backend trả về danh sách sản phẩm không hợp lệ.', 0, 'INVALID_RESPONSE');
  return page;
}

export async function getAdminCatalogProduct(id: string): Promise<AdminCatalogProduct> {
  const body = await catalogRequest(
    `/api/admin/catalog/products/${encodeURIComponent(id)}`,
    (value): value is { product: AdminCatalogProduct } =>
      Boolean(isRecord(value) && isAdminCatalogProduct(value.product)),
  );
  const product = normalizeAdminCatalogProduct(body.product);
  if (!product) throw new AuthApiError('Backend trả về sản phẩm không hợp lệ.', 0, 'INVALID_RESPONSE');
  return product;
}

function isAdminSelectableProductCategory(value: unknown): value is AdminSelectableProductCategory {
  return (
    isRecord(value) &&
    isObjectIdString(value.id) &&
    typeof value.name === 'string' &&
    isObjectIdString(value.parentId) &&
    typeof value.parentName === 'string' &&
    typeof value.path === 'string'
  );
}

export interface CatalogLifecycleEventDto {
  id: string;
  targetType: 'PRODUCT' | 'VARIANT' | 'CATEGORY';
  targetId: string;
  action: 'ARCHIVE' | 'RESTORE';
  actorId: string;
  actorDisplayName: string | null;
  actorEmail?: string | null;
  occurredAt: string;
}

export interface AdminArchivedVariant extends CatalogVariant {
  productId: string;
  productName: string | null;
  productCode: string | null;
  productBusinessStatus: 'ACTIVE' | 'DISCONTINUED' | null;
  productIsArchived: boolean;
  lifecycleEvents: Array<
    Pick<CatalogLifecycleEventDto, 'id' | 'action' | 'actorId' | 'actorDisplayName' | 'occurredAt'>
  >;
}

export interface AdminArchivedCategory extends CatalogCategory {
  parentName: string | null;
  lifecycleEvents: Array<
    Pick<CatalogLifecycleEventDto, 'id' | 'action' | 'actorId' | 'actorDisplayName' | 'occurredAt'>
  >;
}

export interface AdminCategoryArchivePreview {
  root: { id: string; name: string };
  categories: Array<{
    id: string;
    name: string;
    parentId: string | null;
    isArchived: boolean;
    isActive: boolean;
    willArchive: boolean;
    isTarget: boolean;
  }>;
  blockers: Array<{
    productId: string;
    name: string;
    productCode: string;
    categoryId: string;
    categoryName: string;
  }>;
}

function isCatalogLifecycleEvent(value: unknown): value is CatalogLifecycleEventDto {
  if (!isRecord(value)) return false;
  return (
    isObjectIdString(value.id) &&
    ['PRODUCT', 'VARIANT', 'CATEGORY'].includes(String(value.targetType)) &&
    isObjectIdString(value.targetId) &&
    ['ARCHIVE', 'RESTORE'].includes(String(value.action)) &&
    isObjectIdString(value.actorId) &&
    (value.actorDisplayName === null || typeof value.actorDisplayName === 'string') &&
    (value.actorEmail === undefined || value.actorEmail === null || typeof value.actorEmail === 'string') &&
    isIsoDate(value.occurredAt)
  );
}

function isLifecycleEventListItem(value: unknown): value is AdminArchivedVariant['lifecycleEvents'][number] {
  if (!isRecord(value)) return false;
  return (
    isObjectIdString(value.id) &&
    ['ARCHIVE', 'RESTORE'].includes(String(value.action)) &&
    isObjectIdString(value.actorId) &&
    (value.actorDisplayName === null || typeof value.actorDisplayName === 'string') &&
    isIsoDate(value.occurredAt)
  );
}

function isAdminArchivedVariant(value: unknown): value is AdminArchivedVariant {
  if (!isRecord(value) || !isCatalogVariant(value)) return false;
  return (
    isObjectIdString(value.productId) &&
    (value.productName === null || typeof value.productName === 'string') &&
    (value.productCode === null || typeof value.productCode === 'string') &&
    (value.productBusinessStatus === null ||
      value.productBusinessStatus === 'ACTIVE' ||
      value.productBusinessStatus === 'DISCONTINUED') &&
    typeof value.productIsArchived === 'boolean' &&
    Array.isArray(value.lifecycleEvents) &&
    value.lifecycleEvents.every(isLifecycleEventListItem)
  );
}

function isAdminArchivedCategory(value: unknown): value is AdminArchivedCategory {
  if (!isCatalogCategory(value) || !isRecord(value)) return false;
  return (
    (value.parentName === null || typeof value.parentName === 'string') &&
    Array.isArray(value.lifecycleEvents) &&
    value.lifecycleEvents.every(isLifecycleEventListItem)
  );
}

function isAdminCategoryArchivePreview(value: unknown): value is AdminCategoryArchivePreview {
  if (
    !isRecord(value) ||
    !isRecord(value.root) ||
    !Array.isArray(value.categories) ||
    !Array.isArray(value.blockers)
  )
    return false;
  return (
    isObjectIdString(value.root.id) &&
    typeof value.root.name === 'string' &&
    value.categories.every(
      (category) =>
        isRecord(category) &&
        isObjectIdString(category.id) &&
        typeof category.name === 'string' &&
        (category.parentId === null || isObjectIdString(category.parentId)) &&
        typeof category.isArchived === 'boolean' &&
        typeof category.isActive === 'boolean' &&
        typeof category.willArchive === 'boolean' &&
        typeof category.isTarget === 'boolean',
    ) &&
    value.blockers.every(
      (blocker) =>
        isRecord(blocker) &&
        isObjectIdString(blocker.productId) &&
        typeof blocker.name === 'string' &&
        typeof blocker.productCode === 'string' &&
        isObjectIdString(blocker.categoryId) &&
        typeof blocker.categoryName === 'string',
    )
  );
}

export async function getAdminCategoryArchivePreview(id: string): Promise<AdminCategoryArchivePreview> {
  return catalogRequest(
    `/api/admin/catalog/categories/${encodeURIComponent(id)}/archive-preview`,
    isAdminCategoryArchivePreview,
  );
}

export async function getAdminArchivedVariants(
  filters: {
    view?: 'active' | 'archived';
    q?: string;
    productId?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<CatalogPage<AdminArchivedVariant>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, view: filters.view ?? 'archived' })) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  const suffix = query.size ? `?${query.toString()}` : '';
  return catalogRequest(
    `/api/admin/catalog/variants${suffix}`,
    (value): value is CatalogPage<AdminArchivedVariant> => isCatalogPage(value, isAdminArchivedVariant),
  );
}

export async function getAdminArchivedCategories(
  filters: { q?: string; page?: number; limit?: number } = {},
): Promise<CatalogPage<AdminArchivedCategory>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') query.set(key, String(value));
  const suffix = query.size ? `?${query.toString()}` : '';
  return catalogRequest(
    `/api/admin/catalog/categories/archived${suffix}`,
    (value): value is CatalogPage<AdminArchivedCategory> => isCatalogPage(value, isAdminArchivedCategory),
  );
}

export async function getAdminCatalogLifecycleEvents(
  filters: {
    targetType?: 'PRODUCT' | 'VARIANT' | 'CATEGORY';
    targetId?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<CatalogPage<CatalogLifecycleEventDto>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') query.set(key, String(value));
  const suffix = query.size ? `?${query.toString()}` : '';
  return catalogRequest(
    `/api/admin/catalog/lifecycle-events${suffix}`,
    (value): value is CatalogPage<CatalogLifecycleEventDto> => isCatalogPage(value, isCatalogLifecycleEvent),
  );
}

export async function archiveAdminCatalogRecord(
  target: 'products' | 'variants' | 'categories',
  id: string,
): Promise<void> {
  await catalogMutation(
    `/api/admin/catalog/${target}/${encodeURIComponent(id)}/archive`,
    'POST',
    {},
    (value): value is { lifecycleEvent: CatalogLifecycleEventDto } =>
      isRecord(value) && isCatalogLifecycleEvent(value.lifecycleEvent),
  );
}

export async function archiveAdminCategoryBranch(id: string): Promise<{ categoryIds: string[] }> {
  const body = await catalogMutation(
    `/api/admin/catalog/categories/${encodeURIComponent(id)}/archive`,
    'POST',
    {},
    (value): value is { lifecycleEvents: CatalogLifecycleEventDto[] } =>
      isRecord(value) &&
      Array.isArray(value.lifecycleEvents) &&
      value.lifecycleEvents.length > 0 &&
      value.lifecycleEvents.every(isCatalogLifecycleEvent),
  );
  return { categoryIds: body.lifecycleEvents.map((event) => event.targetId) };
}

export async function restoreAdminCatalogRecord(target: 'products' | 'variants', id: string): Promise<void> {
  await catalogMutation(
    `/api/admin/catalog/${target}/${encodeURIComponent(id)}/restore`,
    'POST',
    {},
    (value): value is { lifecycleEvent: CatalogLifecycleEventDto } =>
      isRecord(value) && isCatalogLifecycleEvent(value.lifecycleEvent),
  );
}

export async function restoreAdminCategory(id: string, targetParentId?: string): Promise<void> {
  await catalogMutation(
    `/api/admin/catalog/categories/${encodeURIComponent(id)}/restore`,
    'POST',
    targetParentId ? { targetParentId } : {},
    (value): value is { lifecycleEvent: CatalogLifecycleEventDto } =>
      isRecord(value) && isCatalogLifecycleEvent(value.lifecycleEvent),
  );
}

export async function saveAdminCategory(
  input: { name?: string; parentId?: string | null },
  id?: string,
): Promise<CatalogCategory> {
  const body = await catalogMutation(
    id ? `/api/admin/catalog/categories/${encodeURIComponent(id)}` : '/api/admin/catalog/categories',
    id ? 'PATCH' : 'POST',
    input,
    (value): value is { category: CatalogCategory } =>
      Boolean(
        value && typeof value === 'object' && isCatalogCategory((value as { category?: unknown }).category),
      ),
  );
  return body.category;
}

export async function saveAdminProduct(
  input: Record<string, unknown>,
  id?: string,
): Promise<AdminCatalogProduct> {
  const body = await catalogMutation(
    id ? `/api/admin/catalog/products/${encodeURIComponent(id)}` : '/api/admin/catalog/products',
    id ? 'PATCH' : 'POST',
    input,
    (value): value is { product: AdminCatalogProduct } =>
      Boolean(isRecord(value) && isAdminCatalogProduct(value.product)),
  );
  const product = normalizeAdminCatalogProduct(body.product);
  if (!product) throw new AuthApiError('Backend trả về sản phẩm không hợp lệ.', 0, 'INVALID_RESPONSE');
  return product;
}

export async function uploadAdminProductImage(file: File): Promise<CatalogImage> {
  const csrfToken = await ensureCsrfToken();
  const form = new FormData();
  form.append('file', file);
  const body = await catalogRequest(
    '/api/admin/catalog/images',
    (value): value is { url: string; contentType: string; sizeBytes: number } =>
      isRecord(value) &&
      typeof value.url === 'string' &&
      /^\/api\/catalog\/images\/[a-f\d]{24}$/i.test(value.url) &&
      typeof value.contentType === 'string' &&
      Number.isSafeInteger(value.sizeBytes),
    { method: 'POST', headers: { 'X-CSRF-Token': csrfToken }, body: form },
  );
  return { url: body.url, altText: '' };
}

export async function discardUnattachedAdminProductImage(url: string): Promise<void> {
  const match = /^\/api\/catalog\/images\/([a-f\d]{24})$/i.exec(url);
  if (!match) throw new AuthApiError('Ảnh sản phẩm không hợp lệ.', 0, 'INVALID_INPUT');
  const csrfToken = await ensureCsrfToken();
  await authRequest<void>(`/api/admin/catalog/images/${encodeURIComponent(match[1]!)}`, {
    method: 'DELETE',
    headers: { 'X-CSRF-Token': csrfToken },
  });
}

export async function saveAdminVariant(
  productId: string,
  input: Record<string, unknown>,
  id?: string,
): Promise<CatalogVariant> {
  const body = await catalogMutation(
    id
      ? `/api/admin/catalog/variants/${encodeURIComponent(id)}`
      : `/api/admin/catalog/products/${encodeURIComponent(productId)}/variants`,
    id ? 'PATCH' : 'POST',
    input,
    (value): value is { variant: CatalogVariant } =>
      Boolean(
        value && typeof value === 'object' && isCatalogVariant((value as { variant?: unknown }).variant),
      ),
  );
  return body.variant;
}

function isShippingGroup(value: unknown): value is ShippingGroupDto {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.code === 'string' &&
    typeof value.name === 'string' &&
    (value.description === null || typeof value.description === 'string') &&
    typeof value.perUnitSurchargeVnd === 'string' &&
    decimalIntegerPattern.test(value.perUnitSurchargeVnd) &&
    typeof value.isActive === 'boolean' &&
    (value.demoOnly === undefined || typeof value.demoOnly === 'boolean') &&
    Number.isSafeInteger(value.revision)
  );
}

function isAdminShippingLocality(value: unknown): value is AdminShippingLocality {
  if (!isRecord(value)) return false;
  const rate = value.rate;
  return (
    typeof value.id === 'string' &&
    typeof value.sourceLocalityCode === 'string' &&
    typeof value.name === 'string' &&
    typeof value.level === 'string' &&
    (rate === null ||
      (isRecord(rate) &&
        typeof rate.id === 'string' &&
        typeof rate.baseFeeVnd === 'string' &&
        decimalIntegerPattern.test(rate.baseFeeVnd) &&
        typeof rate.isServed === 'boolean' &&
        (rate.demoOnly === undefined || typeof rate.demoOnly === 'boolean') &&
        Number.isSafeInteger(rate.revision)))
  );
}

async function shippingAdminMutation<T>(
  path: string,
  method: 'POST' | 'PATCH',
  payload: unknown,
  validator: (value: unknown) => value is T,
): Promise<T> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(path, {
    method,
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(payload),
  });
  if (!validator(body))
    throw new AuthApiError('Backend trả về cấu hình giao hàng không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export async function getAdminShippingGroups(): Promise<ShippingGroupDto[]> {
  const body = await authRequest<unknown>('/api/admin/shipping/groups');
  if (!isRecord(body) || !Array.isArray(body.groups) || !body.groups.every(isShippingGroup)) {
    throw new AuthApiError('Danh sách nhóm vận chuyển không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.groups;
}

export async function getAdminShippingGroupsPage(
  filters: { q?: string; isActive?: boolean; page?: number; limit?: 10 | 20 | 50 } = {},
): Promise<ShippingGroupsPage> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') query.set(key, String(value));
  const body = await authRequest<unknown>(`/api/admin/shipping/groups?${query.toString()}`);
  if (
    !isRecord(body) ||
    !Array.isArray(body.groups) ||
    !body.groups.every(isShippingGroup) ||
    !Number.isSafeInteger(body.page) ||
    !Number.isSafeInteger(body.pageSize) ||
    !Number.isSafeInteger(body.totalItems) ||
    !Number.isSafeInteger(body.totalPages)
  ) {
    throw new AuthApiError('Danh sách nhóm vận chuyển không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as ShippingGroupsPage;
}

export function saveAdminShippingGroup(
  input: {
    code?: string;
    name?: string;
    description?: string | null;
    perUnitSurchargeVnd: string;
    isActive: boolean;
    expectedRevision?: number;
  },
  id?: string,
): Promise<{ group: ShippingGroupDto }> {
  const path = id ? `/api/admin/shipping/groups/${encodeURIComponent(id)}` : '/api/admin/shipping/groups';
  return shippingAdminMutation(
    path,
    id ? 'PATCH' : 'POST',
    input,
    (value): value is { group: ShippingGroupDto } => isRecord(value) && isShippingGroup(value.group),
  );
}

export interface AdminVoucherDto {
  id: string;
  code: string;
  name: string;
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: string;
  maxDiscountVnd: string | null;
  applicability: 'ALL' | 'CATEGORY' | 'PRODUCT' | 'MIXED';
  categoryIds: string[];
  productIds: string[];
  customerEligibility: 'ALL' | 'NEW_CUSTOMER' | 'SPECIFIC_CUSTOMERS';
  customerIds: string[];
  minOrderVnd: string | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  usedCount: number;
  status: 'ACTIVE' | 'INACTIVE' | 'EXPIRED';
  startsAt: string;
  endsAt: string;
  previousCodes?: string[];
  version: number;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

function isAdminVoucherDto(value: unknown): value is AdminVoucherDto {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.code === 'string' &&
    typeof value.name === 'string' &&
    (value.discountType === 'PERCENTAGE' || value.discountType === 'FIXED_AMOUNT') &&
    typeof value.discountValue === 'string' &&
    (value.maxDiscountVnd === null || typeof value.maxDiscountVnd === 'string') &&
    ['ALL', 'CATEGORY', 'PRODUCT', 'MIXED'].includes(String(value.applicability)) &&
    Array.isArray(value.categoryIds) &&
    value.categoryIds.every((id) => typeof id === 'string') &&
    Array.isArray(value.productIds) &&
    value.productIds.every((id) => typeof id === 'string') &&
    ['ALL', 'NEW_CUSTOMER', 'SPECIFIC_CUSTOMERS'].includes(String(value.customerEligibility)) &&
    Array.isArray(value.customerIds) &&
    value.customerIds.every((id) => typeof id === 'string') &&
    (value.minOrderVnd === null || typeof value.minOrderVnd === 'string') &&
    (value.usageLimit === null || typeof value.usageLimit === 'number') &&
    (value.perCustomerLimit === null || typeof value.perCustomerLimit === 'number') &&
    typeof value.usedCount === 'number' &&
    ['ACTIVE', 'INACTIVE', 'EXPIRED'].includes(String(value.status)) &&
    typeof value.startsAt === 'string' &&
    typeof value.endsAt === 'string' &&
    typeof value.version === 'number'
  );
}

export async function getAdminVouchers(
  filters: { q?: string; status?: string; type?: string; page?: number; limit?: number } = {},
): Promise<{
  items: AdminVoucherDto[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}> {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.status && filters.status !== 'all') params.set('status', filters.status);
  if (filters.type && filters.type !== 'all') params.set('type', filters.type);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  const suffix = params.toString() ? `?${params.toString()}` : '';
  const body = await authRequest<unknown>(`/api/admin/vouchers${suffix}`);
  if (!isRecord(body) || !Array.isArray(body.items) || !body.items.every(isAdminVoucherDto))
    throw new AuthApiError('Danh sách voucher không hợp lệ.', 0, 'INVALID_RESPONSE');
  return {
    items: body.items,
    page: typeof body.page === 'number' ? body.page : 1,
    pageSize: typeof body.pageSize === 'number' ? body.pageSize : (filters.limit ?? 10),
    totalItems: typeof body.totalItems === 'number' ? body.totalItems : (body.items as unknown[]).length,
    totalPages: typeof body.totalPages === 'number' ? body.totalPages : 1,
  };
}

export async function createAdminVoucher(
  input: Record<string, unknown>,
): Promise<{ id: string; code: string }> {
  const body = await authRequest<unknown>('/api/admin/vouchers', {
    method: 'POST',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: JSON.stringify(input),
  });
  if (
    !isRecord(body) ||
    !isRecord(body.voucher) ||
    typeof body.voucher.id !== 'string' ||
    typeof body.voucher.code !== 'string'
  ) {
    throw new AuthApiError('Voucher trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return { id: body.voucher.id, code: body.voucher.code };
}

export async function updateAdminVoucher(
  id: string,
  input: Record<string, unknown>,
): Promise<AdminVoucherDto> {
  const body = await authRequest<unknown>(`/api/admin/vouchers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: JSON.stringify(input),
  });
  if (!isRecord(body) || !isAdminVoucherDto(body.voucher)) {
    throw new AuthApiError('Voucher cập nhật không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.voucher;
}

export async function updateAdminVoucherStatus(id: string, status: 'ACTIVE' | 'INACTIVE'): Promise<void> {
  await authRequest<unknown>(`/api/admin/vouchers/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: JSON.stringify({ status }),
  });
}

export async function getAdminShippingLocalities(): Promise<AdminShippingLocalitiesResponse> {
  const body = await authRequest<unknown>('/api/admin/shipping/localities');
  if (
    !isRecord(body) ||
    typeof body.available !== 'boolean' ||
    !Array.isArray(body.localities) ||
    !body.localities.every(isAdminShippingLocality)
  ) {
    throw new AuthApiError('Danh sách khu vực giao hàng không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  if (
    body.available &&
    (!isRecord(body.catalogVersion) ||
      typeof body.catalogVersion.id !== 'string' ||
      typeof body.catalogVersion.publisher !== 'string' ||
      typeof body.catalogVersion.version !== 'string' ||
      typeof body.catalogVersion.checksumSha256 !== 'string')
  ) {
    throw new AuthApiError('Thông tin phiên bản danh sách địa phương không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as AdminShippingLocalitiesResponse;
}

export function saveAdminShippingRate(
  input: {
    localityId?: string;
    baseFeeVnd: string;
    isServed: boolean;
    expectedRevision?: number;
  },
  id?: string,
): Promise<{
  rate: {
    id: string;
    localityId: string;
    baseFeeVnd: string;
    isServed: boolean;
    demoOnly?: boolean;
    revision: number;
  };
}> {
  const path = id ? `/api/admin/shipping/rates/${encodeURIComponent(id)}` : '/api/admin/shipping/rates';
  return shippingAdminMutation(
    path,
    id ? 'PATCH' : 'POST',
    input,
    (
      value,
    ): value is {
      rate: {
        id: string;
        localityId: string;
        baseFeeVnd: string;
        isServed: boolean;
        demoOnly?: boolean;
        revision: number;
      };
    } => {
      if (!isRecord(value) || !isRecord(value.rate)) return false;
      return (
        typeof value.rate.id === 'string' &&
        typeof value.rate.localityId === 'string' &&
        typeof value.rate.baseFeeVnd === 'string' &&
        decimalIntegerPattern.test(value.rate.baseFeeVnd) &&
        typeof value.rate.isServed === 'boolean' &&
        (value.rate.demoOnly === undefined || typeof value.rate.demoOnly === 'boolean') &&
        Number.isSafeInteger(value.rate.revision)
      );
    },
  );
}

const orderStatuses = new Set<OrderStatus>([
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPING',
  'COMPLETED',
  'CANCELLED',
]);

function isOrderItemImageUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (/^\/api\/catalog\/images\/[a-f\d]{24}$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function isOrderItemSnapshot(value: unknown): value is OrderItemSnapshot {
  if (!isRecord(value) || !isRecord(value.attributes) || !isRecord(value.shippingGroup)) return false;
  const group = value.shippingGroup;
  const decimalFields = ['unitPriceVnd', 'quantity', 'lineTotalVnd'];
  const feeFields = ['perUnitSurchargeVnd', 'quantityCharged', 'surchargeTotalVnd'];
  return (
    typeof value.id === 'string' &&
    typeof value.variantId === 'string' &&
    (value.productId === undefined || typeof value.productId === 'string') &&
    (value.productSlug === undefined || typeof value.productSlug === 'string') &&
    (value.imageUrl === undefined || value.imageUrl === null || isOrderItemImageUrl(value.imageUrl)) &&
    typeof value.productName === 'string' &&
    typeof value.sku === 'string' &&
    Object.values(value.attributes).every((item) => typeof item === 'string') &&
    decimalFields.every(
      (field) => typeof value[field] === 'string' && decimalIntegerPattern.test(value[field] as string),
    ) &&
    typeof group.code === 'string' &&
    typeof group.name === 'string' &&
    feeFields.every(
      (field) => typeof group[field] === 'string' && decimalIntegerPattern.test(group[field] as string),
    )
  );
}

export function isOrderSnapshot(value: unknown): value is OrderSnapshot {
  if (!isRecord(value) || !isRecord(value.shippingAddress) || !isRecord(value.shippingRateSnapshot))
    return false;
  const shippingAddress = value.shippingAddress;
  const shippingRateSnapshot = value.shippingRateSnapshot;
  const addressFields = [
    'recipientName',
    'phone',
    'streetAddress',
    'localityId',
    'localityCode',
    'localityName',
    'catalogVersionId',
  ];
  const rateFields = ['localityId', 'localityCode', 'localityName', 'catalogVersionId'];
  const amounts = ['subtotalVnd', 'shippingFeeVnd', 'discountVnd', 'totalVnd'];
  const validSimulatorMarker =
    value.simulationProviderId === undefined ||
    value.simulationProviderId === null ||
    value.simulationProviderId === 'LOCAL_SIMULATOR';
  const validDemoOnlyMarker = value.demoOnly === undefined || typeof value.demoOnly === 'boolean';
  const validDeadlinePolicy =
    value.deadlinePolicyVersion === '008_V1'
      ? value.paymentExpiresAt === null &&
        typeof value.paymentDueAt === 'string' &&
        typeof value.verificationEndsAt === 'string' &&
        Number.isFinite(Date.parse(value.paymentDueAt)) &&
        Number.isFinite(Date.parse(value.verificationEndsAt)) &&
        Date.parse(value.verificationEndsAt) - Date.parse(value.paymentDueAt) === 5 * 60_000
      : value.deadlinePolicyVersion === 'COD_V1'
        ? value.paymentExpiresAt === null && value.paymentDueAt === null && value.verificationEndsAt === null
        : value.deadlinePolicyVersion === null &&
          typeof value.paymentExpiresAt === 'string' &&
          Number.isFinite(Date.parse(value.paymentExpiresAt)) &&
          value.paymentDueAt === null &&
          value.verificationEndsAt === null;
  const paymentSummary = value.paymentSummary;
  const refundSummary = value.refundSummary;
  const refundTotals = value.refundTotals;
  const validRefundTotals =
    refundTotals === undefined ||
    (isRecord(refundTotals) &&
      ['NONE', 'AVAILABLE', 'INCOMPLETE'].includes(String(refundTotals.dataState)) &&
      ['targetAmountVnd', 'refundedAmountVnd', 'remainingAmountVnd'].every(
        (field) =>
          refundTotals[field] === null ||
          (typeof refundTotals[field] === 'string' &&
            decimalIntegerPattern.test(refundTotals[field] as string)),
      ));
  const validPayment = paymentSummary === null || isCustomerPaymentSummaryDto(paymentSummary);
  const validRefund = refundSummary === null || isCustomerRefundSummaryDto(refundSummary);
  const hasLocalPaymentIdentity =
    isRecord(paymentSummary) &&
    (paymentSummary.method === 'LOCAL_SIMULATOR' || paymentSummary.providerId === 'LOCAL_SIMULATOR');
  const hasAdminDemoPaymentIdentity =
    isRecord(paymentSummary) && paymentSummary.method === 'ADMIN_DEMO_FIXTURE';
  const hasLocalOrderIdentity = value.simulationProviderId === 'LOCAL_SIMULATOR';
  const paymentDeadlinesMatch =
    paymentSummary === null ||
    (isCustomerPaymentSummaryDto(paymentSummary) &&
      value.deadlinePolicyVersion === paymentSummary.deadlinePolicyVersion &&
      paymentSummary.paymentDueAt === value.paymentDueAt &&
      paymentSummary.verificationEndsAt === value.verificationEndsAt);
  return (
    validRefundTotals &&
    typeof value.id === 'string' &&
    typeof value.orderCode === 'string' &&
    typeof value.status === 'string' &&
    orderStatuses.has(value.status as OrderStatus) &&
    Number.isSafeInteger(value.version) &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    (value.deliveredAt === undefined ||
      value.deliveredAt === null ||
      (typeof value.deliveredAt === 'string' && Number.isFinite(Date.parse(value.deliveredAt)))) &&
    (value.deliveryFailure === undefined ||
      value.deliveryFailure === null ||
      (isRecord(value.deliveryFailure) &&
        typeof value.deliveryFailure.reason === 'string' &&
        typeof value.deliveryFailure.actorId === 'string' &&
        typeof value.deliveryFailure.at === 'string' &&
        Number.isFinite(Date.parse(value.deliveryFailure.at)))) &&
    validDeadlinePolicy &&
    validSimulatorMarker &&
    validDemoOnlyMarker &&
    validPayment &&
    validRefund &&
    paymentDeadlinesMatch &&
    hasLocalOrderIdentity === hasLocalPaymentIdentity &&
    (!hasLocalOrderIdentity ||
      (isRecord(paymentSummary) &&
        paymentSummary.method === 'LOCAL_SIMULATOR' &&
        paymentSummary.providerId === 'LOCAL_SIMULATOR')) &&
    (!hasAdminDemoPaymentIdentity ||
      (value.demoOnly === true &&
        isRecord(paymentSummary) &&
        paymentSummary.providerId === 'ADMIN_DEMO_FIXTURE' &&
        paymentSummary.demoOnly === true)) &&
    amounts.every(
      (field) => typeof value[field] === 'string' && decimalIntegerPattern.test(value[field] as string),
    ) &&
    addressFields.every((field) => typeof shippingAddress[field] === 'string') &&
    (shippingAddress.wardCode === undefined ||
      (typeof shippingAddress.wardCode === 'string' && /^\d{5}$/u.test(shippingAddress.wardCode))) &&
    (shippingAddress.wardName === undefined || typeof shippingAddress.wardName === 'string') &&
    rateFields.every((field) => typeof shippingRateSnapshot[field] === 'string') &&
    ['baseFeeVnd', 'groupSurchargeVnd', 'totalShippingFeeVnd'].every(
      (field) =>
        typeof shippingRateSnapshot[field] === 'string' &&
        decimalIntegerPattern.test(shippingRateSnapshot[field] as string),
    ) &&
    Number.isSafeInteger(shippingRateSnapshot.rateRevision) &&
    Array.isArray(shippingRateSnapshot.groupRevisions) &&
    Array.isArray(shippingRateSnapshot.assignmentRevisions) &&
    Array.isArray(value.items) &&
    value.items.every(isOrderItemSnapshot) &&
    Array.isArray(value.statusHistory) &&
    value.statusHistory.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.status === 'string' &&
        orderStatuses.has(entry.status as OrderStatus) &&
        typeof entry.at === 'string',
    ) &&
    (value.shippingEligible === undefined || typeof value.shippingEligible === 'boolean') &&
    (value.paidCancellationPending === undefined || typeof value.paidCancellationPending === 'boolean') &&
    (value.completionEligible === undefined || typeof value.completionEligible === 'boolean')
  );
}

export function isAdminOrderDetailSnapshot(value: unknown): value is AdminOrderDetailSnapshot {
  if (!isRecord(value) || !isAdminOrderFinancialSummaryDto(value.financialSummary)) return false;
  const validMoneyOrMissing = (field: unknown) =>
    field === null || (typeof field === 'string' && decimalIntegerPattern.test(field));
  if (
    !validMoneyOrMissing(value.subtotalVnd) ||
    !validMoneyOrMissing(value.shippingFeeVnd) ||
    !validMoneyOrMissing(value.discountVnd) ||
    !validMoneyOrMissing(value.totalVnd)
  )
    return false;
  if (
    value.shippingRateSnapshot !== null &&
    value.shippingRateSnapshot !== undefined &&
    !isRecord(value.shippingRateSnapshot)
  )
    return false;
  if (value.paymentSummary !== null && !isCustomerPaymentSummaryDto(value.paymentSummary)) return false;
  if (value.refundSummary !== null && !isCustomerRefundSummaryDto(value.refundSummary)) return false;

  const placeholderRate = {
    localityId: 'legacy-missing',
    localityCode: 'legacy-missing',
    localityName: 'legacy-missing',
    catalogVersionId: 'legacy-missing',
    baseFeeVnd: '0',
    groupSurchargeVnd: '0',
    totalShippingFeeVnd: '0',
    rateRevision: 0,
    groupRevisions: [],
    assignmentRevisions: [],
  };
  const normalized = {
    ...value,
    subtotalVnd: typeof value.subtotalVnd === 'string' ? value.subtotalVnd : '0',
    shippingFeeVnd: typeof value.shippingFeeVnd === 'string' ? value.shippingFeeVnd : '0',
    discountVnd: typeof value.discountVnd === 'string' ? value.discountVnd : '0',
    voucherCode: typeof value.voucherCode === 'string' ? value.voucherCode : null,
    totalVnd: typeof value.totalVnd === 'string' ? value.totalVnd : '0',
    shippingRateSnapshot: value.shippingRateSnapshot ?? placeholderRate,
    paymentSummary: null,
    refundSummary: null,
    simulationProviderId: null,
  };
  if (!isOrderSnapshot(normalized)) return false;

  const payment = value.paymentSummary;
  if (
    payment &&
    (payment.deadlinePolicyVersion !== value.deadlinePolicyVersion ||
      payment.paymentDueAt !== value.paymentDueAt ||
      payment.verificationEndsAt !== value.verificationEndsAt)
  )
    return false;
  const summary = value.financialSummary;
  if (value.simulationProviderId === 'LOCAL_SIMULATOR' && !summary.collection.demoOnly) return false;
  if (
    value.simulationProviderId === 'LOCAL_SIMULATOR' &&
    summary.collection.dataState === 'AVAILABLE' &&
    (summary.collection.method !== 'LOCAL_SIMULATOR' || summary.collection.providerId !== 'LOCAL_SIMULATOR')
  )
    return false;
  if (
    summary.collection.method === 'LOCAL_SIMULATOR' &&
    (summary.collection.providerId !== 'LOCAL_SIMULATOR' || value.simulationProviderId !== 'LOCAL_SIMULATOR')
  )
    return false;
  if (
    summary.collection.method === 'ADMIN_DEMO_FIXTURE' &&
    (value.demoOnly !== true ||
      summary.collection.providerId !== 'ADMIN_DEMO_FIXTURE' ||
      !summary.collection.demoOnly)
  )
    return false;
  return true;
}

function isOrderListResponse(value: unknown): value is OrderListResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.orders) &&
    value.orders.every(isOrderSnapshot) &&
    Number.isSafeInteger(value.page) &&
    Number.isSafeInteger(value.limit) &&
    Number.isSafeInteger(value.totalItems) &&
    Number.isSafeInteger(value.totalPages)
  );
}

const adminPaymentStatuses = new Set(['UNPAID', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED']);
const adminPaymentMethods = new Set([
  'BANK_TRANSFER',
  'LOCAL_SIMULATOR',
  'ADMIN_DEMO_FIXTURE',
  'COD',
  'VNPAY',
]);
const adminOrderStatusSet = new Set<OrderStatus>([
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPING',
  'COMPLETED',
  'CANCELLED',
]);

function isAdminPaymentDto(value: unknown): value is AdminPaymentDto {
  if (
    !isRecord(value) ||
    !isRecord(value.order) ||
    typeof value.id !== 'string' ||
    typeof value.customerId !== 'string' ||
    typeof value.method !== 'string' ||
    !adminPaymentMethods.has(value.method) ||
    !(value.demoOnly === undefined || typeof value.demoOnly === 'boolean') ||
    !(value.providerId === undefined || value.providerId === null || typeof value.providerId === 'string') ||
    (value.method === 'LOCAL_SIMULATOR' && value.providerId !== 'LOCAL_SIMULATOR') ||
    (value.method === 'ADMIN_DEMO_FIXTURE' &&
      (value.providerId !== 'ADMIN_DEMO_FIXTURE' || value.demoOnly !== true)) ||
    typeof value.status !== 'string' ||
    !adminPaymentStatuses.has(value.status) ||
    !['amountDueVnd', 'verifiedReceivedAmountVnd'].every(
      (key) => typeof value[key] === 'string' && decimalIntegerPattern.test(value[key] as string),
    ) ||
    !Number.isSafeInteger(value.version) ||
    !Array.isArray(value.attempts) ||
    !Array.isArray(value.receipts) ||
    !Array.isArray(value.reconciliations) ||
    !Array.isArray(value.refunds)
  )
    return false;
  return (
    typeof value.order.id === 'string' &&
    typeof value.order.orderCode === 'string' &&
    typeof value.order.status === 'string' &&
    adminOrderStatusSet.has(value.order.status as OrderStatus) &&
    (value.order.demoOnly === undefined || typeof value.order.demoOnly === 'boolean') &&
    (value.method !== 'ADMIN_DEMO_FIXTURE' || (value.demoOnly === true && value.order.demoOnly === true)) &&
    Number.isSafeInteger(value.order.version) &&
    typeof value.order.customerId === 'string' &&
    typeof value.order.totalVnd === 'string' &&
    decimalIntegerPattern.test(value.order.totalVnd) &&
    typeof value.order.createdAt === 'string' &&
    (value.order.paymentDueAt === null || typeof value.order.paymentDueAt === 'string') &&
    (value.order.verificationEndsAt === null || typeof value.order.verificationEndsAt === 'string') &&
    (value.method === 'COD'
      ? value.paymentDueAt === null && value.verificationEndsAt === null
      : typeof value.paymentDueAt === 'string' && typeof value.verificationEndsAt === 'string')
  );
}

function isAdminPaymentPage(value: unknown): value is AdminPaymentPage {
  return (
    isRecord(value) &&
    Array.isArray(value.payments) &&
    value.payments.every(isAdminPaymentDto) &&
    Number.isSafeInteger(value.page) &&
    Number.isSafeInteger(value.limit) &&
    Number.isSafeInteger(value.totalItems) &&
    Number.isSafeInteger(value.totalPages)
  );
}

function isAdminRefundDto(value: unknown): value is AdminRefundDto {
  return (
    isRecord(value) &&
    isRecord(value.order) &&
    isRecord(value.payment) &&
    typeof value.id === 'string' &&
    typeof value.status === 'string' &&
    typeof value.reason === 'string' &&
    typeof value.demoOnly === 'boolean' &&
    ['targetAmountVnd', 'amountRefundedVnd', 'remainingAmountVnd'].every(
      (key) => typeof value[key] === 'string' && decimalIntegerPattern.test(value[key] as string),
    ) &&
    Number.isSafeInteger(value.version) &&
    typeof value.order.id === 'string' &&
    typeof value.order.orderCode === 'string' &&
    typeof value.order.status === 'string' &&
    adminOrderStatusSet.has(value.order.status as OrderStatus) &&
    Number.isSafeInteger(value.order.version) &&
    typeof value.payment.id === 'string' &&
    typeof value.payment.method === 'string' &&
    adminPaymentMethods.has(value.payment.method) &&
    (value.payment.demoOnly === undefined || typeof value.payment.demoOnly === 'boolean') &&
    (value.payment.providerId === undefined ||
      value.payment.providerId === null ||
      typeof value.payment.providerId === 'string') &&
    (value.payment.method !== 'LOCAL_SIMULATOR' || value.payment.providerId === 'LOCAL_SIMULATOR') &&
    (value.payment.method !== 'ADMIN_DEMO_FIXTURE' ||
      (value.demoOnly &&
        value.payment.providerId === 'ADMIN_DEMO_FIXTURE' &&
        value.payment.demoOnly === true)) &&
    typeof value.payment.status === 'string' &&
    Array.isArray(value.receiptEventIds) &&
    (value.customerName === undefined ||
      value.customerName === null ||
      typeof value.customerName === 'string') &&
    value.receiptEventIds.every((id) => typeof id === 'string') &&
    Array.isArray(value.transfers) &&
    isRefundWorkflowStages(value.workflowStages)
  );
}

function isRefundWorkflowStages(value: unknown): value is RefundWorkflowStageDto[] {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every(
      (stage) =>
        isRecord(stage) &&
        ['complete', 'pending', 'rejected', 'not-applicable', 'missing'].includes(String(stage.state)),
    )
  );
}

function isAdminRefundPage(value: unknown): value is AdminRefundPage {
  return (
    isRecord(value) &&
    Array.isArray(value.refunds) &&
    value.refunds.every(isAdminRefundDto) &&
    Number.isSafeInteger(value.page) &&
    Number.isSafeInteger(value.limit) &&
    Number.isSafeInteger(value.totalItems) &&
    Number.isSafeInteger(value.totalPages)
  );
}

function orderQuery(
  filters: {
    page?: number;
    limit?: number;
    status?: OrderStatus;
    q?: string;
    from?: string;
    to?: string;
  } = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') query.set(key, String(value));
  return query.size ? `?${query.toString()}` : '';
}

export async function getCustomerOrders(
  filters: {
    page?: number;
    limit?: number;
    status?: OrderStatus;
    q?: string;
    from?: string;
    to?: string;
  } = {},
): Promise<OrderListResponse> {
  const body = await authRequest<unknown>(`/api/orders${orderQuery(filters)}`);
  if (!isOrderListResponse(body))
    throw new AuthApiError('Danh sách đơn hàng trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export async function getCustomerOrder(orderId: string): Promise<OrderSnapshot> {
  const body = await authRequest<unknown>(`/api/orders/${encodeURIComponent(orderId)}`);
  if (!isRecord(body) || !isOrderSnapshot(body.order))
    throw new AuthApiError('Chi tiết đơn hàng trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.order;
}

export type LocalPaymentSimulatorScenario =
  | 'SUCCESS'
  | 'FAILURE'
  | 'PENDING'
  | 'TIMEOUT_UNKNOWN'
  | 'DELAYED_CALLBACK'
  | 'DUPLICATE_CALLBACK'
  | 'LATE_RECEIPT'
  | 'QUERY';

export interface LocalPaymentSimulatorActionResponse {
  status: string;
  eventId: string | null;
  duplicate: boolean;
}

export async function createLocalPaymentSimulatorAction(
  orderId: string,
  scenario: LocalPaymentSimulatorScenario,
): Promise<LocalPaymentSimulatorActionResponse> {
  const body = await authRequest<unknown>(
    `/api/orders/${encodeURIComponent(orderId)}/local-simulator/actions`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify({ scenario, idempotencyKey: crypto.randomUUID() }),
    },
  );
  if (
    !isRecord(body) ||
    typeof body.status !== 'string' ||
    !(body.eventId === null || typeof body.eventId === 'string') ||
    typeof body.duplicate !== 'boolean'
  ) {
    throw new AuthApiError('Kết quả mô phỏng trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as LocalPaymentSimulatorActionResponse;
}

export function isVnpaySandboxPayUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    const allowedOrigin =
      url.origin === 'https://sandbox.vnpaytest.vn' || url.origin === 'https://sandbox.vnpayment.vn';
    return (
      allowedOrigin &&
      url.pathname === '/paymentv2/vpcpay.html' &&
      !url.username &&
      !url.password &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export interface SavedProductProjection {
  product: CatalogProduct | null;
  unavailable: boolean;
}

export interface WishlistItemDto extends SavedProductProjection {
  id: string;
  productId: string;
  createdAt: string;
}

export interface WishlistPageDto {
  items: WishlistItemDto[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface WishlistStatusResponseDto {
  items: Array<{ productId: string; saved: boolean }>;
}

export interface RecentlyViewedItemDto extends SavedProductProjection {
  productId: string;
  lastViewedAt: string;
}

export interface RecentlyViewedResponseDto {
  items: RecentlyViewedItemDto[];
  version: number;
}

export interface GuestHistorySyncSnapshot {
  syncAttemptId: string;
  targetCustomerId: string;
  items: Array<{ productId: string; lastViewedAt: string }>;
}

export interface RecentlyViewedMergeResponseDto extends RecentlyViewedResponseDto {
  syncAttemptId: string;
  targetCustomerId: string;
}
export async function getCustomerPaymentLink(orderId: string): Promise<string | null> {
  const body = await authRequest<unknown>(`/api/orders/${encodeURIComponent(orderId)}/payment-link`);
  if (!isRecord(body) || !(body.handoffUrl === null || isVnpaySandboxPayUrl(body.handoffUrl)))
    throw new AuthApiError('Liên kết thanh toán trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.handoffUrl;
}
export async function getVnpayReturnOrder(ref: string): Promise<string> {
  const body = await authRequest<unknown>(`/api/payments/vnpay/return-status?ref=${encodeURIComponent(ref)}`);
  if (!isRecord(body) || typeof body.orderId !== 'string' || !/^[a-f\d]{24}$/i.test(body.orderId))
    throw new AuthApiError('Không tìm thấy đơn hàng.', 0, 'INVALID_RESPONSE');
  return body.orderId;
}
export async function retryCustomerPaymentAttempt(
  orderId: string,
  idempotencyKey: string = crypto.randomUUID(),
): Promise<{ attemptId: string; status: string; handoffUrl?: string | null }> {
  const body = await authRequest<unknown>(`/api/orders/${encodeURIComponent(orderId)}/payment-attempts`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: JSON.stringify({ idempotencyKey }),
  });
  if (
    !isRecord(body) ||
    !isRecord(body.attempt) ||
    typeof body.attempt.id !== 'string' ||
    typeof body.attempt.status !== 'string'
  ) {
    throw new AuthApiError('Kết quả thử lại thanh toán trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  if (body.handoffUrl !== undefined && body.handoffUrl !== null && !isVnpaySandboxPayUrl(body.handoffUrl))
    throw new AuthApiError('Liên kết thanh toán trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return {
    attemptId: body.attempt.id,
    status: body.attempt.status,
    ...(body.handoffUrl !== undefined ? { handoffUrl: body.handoffUrl as string | null } : {}),
  };
}

export async function cancelCustomerOrder(
  orderId: string,
  expectedVersion: number,
): Promise<{ status: 'CANCELLED'; reason: 'CUSTOMER_REQUEST'; idempotent: boolean }> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ expectedVersion }),
  });
  if (
    !isRecord(body) ||
    body.status !== 'CANCELLED' ||
    body.reason !== 'CUSTOMER_REQUEST' ||
    typeof body.idempotent !== 'boolean'
  ) {
    throw new AuthApiError('Kết quả hủy đơn trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as { status: 'CANCELLED'; reason: 'CUSTOMER_REQUEST'; idempotent: boolean };
}

export interface CustomerReturnRequestDto {
  id: string;
  orderId: string;
  orderCode: string;
  customerId: string;
  customerName?: string | null;
  demoOnly?: boolean;
  type: 'RETURN_DELIVERED' | 'CANCEL_PAID_BEFORE_SHIPPING';
  paymentMethod: string | null;
  reason: string | null;
  status: string;
  version: number;
  createdAt: string;
  lines: Array<{
    orderItemId: string;
    sku: string;
    requestedQty: string;
    approvedQty: string;
    receivedQty: string;
    acceptedQty: string;
    unitPaidVnd: string;
    reason: string;
    description: string;
    explanation: string;
    visibleDefect: boolean;
    evidenceIds: string[];
    decisionReason: string | null;
    inspectionReason: string | null;
    storeFault: boolean | null;
  }>;
  history: Array<{ status: string; at: string; actorId: string; reason: string | null }>;
  workflowStages: RefundWorkflowStageDto[];
  stockReceipt: {
    id: string;
    receiptCode: string;
    postedAt: string | null;
    lines: Array<{ orderItemId: string; quantity: string }>;
  } | null;
  inventoryHandling?: {
    id: string;
    handledAt: string;
    receiptId: string | null;
    lines: Array<{
      orderItemId: string;
      receivedQty: string;
      sellableQty: string;
      unsellableQty: string;
      note: string;
    }>;
  } | null;
  refund: {
    id: string;
    status: string;
    version: number;
    targetAmountVnd: string;
    shippingAmountVnd: string;
    shippingAdjustmentReason: string | null;
    shippingAdjustmentBy: string | null;
    shippingAdjustmentAt: string | null;
    amountRefundedVnd: string;
    refundedAt: string | null;
    lines: Array<{ orderItemId: string; quantity: string; amountVnd: string }>;
    transfers: Array<{
      id: string;
      amountVnd: string | null;
      reference: string | null;
      provider?: string | null;
      source?: string | null;
      demoOnly?: boolean;
      successEvidence: string | null;
      refundMethod?: 'BANK_TRANSFER' | 'CASH' | null;
      cashVoucherCode?: string | null;
      evidenceIds?: string[];
      note?: string | null;
      actorId: string | null;
      confirmedAt: string | null;
    }>;
  } | null;
}
export async function getCustomerReturns(orderId: string) {
  return authRequest<{
    requests: CustomerReturnRequestDto[];
    eligibility: {
      eligible: boolean;
      reason: string;
      lines: Array<{
        orderItemId: string;
        deliveredQty: string;
        acceptedQty: string;
        activeQty: string;
        availableQty: string;
      }>;
    };
  }>(`/api/orders/${encodeURIComponent(orderId)}/return-requests`);
}
export async function createCustomerReturn(orderId: string, input: unknown) {
  return authRequest<{ id: string; idempotent: boolean }>(
    `/api/orders/${encodeURIComponent(orderId)}/return-requests`,
    { method: 'POST', headers: { 'X-CSRF-Token': await ensureCsrfToken() }, body: JSON.stringify(input) },
  );
}
export async function uploadReturnEvidence(file: File) {
  const form = new FormData();
  form.append('file', file);
  return authRequest<{ id: string; contentType: string; sizeBytes: number }>('/api/return-evidence', {
    method: 'POST',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: form,
  });
}
export function returnEvidenceUrl(id: string) {
  return authUrl(`/api/return-evidence/${encodeURIComponent(id)}`);
}
export async function uploadAdminRefundEvidence(
  kind: 'CASE' | 'RETURN',
  targetId: string,
  files: File[],
): Promise<RefundEvidenceUploadDto[]> {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  const csrfToken = await ensureCsrfToken();
  const path =
    kind === 'CASE'
      ? `/api/admin/refunds/${encodeURIComponent(targetId)}/evidence`
      : `/api/admin/return-requests/${encodeURIComponent(targetId)}/refund-evidence`;
  const body = await authRequest<unknown>(path, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: form,
  });
  if (
    !isRecord(body) ||
    !Array.isArray(body.evidence) ||
    !body.evidence.every(
      (item) =>
        isRecord(item) &&
        typeof item.id === 'string' &&
        ['image/jpeg', 'image/png', 'image/webp'].includes(String(item.contentType)) &&
        typeof item.sizeBytes === 'number' &&
        Number.isSafeInteger(item.sizeBytes),
    )
  ) {
    throw new AuthApiError('Ảnh chứng từ trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.evidence as RefundEvidenceUploadDto[];
}
export function refundEvidenceUrl(id: string, download = false) {
  return authUrl(`/api/refund-evidence/${encodeURIComponent(id)}${download ? '?download=1' : ''}`);
}
export async function getAdminReturns(query: {
  page: number;
  limit: number;
  q?: string;
  status?: string;
  from?: string;
  to?: string;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(key, String(value));
  return authRequest<{
    requests: CustomerReturnRequestDto[];
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  }>(`/api/admin/return-requests?${params}`);
}
export async function getAdminReturn(id: string) {
  return authRequest<{ request: CustomerReturnRequestDto }>(
    `/api/admin/return-requests/${encodeURIComponent(id)}`,
  );
}
export async function actOnAdminReturn(
  id: string,
  action: 'review' | 'inspect' | 'refund-transfers' | 'paid-cancellation-review',
  body: unknown,
) {
  return authRequest<unknown>(`/api/admin/return-requests/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: JSON.stringify(body),
  });
}

export async function getAdminOrders(
  filters: {
    page?: number;
    limit?: number;
    status?: OrderStatus;
    q?: string;
    from?: string;
    to?: string;
  } = {},
): Promise<OrderListResponse> {
  const body = await authRequest<unknown>(`/api/admin/orders${orderQuery(filters)}`);
  if (!isOrderListResponse(body))
    throw new AuthApiError('Danh sách đơn hàng quản trị trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export interface AdminDashboardKpi {
  label: string;
  value: string;
  change: string;
  positive: boolean;
}
export interface AdminDashboardRevenuePoint {
  label: string;
  current: number;
  previous: number;
}
export interface AdminDashboardOrderStatus {
  label: string;
  value: number;
  color: string;
}
export interface AdminDashboardRecentOrder {
  id: string;
  customer: string;
  total: string;
  status: string;
  time: string;
}
export interface AdminDashboardBestSeller {
  rank: number;
  name: string;
  sold: number;
  progress: number;
}
export interface AdminDashboardData {
  kpis: AdminDashboardKpi[];
  revenue: AdminDashboardRevenuePoint[];
  orderStatus: AdminDashboardOrderStatus[];
  recentOrders: AdminDashboardRecentOrder[];
  bestSellers: AdminDashboardBestSeller[];
  totalOrders: number;
}
export async function getAdminDashboard(
  filters: { from?: string; to?: string } = {},
): Promise<AdminDashboardData> {
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  const body = await authRequest<unknown>(`/api/admin/dashboard?${params.toString()}`);
  if (
    !isRecord(body) ||
    !Array.isArray(body.kpis) ||
    !Array.isArray(body.revenue) ||
    !Array.isArray(body.orderStatus) ||
    !Array.isArray(body.recentOrders) ||
    !Array.isArray(body.bestSellers) ||
    typeof body.totalOrders !== 'number'
  ) {
    throw new AuthApiError('Dữ liệu tổng quan quản trị trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as AdminDashboardData;
}

export async function getAdminOrder(orderId: string): Promise<AdminOrderDetailSnapshot> {
  const body = await authRequest<unknown>(`/api/admin/orders/${encodeURIComponent(orderId)}`);
  if (!isRecord(body) || !isAdminOrderDetailSnapshot(body.order))
    throw new AuthApiError('Chi tiết đơn hàng quản trị trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.order;
}

export async function updateAdminOrderStatus(
  orderId: string,
  expectedVersion: number,
  toStatus: 'PROCESSING' | 'SHIPPING' | 'COMPLETED',
): Promise<AdminOrderDetailSnapshot> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ expectedVersion, toStatus }),
  });
  if (!isRecord(body) || !isAdminOrderDetailSnapshot(body.order))
    throw new AuthApiError('Trạng thái đơn hàng trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.order;
}

export async function recordCodDeliveryFailure(
  orderId: string,
  input: { expectedVersion: number; reason: string; idempotencyKey: string },
): Promise<AdminOrderDetailSnapshot> {
  const body = await authRequest<unknown>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/delivery-failure`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify(input),
    },
  );
  if (!isRecord(body) || !isAdminOrderDetailSnapshot(body.order))
    throw new AuthApiError('Kết quả giao hàng trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.order;
}

export interface FailedDeliveryReturnBatchDto {
  id: string;
  actorId: string;
  receivedAt: string;
  receiptId: string | null;
  lines: Array<{
    orderItemId: string;
    sku: string;
    receivedQty: string;
    sellableQty: string;
    conditionNote: string;
    foundLossEventId?: string | null;
  }>;
}
export interface InTransitLineDto {
  orderItemId: string;
  variantId: string;
  sku: string;
  issuedQty: string;
  deliveredQty: string;
  returnedQty: string;
  lostQty: string;
  unresolvedQty: string;
  costState: 'KNOWN' | 'INCOMPLETE';
  unresolvedCostVnd: string | null;
  losses: Array<{
    id: string;
    quantity: string;
    remainingQty: string;
    reason: string;
    evidenceReference: string;
    confirmedAt: string;
    amountVnd: string | null;
  }>;
}
export async function getOrderInTransit(orderId: string) {
  return authRequest<{ orderId: string; items: InTransitLineDto[] }>(
    `/api/admin/inventory/in-transit?orderId=${encodeURIComponent(orderId)}`,
  );
}
export async function listOrdersInTransit(params: URLSearchParams) {
  return authRequest<{
    items: Array<{
      id: string;
      orderId: string;
      orderCode: string;
      status: string;
      items: InTransitLineDto[];
    }>;
    page: number;
    totalPages: number;
    totalItems: number;
  }>(`/api/admin/inventory/in-transit?${params.toString()}`);
}
export async function confirmOrderDeliveryLoss(
  orderId: string,
  input: {
    expectedOrderVersion: number;
    idempotencyKey: string;
    lines: Array<{ orderItemId: string; quantity: string; reason: string; evidenceReference: string }>;
  },
) {
  return authRequest<{ batchId: string; idempotent: boolean }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/delivery-losses`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify(input),
    },
  );
}
export async function recordVnpayFoundDeliveryReturn(
  orderId: string,
  input: {
    expectedVersion: number;
    idempotencyKey: string;
    lines: Array<{
      orderItemId: string;
      receivedQty: string;
      sellableQty: string;
      conditionNote: string;
      foundLossEventId: string;
    }>;
  },
) {
  return authRequest<{ batchId: string; receiptId: string | null; idempotent: boolean }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/found-delivery-returns`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify(input),
    },
  );
}

export interface CodDeliveryReconciliationDto {
  available: true;
  orderId: string;
  paymentMethod: 'COD';
  orderStatus: string;
  items: InTransitLineDto[];
  foundBatches: Array<{
    id: string;
    actorId: string;
    receivedAt: string;
    receiptId: string | null;
    lines: Array<{
      orderItemId: string;
      sku: string;
      receivedQty: string;
      sellableQty: string;
      conditionNote: string;
      foundLossEventId: string | null;
    }>;
  }>;
}
export async function getCodDeliveryReconciliation(orderId: string) {
  return authRequest<CodDeliveryReconciliationDto>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/cod-delivery-reconciliation`,
  );
}
export async function confirmCodDeliveryLoss(
  orderId: string,
  input: {
    expectedOrderVersion: number;
    idempotencyKey: string;
    lines: Array<{ orderItemId: string; quantity: string; reason: string; evidenceReference: string }>;
  },
) {
  return authRequest<{ batchId: string; idempotent: boolean }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/cod-delivery-loss`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify(input),
    },
  );
}
export async function recordCodFoundDeliveryReturn(
  orderId: string,
  input: {
    expectedVersion: number;
    idempotencyKey: string;
    lines: Array<{
      orderItemId: string;
      receivedQty: string;
      sellableQty: string;
      conditionNote: string;
      foundLossEventId: string;
    }>;
  },
) {
  return authRequest<{ batchId: string; receiptId: string | null; idempotent: boolean }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/cod-delivery-found`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify(input),
    },
  );
}
export interface BusinessReportTotals {
  allGoodsRevenueVnd: string;
  allDeductionsVnd: string;
  allNetRevenueVnd: string;
  knownCostGoodsRevenueVnd: string;
  knownCostDeductionsVnd: string;
  knownCostNetRevenueVnd: string;
  knownCostCogsVnd: string;
  knownCostGrossProfitVnd: string;
  knownCostGrossMarginPercent: string | null;
  missingCostGoodsRevenueVnd: string;
  missingCostOrderCount: number;
  unattributedDeductionVnd: string;
  allCogsVnd: string | null;
  allGrossProfitVnd: string | null;
  allGrossMarginPercent: string | null;
  lossVnd: string | null;
  costSourceLineCounts?: { GROUNDED: number; ESTIMATED: number };
  costProvenanceNote?: string;
}
export type BusinessReportChartGroupBy = 'day' | 'month' | 'year';
export type BusinessReportGroup = BusinessReportTotals & { key: string; label: string };
export interface BusinessReportAppliedFilters {
  from: string;
  to: string;
  groupBy: 'day' | 'sku' | 'product' | 'category';
  chartGroupBy: BusinessReportChartGroupBy;
  categoryId: string | null;
  productId: string | null;
  skuId: string | null;
  q: string | null;
  page: number;
  limit: number;
}
export interface BusinessReportDto {
  groupBy: 'day' | 'sku' | 'product' | 'category';
  from: string;
  to: string;
  timezone: string;
  appliedFilters: BusinessReportAppliedFilters;
  cashBasis: string;
  summary: BusinessReportTotals & {
    collectedVnd: string | null;
    refundedVnd: string | null;
    cashDataState: 'COMPLETE' | 'INCOMPLETE';
    cashEventCount: number;
    inventoryValueNowVnd: string | null;
    inventoryValueAsOf: string;
    inventoryMissingCostSkuCount: number;
    inventoryValueGroundedVnd?: string | null;
    inventoryValueEstimatedVnd?: string | null;
  };
  chart: { groupBy: BusinessReportChartGroupBy; items: BusinessReportGroup[] };
  items: BusinessReportGroup[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}
export async function getBusinessReport(params: URLSearchParams) {
  return authRequest<BusinessReportDto>(`/api/admin/reports/business?${params.toString()}`);
}
export async function getMissingCostOrders(params: URLSearchParams) {
  return authRequest<{
    items: Array<{
      orderId: string | null;
      orderCode: string | null;
      orderItemId: string | null;
      variantId: string | null;
      effectiveAt: string;
      reason: string;
    }>;
    page: number;
    totalPages: number;
    totalItems: number;
  }>(`/api/admin/reports/business/missing-cost?${params.toString()}`);
}
export interface SaleDeductionLineDto {
  orderItemId: string;
  sku: string | null;
  saleAmountVnd: string;
  otherDeductionsVnd: string;
  decision: null | {
    id: string;
    version: number;
    classification: 'SALES_DEDUCTION' | 'NOT_DEDUCTION';
    amountVnd: string;
    reason: string;
    evidenceReference: string;
    decidedAt: string;
  };
}
export async function getSaleDeductionDecisions(orderId: string) {
  return authRequest<{ orderId: string; eligible: boolean; items: SaleDeductionLineDto[] }>(
    `/api/admin/reports/deduction-decisions?orderId=${encodeURIComponent(orderId)}`,
  );
}
export async function decideSaleDeduction(input: {
  orderId: string;
  orderItemId: string;
  expectedVersion: number;
  classification: 'SALES_DEDUCTION' | 'NOT_DEDUCTION';
  amountVnd: string;
  reason: string;
  evidenceReference: string;
  idempotencyKey: string;
}) {
  return authRequest<{ id: string; version: number; eventId: string | null; idempotent: boolean }>(
    '/api/admin/reports/deduction-decisions',
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify(input),
    },
  );
}
export async function getFailedDeliveryReturns(orderId: string) {
  return authRequest<{ batches: FailedDeliveryReturnBatchDto[] }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/failed-delivery-returns`,
  );
}
export async function recordFailedDeliveryReturn(orderId: string, input: unknown) {
  return authRequest<{ batchId: string; receiptId: string | null; idempotent: boolean }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/failed-delivery-returns`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify(input),
    },
  );
}

export async function createCustomerOrder(input: {
  expectedCartId: string;
  expectedCartVersion: number;
  recipientName: string;
  phone: string;
  streetAddress: string;
  localityId: string;
  wardCode: string;
  quoteFingerprint: string;
  voucherCode?: string;
  method: CheckoutPaymentMethod;
  idempotencyKey: string;
}): Promise<CustomerOrderPlacementResponse> {
  const body = await authRequest<unknown>('/api/orders', {
    method: 'POST',
    headers: { 'X-CSRF-Token': await ensureCsrfToken() },
    body: JSON.stringify(input),
  });
  if (
    !isRecord(body) ||
    !isOrderSnapshot(body.order) ||
    !isCustomerPaymentSummaryDto(body.payment) ||
    !(
      body.handoffUrl === undefined ||
      body.handoffUrl === null ||
      (body.payment.method === 'VNPAY' && isVnpaySandboxPayUrl(body.handoffUrl))
    ) ||
    (!(body.handoffStatus === null && body.payment.method === 'COD') &&
      ![
        'HANDOFF_CREATED',
        'FAILED_CONFIRMED',
        'UNKNOWN',
        'REPLAY',
        'NOT_CHARGEABLE',
        'METHOD_MISMATCH',
      ].includes(String(body.handoffStatus)))
  ) {
    throw new AuthApiError('Kết quả đặt hàng/thanh toán trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as CustomerOrderPlacementResponse;
}

function adminPaymentQuery(
  filters: {
    page?: number;
    limit?: number;
    status?: string;
    method?: string;
    q?: string;
    from?: string;
    to?: string;
  } = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') query.set(key, String(value));
  return query.size ? `?${query.toString()}` : '';
}

export async function getAdminPayments(
  filters: Parameters<typeof adminPaymentQuery>[0] = {},
): Promise<AdminPaymentPage> {
  const body = await authRequest<unknown>(`/api/admin/payments${adminPaymentQuery(filters)}`);
  if (!isAdminPaymentPage(body))
    throw new AuthApiError('Danh sách thanh toán trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export async function getAdminPayment(paymentId: string): Promise<AdminPaymentDto> {
  const body = await authRequest<unknown>(`/api/admin/payments/${encodeURIComponent(paymentId)}`);
  if (!isRecord(body) || !isAdminPaymentDto(body.payment))
    throw new AuthApiError('Chi tiết thanh toán trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.payment;
}

export async function createVnpayExceptionRefund(
  paymentId: string,
  input: {
    eventId: string;
    expectedOrderVersion: number;
    expectedPaymentVersion: number;
    idempotencyKey: string;
  },
): Promise<{ refundCaseId: string; idempotent: boolean }> {
  const body = await authRequest<unknown>(
    `/api/admin/payments/${encodeURIComponent(paymentId)}/vnpay-exception-refunds`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': await ensureCsrfToken() },
      body: JSON.stringify(input),
    },
  );
  if (
    !isRecord(body) ||
    typeof body.refundCaseId !== 'string' ||
    !/^[a-f\d]{24}$/i.test(body.refundCaseId) ||
    typeof body.idempotent !== 'boolean'
  )
    throw new AuthApiError('Kết quả đối soát không hợp lệ.', 0, 'INVALID_RESPONSE');
  return { refundCaseId: body.refundCaseId, idempotent: body.idempotent };
}

export async function reconcileAdminPayment(
  paymentId: string,
  input: {
    receiptEventIds: string[];
    expectedOrderVersion: number;
    expectedPaymentVersion: number;
  },
): Promise<{
  status: string;
  reconciliationId: string;
  eligibleTotalVnd: string;
  excludedReceiptEventIds: string[];
  surplusVnd: string;
}> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(
    `/api/admin/payments/${encodeURIComponent(paymentId)}/reconciliations`,
    {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(input),
    },
  );
  if (
    !isRecord(body) ||
    typeof body.status !== 'string' ||
    typeof body.reconciliationId !== 'string' ||
    typeof body.eligibleTotalVnd !== 'string' ||
    !decimalIntegerPattern.test(body.eligibleTotalVnd) ||
    typeof body.surplusVnd !== 'string' ||
    !decimalIntegerPattern.test(body.surplusVnd) ||
    !Array.isArray(body.excludedReceiptEventIds) ||
    !body.excludedReceiptEventIds.every((id) => typeof id === 'string')
  ) {
    throw new AuthApiError('Kết quả đối soát trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as {
    status: string;
    reconciliationId: string;
    eligibleTotalVnd: string;
    excludedReceiptEventIds: string[];
    surplusVnd: string;
  };
}

export async function getAdminRefunds(
  filters: {
    page?: number;
    limit?: number;
    status?: string;
    reason?: string;
    q?: string;
    from?: string;
    to?: string;
  } = {},
): Promise<AdminRefundPage> {
  const body = await authRequest<unknown>(`/api/admin/refunds${adminPaymentQuery(filters)}`);
  if (!isAdminRefundPage(body))
    throw new AuthApiError('Danh sách hoàn tiền trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

export interface ReturnHandlingQueueDto {
  requests: Array<{
    requestId: string;
    orderId: string;
    orderCode: string;
    lines: Array<{
      orderItemId: string;
      sku: string;
      approvedQty: string;
      inspectedReceivedQty: string;
      legacySellableQty: string;
      remainingQty: string;
      productName: string | null;
    }>;
  }>;
}
export async function getReturnHandlingQueue(isStaff = false) {
  return authRequest<ReturnHandlingQueueDto>(`/api/${isStaff ? 'staff' : 'admin'}/inventory/return-handling`);
}
export async function submitReturnHandling(
  requestId: string,
  lines: Array<{
    orderItemId: string;
    receivedQty: string;
    sellableQty: string;
    unsellableQty: string;
    note: string;
  }>,
  isStaff = false,
) {
  return authRequest<{ handling: { id: string; receiptId: string | null; idempotent: boolean } }>(
    `/api/${isStaff ? 'staff' : 'admin'}/inventory/return-handling/${encodeURIComponent(requestId)}`,
    { method: 'POST', headers: { 'X-CSRF-Token': await ensureCsrfToken() }, body: JSON.stringify({ lines }) },
  );
}

function isAdminRefundRecord(value: unknown): value is AdminRefundRecordDto {
  return (
    isRecord(value) &&
    (value.kind === 'CASE' || value.kind === 'RETURN') &&
    typeof value.id === 'string' &&
    typeof value.status === 'string' &&
    typeof value.reason === 'string' &&
    typeof value.demoOnly === 'boolean' &&
    ['targetAmountVnd', 'amountRefundedVnd', 'remainingAmountVnd'].every(
      (key) =>
        value[key] === null ||
        (typeof value[key] === 'string' && decimalIntegerPattern.test(value[key] as string)),
    ) &&
    (value.createdAt === null || typeof value.createdAt === 'string') &&
    (value.order === null ||
      (isRecord(value.order) &&
        typeof value.order.id === 'string' &&
        typeof value.order.orderCode === 'string' &&
        typeof value.order.status === 'string' &&
        adminOrderStatusSet.has(value.order.status as OrderStatus))) &&
    (value.customerName === null || typeof value.customerName === 'string') &&
    (value.requestId === null || typeof value.requestId === 'string') &&
    (value.kind !== 'RETURN' || typeof value.requestId === 'string')
  );
}

export async function getAdminRefundRecords(filters: {
  page: number;
  limit: number;
  q?: string;
  status?: string;
  kind?: 'CASE' | 'RETURN';
  from?: string;
  to?: string;
}): Promise<AdminRefundRecordPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') params.set(key, String(value));
  const body = await authRequest<unknown>(`/api/admin/refunds/records?${params}`);
  if (
    !isRecord(body) ||
    !Array.isArray(body.refunds) ||
    !body.refunds.every(isAdminRefundRecord) ||
    !Number.isSafeInteger(body.page) ||
    !Number.isSafeInteger(body.limit) ||
    !Number.isSafeInteger(body.totalItems) ||
    !Number.isSafeInteger(body.totalPages)
  ) {
    throw new AuthApiError('Danh sách hồ sơ hoàn trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as AdminRefundRecordPage;
}

export async function getAdminRefundWorkspace(filters: {
  page: number;
  limit: number;
  q?: string;
  status?: string;
  kind?: 'CASE' | 'RETURN';
  from?: string;
  to?: string;
}): Promise<AdminRefundWorkspacePage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') params.set(key, String(value));
  const body = await authRequest<unknown>(`/api/admin/refunds/workspace?${params}`);
  if (
    !isRecord(body) ||
    !Array.isArray(body.records) ||
    !body.records.every(
      (record) =>
        isRecord(record) &&
        ['CASE', 'RETURN', 'UNLINKED_RETURN_OBLIGATION'].includes(String(record.kind)) &&
        typeof record.id === 'string' &&
        typeof record.status === 'string' &&
        typeof record.reason === 'string' &&
        typeof record.demoOnly === 'boolean' &&
        (record.requestId === null || typeof record.requestId === 'string') &&
        (record.obligationId === null || typeof record.obligationId === 'string') &&
        (record.targetAmountVnd === null ||
          (typeof record.targetAmountVnd === 'string' &&
            decimalIntegerPattern.test(record.targetAmountVnd))) &&
        (record.amountRefundedVnd === null ||
          (typeof record.amountRefundedVnd === 'string' &&
            decimalIntegerPattern.test(record.amountRefundedVnd))) &&
        (record.remainingAmountVnd === null ||
          (typeof record.remainingAmountVnd === 'string' &&
            decimalIntegerPattern.test(record.remainingAmountVnd))) &&
        (record.createdAt === null || typeof record.createdAt === 'string') &&
        (record.customerName === null || typeof record.customerName === 'string') &&
        (record.order === null ||
          (isRecord(record.order) &&
            typeof record.order.id === 'string' &&
            typeof record.order.orderCode === 'string' &&
            typeof record.order.status === 'string' &&
            adminOrderStatusSet.has(record.order.status as OrderStatus))),
    ) ||
    !Number.isSafeInteger(body.page) ||
    !Number.isSafeInteger(body.limit) ||
    !Number.isSafeInteger(body.totalItems) ||
    !Number.isSafeInteger(body.totalPages)
  ) {
    throw new AuthApiError('Danh sách trả hàng và hoàn tiền trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as AdminRefundWorkspacePage;
}

export interface AdminUnlinkedRefundObligationDto {
  id: string;
  requestId: string;
  status: string;
  targetAmountVnd: string | null;
  amountRefundedVnd: string | null;
  createdAt: string | null;
  demoOnly: boolean;
  order: { id: string; orderCode: string; status: OrderStatus } | null;
  customerName: string | null;
  workflowStages: RefundWorkflowStageDto[];
}

export async function getAdminUnlinkedRefundObligation(
  id: string,
): Promise<AdminUnlinkedRefundObligationDto> {
  const body = await authRequest<unknown>(`/api/admin/refunds/orphan-obligations/${encodeURIComponent(id)}`);
  if (
    !isRecord(body) ||
    !isRecord(body.obligation) ||
    typeof body.obligation.id !== 'string' ||
    typeof body.obligation.requestId !== 'string' ||
    typeof body.obligation.status !== 'string' ||
    typeof body.obligation.demoOnly !== 'boolean' ||
    (body.obligation.targetAmountVnd !== null &&
      (typeof body.obligation.targetAmountVnd !== 'string' ||
        !decimalIntegerPattern.test(body.obligation.targetAmountVnd))) ||
    (body.obligation.amountRefundedVnd !== null &&
      (typeof body.obligation.amountRefundedVnd !== 'string' ||
        !decimalIntegerPattern.test(body.obligation.amountRefundedVnd))) ||
    (body.obligation.createdAt !== null && typeof body.obligation.createdAt !== 'string') ||
    (body.obligation.customerName !== null && typeof body.obligation.customerName !== 'string') ||
    !isRefundWorkflowStages(body.obligation.workflowStages) ||
    (body.obligation.order !== null &&
      (!isRecord(body.obligation.order) ||
        typeof body.obligation.order.id !== 'string' ||
        typeof body.obligation.order.orderCode !== 'string' ||
        typeof body.obligation.order.status !== 'string' ||
        !adminOrderStatusSet.has(body.obligation.order.status as OrderStatus)))
  ) {
    throw new AuthApiError('Chi tiết nghĩa vụ hoàn trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.obligation as unknown as AdminUnlinkedRefundObligationDto;
}

export async function getAdminRefund(refundCaseId: string): Promise<AdminRefundDto> {
  const body = await authRequest<unknown>(`/api/admin/refunds/${encodeURIComponent(refundCaseId)}`);
  if (!isRecord(body) || !isAdminRefundDto(body.refund))
    throw new AuthApiError('Chi tiết hoàn tiền trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body.refund;
}

export async function recordAdminRefundTransfer(
  refundCaseId: string,
  input: {
    amountVnd: string;
    refundMethod: 'BANK_TRANSFER' | 'CASH';
    transferReference?: string;
    evidenceIds: string[];
    refundNote?: string;
    actualTransferConfirmed: true;
    idempotencyKey: string;
    expectedVersion: number;
  },
): Promise<{
  refundCase: {
    status: string;
    refundCaseId: string;
    amountRefundedVnd: string;
    targetAmountVnd: string;
    version: number;
    refundMethod: string;
    bankReference: string | null;
    cashVoucherCode: string | null;
  };
}> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(`/api/admin/refunds/${encodeURIComponent(refundCaseId)}/events`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(input),
  });
  if (
    !isRecord(body) ||
    !isRecord(body.refundCase) ||
    typeof body.refundCase.status !== 'string' ||
    typeof body.refundCase.refundCaseId !== 'string' ||
    typeof body.refundCase.amountRefundedVnd !== 'string' ||
    typeof body.refundCase.targetAmountVnd !== 'string' ||
    !Number.isSafeInteger(body.refundCase.version)
  ) {
    throw new AuthApiError('Kết quả xác nhận hoàn tiền trả về không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as {
    refundCase: {
      status: string;
      refundCaseId: string;
      amountRefundedVnd: string;
      targetAmountVnd: string;
      version: number;
      refundMethod: string;
      bankReference: string | null;
      cashVoucherCode: string | null;
    };
  };
}

async function inventoryRequest<T>(path: string, validator: (value: unknown) => value is T): Promise<T> {
  const body = await authRequest<unknown>(path);
  if (!validator(body))
    throw new AuthApiError('Backend trả về dữ liệu kho không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

async function inventoryMutation<T>(
  path: string,
  method: 'POST' | 'PATCH',
  payload: unknown,
  validator: (value: unknown) => value is T,
): Promise<T> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<unknown>(path, {
    method,
    headers: { 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(payload),
  });
  if (!validator(body))
    throw new AuthApiError('Backend trả về dữ liệu kho không hợp lệ.', 0, 'INVALID_RESPONSE');
  return body;
}

function inventoryBalancePath(
  scope: 'admin' | 'staff',
  filters: {
    q?: string;
    openingStatus?: InventoryOpeningStatus;
    variantActive?: boolean;
    page?: number;
    limit?: number;
  } = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) query.set(key, String(value));
  }
  return `/api/${scope}/inventory/balances${query.size ? `?${query.toString()}` : ''}`;
}

function inventoryMovementPath(
  scope: 'admin' | 'staff',
  filters: {
    sku?: string;
    kind?: InventoryMovementKind;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  return `/api/${scope}/inventory/movements${query.size ? `?${query.toString()}` : ''}`;
}

export function getAdminInventoryBalances(
  filters: Parameters<typeof inventoryBalancePath>[1] = {},
): Promise<CatalogPage<InventoryBalanceItem>> {
  return inventoryRequest(
    inventoryBalancePath('admin', filters),
    (value): value is CatalogPage<InventoryBalanceItem> => isInventoryPage(value, isInventoryBalanceItem),
  );
}

export function getStaffInventoryBalances(
  filters: Parameters<typeof inventoryBalancePath>[1] = {},
): Promise<CatalogPage<InventoryBalanceItem>> {
  return inventoryRequest(
    inventoryBalancePath('staff', filters),
    (value): value is CatalogPage<InventoryBalanceItem> => isInventoryPage(value, isInventoryBalanceItem),
  );
}

export function getAdminInventoryMovements(
  filters: Parameters<typeof inventoryMovementPath>[1] = {},
): Promise<CatalogPage<InventoryMovementItem>> {
  return inventoryRequest(
    inventoryMovementPath('admin', filters),
    (value): value is CatalogPage<InventoryMovementItem> => isInventoryPage(value, isInventoryMovementItem),
  );
}

export function getStaffInventoryMovements(
  filters: Parameters<typeof inventoryMovementPath>[1] = {},
): Promise<CatalogPage<InventoryMovementItem>> {
  return inventoryRequest(
    inventoryMovementPath('staff', filters),
    (value): value is CatalogPage<InventoryMovementItem> => isInventoryPage(value, isInventoryMovementItem),
  );
}

export function getOpeningBalances(
  filters: {
    q?: string;
    status?: InventoryVoucherStatus;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<CatalogPage<InventoryOpeningVoucher>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) query.set(key, String(value));
  }
  const path = `/api/admin/inventory/opening-balances${query.size ? `?${query.toString()}` : ''}`;
  return inventoryRequest(path, (value): value is CatalogPage<InventoryOpeningVoucher> =>
    isInventoryPage(value, isInventoryOpeningVoucher),
  );
}

export async function getOpeningBalance(voucherId: string): Promise<InventoryOpeningVoucher> {
  const body = await inventoryRequest(
    `/api/admin/inventory/opening-balances/${encodeURIComponent(voucherId)}`,
    (value): value is { voucher: InventoryOpeningVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryOpeningVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function saveOpeningBalance(
  input: {
    version?: number;
    receivedAt?: string;
    note?: string;
    lines: Array<{ variantId: string; quantity: string; countSource: string; note?: string }>;
  },
  voucherId?: string,
): Promise<InventoryOpeningVoucher> {
  const body = await inventoryMutation(
    voucherId
      ? `/api/admin/inventory/opening-balances/${encodeURIComponent(voucherId)}`
      : '/api/admin/inventory/opening-balances',
    voucherId ? 'PATCH' : 'POST',
    input,
    (value): value is { voucher: InventoryOpeningVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryOpeningVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function postOpeningBalance(voucherId: string): Promise<InventoryOpeningVoucher> {
  const body = await inventoryMutation(
    `/api/admin/inventory/opening-balances/${encodeURIComponent(voucherId)}/post`,
    'POST',
    {},
    (value): value is { voucher: InventoryOpeningVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryOpeningVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function cancelOpeningBalance(
  voucherId: string,
  version: number,
  reason?: string,
): Promise<InventoryOpeningVoucher> {
  const body = await inventoryMutation(
    `/api/admin/inventory/opening-balances/${encodeURIComponent(voucherId)}/cancel`,
    'POST',
    { reason, version },
    (value): value is { voucher: InventoryOpeningVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryOpeningVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

function receiptPath(
  scope: 'admin' | 'staff',
  filters: {
    q?: string;
    status?: InventoryVoucherStatus;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  return `/api/${scope}/inventory/receipts${query.size ? `?${query.toString()}` : ''}`;
}

export function getInventoryReceipts(
  scope: 'admin' | 'staff',
  filters: {
    q?: string;
    status?: InventoryVoucherStatus;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<CatalogPage<InventoryReceiptVoucher>> {
  return inventoryRequest(
    receiptPath(scope, filters),
    (value): value is CatalogPage<InventoryReceiptVoucher> =>
      isInventoryPage(value, isInventoryReceiptVoucher),
  );
}

export async function getInventoryReceipt(
  scope: 'admin' | 'staff',
  receiptId: string,
): Promise<InventoryReceiptVoucher> {
  const body = await inventoryRequest(
    `${receiptPath(scope)}/${encodeURIComponent(receiptId)}`,
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function saveInventoryReceipt(
  scope: 'admin' | 'staff',
  input: {
    version?: number;
    receivedAt?: string;
    note?: string;
    lines: Array<{ lineId?: string; variantId: string; quantity: string; note?: string }>;
  },
  receiptId?: string,
): Promise<InventoryReceiptVoucher> {
  const body = await inventoryMutation(
    receiptId ? `${receiptPath(scope)}/${encodeURIComponent(receiptId)}` : receiptPath(scope),
    receiptId ? 'PATCH' : 'POST',
    input,
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function approveInventoryReceiptPrice(
  receiptId: string,
  input: {
    version: number;
    lineId: string;
    expectedQuantity: string;
    unitCostVnd: string;
    zeroCostReason?: string;
    zeroCostSource?: string;
  },
): Promise<InventoryReceiptVoucher> {
  const body = await inventoryMutation(
    `/api/admin/inventory/receipts/${encodeURIComponent(receiptId)}/approve-price`,
    'POST',
    input,
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export interface InventoryCostBalanceItem {
  variantId: string;
  sku: string;
  onHand: string;
  reserved: string;
  costState: 'KNOWN' | 'INCOMPLETE';
  onHandCostVnd: string | null;
  costSource?: 'GROUNDED' | 'ESTIMATED' | null;
  version: number;
}

export async function getInventoryCostBalances(filters: {
  q?: string;
  state?: string;
  page?: number;
  limit?: number;
}): Promise<CatalogPage<InventoryCostBalanceItem>> {
  const query = new URLSearchParams();
  if (filters.q) query.set('q', filters.q);
  if (filters.state) query.set('state', filters.state);
  if (filters.page) query.set('page', String(filters.page));
  if (filters.limit) query.set('limit', String(filters.limit));
  return inventoryRequest(
    `/api/admin/inventory/cost-balances?${query}`,
    (value): value is CatalogPage<InventoryCostBalanceItem> =>
      isInventoryPage(value, (entry): entry is InventoryCostBalanceItem => {
        if (!entry || typeof entry !== 'object') return false;
        const item = entry as Record<string, unknown>;
        return (
          isObjectIdString(item.variantId) &&
          typeof item.sku === 'string' &&
          typeof item.onHand === 'string' &&
          /^\d+$/.test(item.onHand) &&
          typeof item.reserved === 'string' &&
          /^\d+$/.test(item.reserved) &&
          (item.costState === 'KNOWN' || item.costState === 'INCOMPLETE') &&
          (item.onHandCostVnd === null ||
            (typeof item.onHandCostVnd === 'string' && /^\d+$/.test(item.onHandCostVnd))) &&
          (item.costSource === undefined ||
            item.costSource === null ||
            item.costSource === 'GROUNDED' ||
            item.costSource === 'ESTIMATED') &&
          isInventoryVersion(item.version)
        );
      }),
  );
}

export async function declareInventoryCost(input: {
  variantId: string;
  expectedOnHand: string;
  expectedReserved: string;
  expectedVersion: number;
  totalCostVnd: string;
  reason: string;
  sourceNote: string;
  idempotencyKey: string;
  costSource?: 'GROUNDED' | 'ESTIMATED';
  confirmIncludesPricedReceipts?: true;
  confirmEstimatedCost?: true;
}): Promise<{
  id: string;
  costState: 'KNOWN';
  costSource?: 'GROUNDED' | 'ESTIMATED';
  onHandCostVnd: string;
  postedAt: string;
  idempotent: boolean;
}> {
  return inventoryMutation(
    '/api/admin/inventory/cost-valuations',
    'POST',
    input,
    (
      value,
    ): value is {
      id: string;
      costState: 'KNOWN';
      costSource?: 'GROUNDED' | 'ESTIMATED';
      onHandCostVnd: string;
      postedAt: string;
      idempotent: boolean;
    } => {
      if (!value || typeof value !== 'object') return false;
      const record = value as Record<string, unknown>;
      return (
        isObjectIdString(record.id) &&
        record.costState === 'KNOWN' &&
        (record.costSource === undefined ||
          record.costSource === 'GROUNDED' ||
          record.costSource === 'ESTIMATED') &&
        typeof record.onHandCostVnd === 'string' &&
        /^\d+$/.test(record.onHandCostVnd) &&
        isIsoDate(record.postedAt) &&
        typeof record.idempotent === 'boolean'
      );
    },
  );
}

export async function postInventoryReceipt(
  scope: 'admin' | 'staff',
  receiptId: string,
): Promise<InventoryReceiptVoucher> {
  const body = await inventoryMutation(
    `${receiptPath(scope)}/${encodeURIComponent(receiptId)}/post`,
    'POST',
    {},
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function cancelInventoryReceipt(
  scope: 'admin' | 'staff',
  receiptId: string,
  version: number,
  reason?: string,
): Promise<InventoryReceiptVoucher> {
  const body = await inventoryMutation(
    `${receiptPath(scope)}/${encodeURIComponent(receiptId)}/cancel`,
    'POST',
    { reason, version },
    (value): value is { voucher: InventoryReceiptVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryReceiptVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

function issuePath(
  scope: 'admin' | 'staff',
  filters: {
    q?: string;
    status?: InventoryVoucherStatus;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  return `/api/${scope}/inventory/issues${query.size ? `?${query.toString()}` : ''}`;
}

export function getInventoryIssues(
  scope: 'admin' | 'staff',
  filters: {
    q?: string;
    status?: InventoryVoucherStatus;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<CatalogPage<InventoryIssueVoucher>> {
  return inventoryRequest(issuePath(scope, filters), (value): value is CatalogPage<InventoryIssueVoucher> =>
    isInventoryPage(value, isInventoryIssueVoucher),
  );
}

export async function getInventoryIssue(
  scope: 'admin' | 'staff',
  issueId: string,
): Promise<InventoryIssueVoucher> {
  const body = await inventoryRequest(
    `${issuePath(scope)}/${encodeURIComponent(issueId)}`,
    (value): value is { voucher: InventoryIssueVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryIssueVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function saveInventoryIssue(
  scope: 'admin' | 'staff',
  input: {
    version?: number;
    issuedAt?: string;
    note?: string;
    lines: Array<{ variantId: string; quantity: string; note?: string }>;
  },
  issueId?: string,
): Promise<InventoryIssueVoucher> {
  const body = await inventoryMutation(
    issueId ? `${issuePath(scope)}/${encodeURIComponent(issueId)}` : issuePath(scope),
    issueId ? 'PATCH' : 'POST',
    input,
    (value): value is { voucher: InventoryIssueVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryIssueVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function postInventoryIssue(
  scope: 'admin' | 'staff',
  issueId: string,
): Promise<InventoryIssueVoucher> {
  const body = await inventoryMutation(
    `${issuePath(scope)}/${encodeURIComponent(issueId)}/post`,
    'POST',
    {},
    (value): value is { voucher: InventoryIssueVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryIssueVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export async function cancelInventoryIssue(
  scope: 'admin' | 'staff',
  issueId: string,
  version: number,
  reason?: string,
): Promise<InventoryIssueVoucher> {
  const body = await inventoryMutation(
    `${issuePath(scope)}/${encodeURIComponent(issueId)}/cancel`,
    'POST',
    { reason, version },
    (value): value is { voucher: InventoryIssueVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryIssueVoucher((value as { voucher?: unknown }).voucher),
      ),
  );
  return body.voucher;
}

export function getInventoryAdjustments(
  filters: {
    q?: string;
    status?: InventoryVoucherStatus;
    kind?: 'COUNT_ADJUSTMENT' | 'REVERSAL';
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<CatalogPage<InventoryAdjustmentVoucher>> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value));
  }
  const path = `/api/admin/inventory/adjustments${query.size ? `?${query.toString()}` : ''}`;
  return inventoryRequest(path, (value): value is CatalogPage<InventoryAdjustmentVoucher> =>
    isInventoryPage(value, isInventoryAdjustmentVoucher),
  );
}

export async function getInventoryAdjustment(adjustmentId: string): Promise<InventoryAdjustmentVoucher> {
  const body = await inventoryRequest(
    `/api/admin/inventory/adjustments/${encodeURIComponent(adjustmentId)}`,
    (value): value is { adjustment: InventoryAdjustmentVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryAdjustmentVoucher((value as { adjustment?: unknown }).adjustment),
      ),
  );
  return body.adjustment;
}

export async function saveInventoryAdjustment(
  input: {
    version?: number;
    kind: 'COUNT_ADJUSTMENT' | 'REVERSAL';
    reason: string;
    sourceVoucherId?: string;
    sourceLineId?: string;
    lines: Array<{
      variantId: string;
      quantity: string;
      direction: 'INCREASE' | 'DECREASE';
      physicalGoodsConfirmed?: boolean;
    }>;
  },
  adjustmentId?: string,
): Promise<InventoryAdjustmentVoucher> {
  const body = await inventoryMutation(
    adjustmentId
      ? `/api/admin/inventory/adjustments/${encodeURIComponent(adjustmentId)}`
      : '/api/admin/inventory/adjustments',
    adjustmentId ? 'PATCH' : 'POST',
    input,
    (value): value is { adjustment: InventoryAdjustmentVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryAdjustmentVoucher((value as { adjustment?: unknown }).adjustment),
      ),
  );
  return body.adjustment;
}

export async function postInventoryAdjustment(adjustmentId: string): Promise<InventoryAdjustmentVoucher> {
  const body = await inventoryMutation(
    `/api/admin/inventory/adjustments/${encodeURIComponent(adjustmentId)}/post`,
    'POST',
    {},
    (value): value is { adjustment: InventoryAdjustmentVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryAdjustmentVoucher((value as { adjustment?: unknown }).adjustment),
      ),
  );
  return body.adjustment;
}

export async function cancelInventoryAdjustment(
  adjustmentId: string,
  version: number,
  reason?: string,
): Promise<InventoryAdjustmentVoucher> {
  const body = await inventoryMutation(
    `/api/admin/inventory/adjustments/${encodeURIComponent(adjustmentId)}/cancel`,
    'POST',
    { reason, version },
    (value): value is { adjustment: InventoryAdjustmentVoucher } =>
      Boolean(
        value &&
        typeof value === 'object' &&
        isInventoryAdjustmentVoucher((value as { adjustment?: unknown }).adjustment),
      ),
  );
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

export async function changeAccountPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  const csrfToken = await ensureCsrfToken();
  try {
    const body = await authRequest<unknown>('/api/auth/change-password', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(input),
    });
    if (typeof body !== 'object' || body === null || (body as { changed?: unknown }).changed !== true) {
      throw new AuthApiError('Backend trả về kết quả đổi mật khẩu không hợp lệ.', 0, 'INVALID_RESPONSE');
    }
  } catch (error) {
    if (error instanceof AuthApiError && error.code === 'SESSION_REFRESH_FAILED') {
      clearAuthMemory();
      for (const listener of authInvalidationListeners) listener('ACCOUNT_UNAVAILABLE');
    }
    throw error;
  }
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

export async function getManagedAccounts(
  filters: {
    role?: 'CUSTOMER' | 'STAFF';
    isActive?: boolean;
    q?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<ManagedAccountsPage> {
  const query = new URLSearchParams();
  if (filters.role) query.set('role', filters.role);
  if (filters.isActive !== undefined) query.set('isActive', String(filters.isActive));
  if (filters.q) query.set('q', filters.q);
  if (filters.page !== undefined) query.set('page', String(filters.page));
  if (filters.limit !== undefined) query.set('limit', String(filters.limit));
  const suffix = query.size ? `?${query.toString()}` : '';
  const body = await authRequest<unknown>(`/api/auth/admin/accounts${suffix}`);
  if (
    !isRecord(body) ||
    !Array.isArray(body.accounts) ||
    !body.accounts.every(isManagedAccount) ||
    !Number.isSafeInteger(body.page) ||
    !Number.isSafeInteger(body.limit) ||
    !Number.isSafeInteger(body.totalItems) ||
    !Number.isSafeInteger(body.totalPages)
  ) {
    throw new AuthApiError('Backend trả về danh sách tài khoản không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body as unknown as ManagedAccountsPage;
}

export async function setManagedAccountStatus(userId: string, isActive: boolean): Promise<ManagedAccount> {
  const csrfToken = await ensureCsrfToken();
  const body = await authRequest<{ account?: unknown }>(
    `/api/auth/admin/accounts/${encodeURIComponent(userId)}/status`,
    {
      method: 'PATCH',
      headers: { 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ isActive }),
    },
  );
  if (!isManagedAccount(body.account)) {
    throw new AuthApiError('Backend trả về trạng thái tài khoản không hợp lệ.', 0, 'INVALID_RESPONSE');
  }
  return body.account;
}

async function getJson<T>(path: string, validator: ApiResponseValidator<T>): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      headers: { Accept: 'application/json' },
    });
    return await decodeApiResponse(response, validator);
  } catch {
    return {
      ok: false,
      message: 'Không gọi được backend. Kiểm tra cấu hình kết nối API.',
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
export interface RefundAttemptStatusDto {
  attempts: Array<{
    id: string;
    requestId: string;
    amountVnd: string;
    status: string;
    reason: string;
    createdAt: string;
    reserved: boolean;
  }>;
  pendingAmountVnd: string;
  manualOnly: true;
  hasPendingAttempt: boolean;
  queryBlocker: string;
}
export function getRefundAttemptStatus(kind: 'CASE' | 'RETURN', id: string) {
  return authRequest<RefundAttemptStatusDto>(`/api/admin/refund-attempts/${kind}/${encodeURIComponent(id)}`);
}
