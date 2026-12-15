import mongoose, { Types, type ClientSession } from 'mongoose';
import Product from '../models/Product.js';
import ProductReview from '../models/ProductReview.js';
import Variant from '../models/Variant.js';
import Order from '../models/Order.js';
import CustomerReturnRequest from '../models/CustomerReturnRequest.js';
import SalesDeductionDecision from '../models/SalesDeductionDecision.js';
import User from '../models/User.js';
import { invalidCatalogInput, requireObjectId } from '../catalog/errors.js';
import { attachProductImageAssets, productImageAssetId } from '../catalog/product-image-service.js';
import { clampPage, diacriticInsensitiveRegex } from '../search-query.js';
import {
  evaluateReviewEligibility,
  type ReviewEligibilityOrder,
  type ReviewEligibilityReason,
} from './review-eligibility.js';
import { reviewConflict, reviewNotFound, reviewUnavailable } from './review-errors.js';
import { summarizeReviewRatings } from './review-summary.js';
import {
  normalizeReviewVariantAttributes,
  parseAdminReviewQuery,
  parseCreateReviewInput,
  parseCustomerReviewQuery,
  parseEligibilityProductId,
  parseModerateReviewInput,
  parsePublicReviewQuery,
  parseUpdateReviewInput,
  type ReviewListQuery,
  type ReviewStatus,
} from './review-validation.js';

interface ReviewRecord {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  variantId: Types.ObjectId;
  orderId: Types.ObjectId;
  orderItemId: Types.ObjectId;
  customerId: Types.ObjectId;
  origin?: 'PURCHASE' | 'LOCAL_PRESENTATION';
  rating: number;
  title: string;
  content: string;
  status: ReviewStatus;
  reviewerLabel: string;
  version: number;
  rejectionReason: string;
  submittedAt: Date;
  reviewedAt?: Date | null;
  reviewedBy?: Types.ObjectId | null;
  idempotencyKey: string;
  requestFingerprint?: string;
  variantAttributes?: Record<string, string>;
  imageAssetIds?: Types.ObjectId[];
  moderationIdempotencyKey?: string | null;
  moderationFingerprint?: string | null;
  helpfulBy?: Types.ObjectId[];
  helpfulCount?: number;
  createdAt: Date;
  updatedAt?: Date;
}

interface ReviewLine {
  _id?: Types.ObjectId | string;
  variantId: Types.ObjectId | string;
  productName?: string;
  sku?: string;
  attributes?: unknown;
  quantity?: number | string | bigint;
}
interface ReviewOrderRecord extends Omit<ReviewEligibilityOrder, 'items'> {
  _id: Types.ObjectId;
  items: ReviewLine[];
}
interface ReviewDisplayContext {
  productName: string;
  sku: string;
  reviewerName: string;
}

const ELIGIBILITY_MESSAGES: Record<ReviewEligibilityReason, string> = {
  ORDER_NOT_FOUND: 'Không tìm thấy đơn hàng.',
  SIMULATED_ORDER: 'Đơn mô phỏng không được đánh giá.',
  ORDER_NOT_COMPLETED: 'Chỉ đánh giá được đơn đã hoàn thành.',
  NOT_DELIVERED: 'Đơn chưa được giao thành công.',
  NOT_ORDER_OWNER: 'Đơn hàng không thuộc về bạn.',
  LINE_NOT_FOUND: 'Dòng đơn hàng không hợp lệ.',
  VARIANT_MISMATCH: 'Biến thể đánh giá không khớp dòng đơn.',
  ALREADY_REVIEWED: 'Dòng đơn này đã được đánh giá.',
  RETURN_IN_PROGRESS: 'Dòng đơn đang có yêu cầu trả hàng.',
  SALE_DEDUCTED: 'Dòng đơn đã được phân loại giảm trừ doanh thu.',
};

export function mayShowLocalPresentationReviews(input: {
  nodeEnv: string | undefined;
  databaseName: string | undefined;
  host: string | undefined;
  port: number | undefined;
}): boolean {
  return (
    input.nodeEnv === 'development' &&
    input.databaseName === 'furniture_dev' &&
    ['localhost', '127.0.0.1'].includes(input.host ?? '') &&
    input.port === 27017
  );
}

function publicReviewOriginFilter(): Record<string, unknown> {
  const local = mayShowLocalPresentationReviews({
    nodeEnv: process.env.NODE_ENV,
    databaseName: mongoose.connection.name,
    host: mongoose.connection.host,
    port: mongoose.connection.port,
  });
  return local ? {} : { origin: { $ne: 'LOCAL_PRESENTATION' } };
}

async function ensureReviewIndexes(): Promise<void> {
  try {
    await ProductReview.init();
  } catch {
    throw reviewUnavailable();
  }
}

async function requireActiveRole(actorId: string, role: 'CUSTOMER' | 'ADMIN'): Promise<void> {
  if (
    !Types.ObjectId.isValid(actorId) ||
    !(await User.exists({ _id: actorId, role, isActive: true }).exec())
  ) {
    throw reviewConflict('Tài khoản không có quyền thực hiện thao tác này.', 'PRODUCT_REVIEW_FORBIDDEN');
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 11000);
}

async function loadOrderLine(orderId: string, orderItemId: string, session?: ClientSession) {
  let query = Order.findById(orderId);
  if (session) query = query.session(session);
  const order = await query.lean<ReviewOrderRecord | null>().exec();
  const line = order?.items.find((item) => item._id !== undefined && String(item._id) === orderItemId);
  return { order, line };
}

/** Resolve the parent order from a trusted order line; a request-supplied orderId is never used for lookup. */
async function loadOrderLineByItem(orderItemId: string, session?: ClientSession) {
  let query = Order.findOne({ 'items._id': new Types.ObjectId(orderItemId) });
  if (session) query = query.session(session);
  const order = await query.lean<ReviewOrderRecord | null>().exec();
  const line = order?.items.find((item) => item._id !== undefined && String(item._id) === orderItemId);
  return { order, line };
}

function parseOrderedQuantity(value: unknown): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value);
  return 1;
}

async function nextReviewSlot(orderItemId: string, session: ClientSession): Promise<number> {
  const existing = await ProductReview.find({ orderItemId: new Types.ObjectId(orderItemId) })
    .select('reviewSlot')
    .session(session)
    .lean<Array<{ reviewSlot?: number }>>()
    .exec();
  const taken = new Set(
    existing.map((review) => review.reviewSlot).filter((slot): slot is number => Number.isSafeInteger(slot)),
  );
  let slot = 1;
  while (taken.has(slot)) slot += 1;
  return slot;
}

async function assertEligible(input: {
  order: ReviewEligibilityOrder | null;
  customerId: string;
  orderItemId: string;
  variantId: string;
  orderedQuantity: number;
  excludeReviewId?: Types.ObjectId;
  session?: ClientSession;
}): Promise<void> {
  let existingQuery = ProductReview.countDocuments({
    orderItemId: input.orderItemId,
    ...(input.excludeReviewId ? { _id: { $ne: input.excludeReviewId } } : {}),
  });
  let returnQuery = CustomerReturnRequest.exists({
    status: { $ne: 'REJECTED' },
    lines: { $elemMatch: { orderItemId: input.orderItemId } },
  });
  let deductionQuery = SalesDeductionDecision.exists({ orderItemId: input.orderItemId });
  if (input.session) {
    existingQuery = existingQuery.session(input.session);
    returnQuery = returnQuery.session(input.session);
    deductionQuery = deductionQuery.session(input.session);
  }
  const [existingReviewCount, hasBlockingReturn, hasDeduction] = await Promise.all([
    existingQuery.exec(),
    returnQuery.exec(),
    deductionQuery.exec(),
  ]);
  const result = evaluateReviewEligibility({
    order: input.order,
    customerId: input.customerId,
    orderItemId: input.orderItemId,
    variantId: input.variantId,
    orderedQuantity: input.orderedQuantity,
    existingReviewCount: typeof existingReviewCount === 'number' ? existingReviewCount : 0,
    hasBlockingReturn: Boolean(hasBlockingReturn),
    hasDeduction: Boolean(hasDeduction),
  });
  if (!result.eligible)
    throw reviewConflict(ELIGIBILITY_MESSAGES[result.reason], 'PRODUCT_REVIEW_NOT_ELIGIBLE');
}

async function loadReviewerNames(reviews: ReviewRecord[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!reviews.length) return names;
  const customerIds = [...new Set(reviews.map((review) => String(review.customerId)))].filter((id) =>
    Types.ObjectId.isValid(id),
  );
  const users = customerIds.length
    ? await User.find({ _id: { $in: customerIds.map((id) => new Types.ObjectId(id)) } })
        .select('displayName')
        .lean<Array<{ _id: Types.ObjectId; displayName: string }>>()
        .exec()
    : [];
  const byCustomer = new Map(users.map((user) => [String(user._id), user.displayName.trim()]));
  for (const review of reviews) {
    names.set(String(review._id), byCustomer.get(String(review.customerId)) || 'Khách hàng');
  }
  return names;
}

async function loadReviewDisplayContext(reviews: ReviewRecord[]): Promise<Map<string, ReviewDisplayContext>> {
  const context = new Map<string, ReviewDisplayContext>();
  if (!reviews.length) return context;
  const productIds = [...new Set(reviews.map((review) => String(review.productId)))];
  const variantIds = [...new Set(reviews.map((review) => String(review.variantId)))];
  const orderIds = [...new Set(reviews.map((review) => String(review.orderId)))];
  const [products, variants, orders, reviewerNames] = await Promise.all([
    Product.find({ _id: { $in: productIds.map((id) => new Types.ObjectId(id)) } })
      .select('name')
      .lean<Array<{ _id: Types.ObjectId; name: string }>>()
      .exec(),
    Variant.find({ _id: { $in: variantIds.map((id) => new Types.ObjectId(id)) } })
      .select('sku')
      .lean<Array<{ _id: Types.ObjectId; sku: string }>>()
      .exec(),
    Order.find({ _id: { $in: orderIds.map((id) => new Types.ObjectId(id)) } })
      .select('items')
      .lean<Array<{ _id: Types.ObjectId; items: ReviewLine[] }>>()
      .exec(),
    loadReviewerNames(reviews),
  ]);
  const productNames = new Map(products.map((product) => [String(product._id), product.name]));
  const variantSkus = new Map(variants.map((variant) => [String(variant._id), variant.sku]));
  const orderLines = new Map(
    orders.flatMap((order) =>
      order.items
        .filter((line) => line._id !== undefined)
        .map((line) => [`${String(order._id)}|${String(line._id)}`, line] as const),
    ),
  );
  for (const review of reviews) {
    const line = orderLines.get(`${String(review.orderId)}|${String(review.orderItemId)}`);
    context.set(String(review._id), {
      productName: productNames.get(String(review.productId)) ?? line?.productName ?? '',
      sku: variantSkus.get(String(review.variantId)) ?? line?.sku ?? '',
      reviewerName: reviewerNames.get(String(review._id)) ?? 'Khách hàng',
    });
  }
  return context;
}

function customerReviewDto(review: ReviewRecord, context?: Map<string, ReviewDisplayContext>) {
  const display = context?.get(String(review._id));
  return {
    id: String(review._id),
    productId: String(review.productId),
    variantId: String(review.variantId),
    orderId: String(review.orderId),
    orderItemId: String(review.orderItemId),
    rating: review.rating,
    title: review.title ?? '',
    content: review.content,
    status: review.status,
    reviewerLabel: review.reviewerLabel,
    reviewerName: display?.reviewerName || 'Khách hàng',
    version: review.version,
    rejectionReason: review.rejectionReason ? review.rejectionReason : null,
    reviewedAt: review.reviewedAt?.toISOString() ?? null,
    productName: display?.productName || null,
    variantAttributes: normalizeReviewVariantAttributes(review.variantAttributes),
    images: Array.isArray(review.imageAssetIds)
      ? review.imageAssetIds.map((id) => `/api/catalog/images/${String(id)}`)
      : [],
    imageSource: review.origin === 'LOCAL_PRESENTATION' ? 'CATALOG' : 'CUSTOMER',
    submittedAt: review.submittedAt.toISOString(),
    createdAt: review.createdAt.toISOString(),
  };
}

async function customerReviewDtos(reviews: ReviewRecord[]) {
  const context = await loadReviewDisplayContext(reviews);
  return reviews.map((review) => customerReviewDto(review, context));
}

export function publicReviewDto(review: ReviewRecord, reviewerName = 'Khách hàng') {
  return {
    id: String(review._id),
    rating: review.rating,
    title: review.title ?? '',
    content: review.content,
    reviewerLabel: review.reviewerLabel,
    reviewerName,
    createdAt: review.createdAt.toISOString(),
    variantAttributes: normalizeReviewVariantAttributes(review.variantAttributes),
    images: Array.isArray(review.imageAssetIds)
      ? review.imageAssetIds.map((id) => `/api/catalog/images/${String(id)}`)
      : [],
    imageSource: review.origin === 'LOCAL_PRESENTATION' ? 'CATALOG' : 'CUSTOMER',
    helpfulCount:
      typeof review.helpfulCount === 'number' &&
      Number.isSafeInteger(review.helpfulCount) &&
      review.helpfulCount >= 0
        ? review.helpfulCount
        : 0,
  };
}

function adminReviewDto(review: ReviewRecord, context?: Map<string, ReviewDisplayContext>) {
  const display = context?.get(String(review._id));
  return {
    ...customerReviewDto(review, context),
    productName: display?.productName ?? '',
    sku: display?.sku ?? '',
    reviewedBy: review.reviewedBy ? String(review.reviewedBy) : null,
  };
}

async function adminReviewDtos(reviews: ReviewRecord[]) {
  const context = await loadReviewDisplayContext(reviews);
  return reviews.map((review) => adminReviewDto(review, context));
}

function pageResult<T>(items: T[], totalItems: number, query: ReviewListQuery) {
  const page = clampPage(query.page, totalItems, query.pageSize);
  return {
    items,
    page,
    pageSize: query.pageSize,
    totalItems,
    totalPages: Math.ceil(totalItems / query.pageSize),
  };
}

function assertOptionalOrderIdMatches(orderId: Types.ObjectId | string, input: { orderId?: string }): void {
  if (input.orderId !== undefined && String(orderId) !== input.orderId) {
    throw invalidCatalogInput('Đơn hàng không khớp với dòng đơn đã chọn.');
  }
}

function assertReviewReplayMatches(
  existing: ReviewRecord,
  input: { requestFingerprint: string; orderItemId: string },
): void {
  if (
    existing.requestFingerprint !== undefined &&
    (existing.requestFingerprint !== input.requestFingerprint ||
      String(existing.orderItemId) !== input.orderItemId)
  ) {
    throw reviewConflict('Mã yêu cầu đánh giá đã dùng cho nội dung khác.');
  }
}

export async function createCustomerReview(actorId: string, raw: unknown) {
  await ensureReviewIndexes();
  const customerId = actorId;
  await requireActiveRole(customerId, 'CUSTOMER');
  const input = parseCreateReviewInput(raw);

  const replay = async (session?: ClientSession): Promise<ReviewRecord | null> => {
    let query = ProductReview.findOne({ customerId, idempotencyKey: input.idempotencyKey });
    if (session) query = query.session(session);
    return query.lean<ReviewRecord | null>().exec();
  };
  const existing = await replay();
  if (existing) {
    assertOptionalOrderIdMatches(existing.orderId, input);
    assertReviewReplayMatches(existing, input);
    const [dto] = await customerReviewDtos([existing]);
    return { ...dto!, idempotent: true };
  }

  const { order, line } = await loadOrderLineByItem(input.orderItemId);
  if (!order) throw reviewConflict(ELIGIBILITY_MESSAGES.ORDER_NOT_FOUND, 'PRODUCT_REVIEW_NOT_ELIGIBLE');
  assertOptionalOrderIdMatches(order._id, input);
  const variantId = line ? String(line.variantId) : '';
  const variant =
    variantId && Types.ObjectId.isValid(variantId)
      ? await Variant.findById(variantId)
          .select('productId')
          .lean<{ productId: Types.ObjectId } | null>()
          .exec()
      : null;
  if (!variant || !(await Product.exists({ _id: variant.productId, isArchived: { $ne: true } }).exec())) {
    throw reviewConflict(ELIGIBILITY_MESSAGES.LINE_NOT_FOUND, 'PRODUCT_REVIEW_NOT_ELIGIBLE');
  }
  const productId = variant.productId;
  const variantAttributes = normalizeReviewVariantAttributes(line?.attributes);
  const imageIds = [
    ...new Set(input.imageUrls.map(productImageAssetId).filter((id): id is string => id !== null)),
  ].map((id) => new Types.ObjectId(id));
  const reviewId = new Types.ObjectId();
  const doc = {
    _id: reviewId,
    productId,
    variantId: new Types.ObjectId(variantId),
    orderId: order._id,
    orderItemId: new Types.ObjectId(input.orderItemId),
    customerId: new Types.ObjectId(customerId),
    rating: input.rating,
    title: input.title,
    content: input.content,
    status: 'PENDING' as const,
    reviewerLabel: 'Khách hàng đã mua',
    version: 0,
    rejectionReason: '',
    submittedAt: new Date(),
    idempotencyKey: input.idempotencyKey,
    requestFingerprint: input.requestFingerprint,
    variantAttributes,
    imageAssetIds: imageIds,
  };

  try {
    await mongoose.connection.transaction(async (session) => {
      const replayed = await replay(session);
      if (replayed) {
        assertOptionalOrderIdMatches(replayed.orderId, input);
        assertReviewReplayMatches(replayed, input);
        return;
      }
      const current = await loadOrderLineByItem(input.orderItemId, session);
      if (!current.order)
        throw reviewConflict(ELIGIBILITY_MESSAGES.ORDER_NOT_FOUND, 'PRODUCT_REVIEW_NOT_ELIGIBLE');
      assertOptionalOrderIdMatches(current.order._id, input);
      await assertEligible({
        order: current.order,
        customerId,
        variantId: current.line ? String(current.line.variantId) : '',
        orderItemId: input.orderItemId,
        orderedQuantity: parseOrderedQuantity(current.line?.quantity),
        session,
      });
      await attachProductImageAssets(input.imageUrls, session);
      const reviewSlot = await nextReviewSlot(input.orderItemId, session);
      await ProductReview.create([{ ...doc, reviewSlot }], { session });
    });
    const stored = (await replay()) ?? (await ProductReview.findById(reviewId).lean<ReviewRecord>().exec());
    if (!stored) throw reviewUnavailable();
    const [dto] = await customerReviewDtos([stored]);
    return { ...dto!, idempotent: false };
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const stored = await replay();
    if (stored) {
      assertOptionalOrderIdMatches(stored.orderId, input);
      if (
        stored.requestFingerprint === input.requestFingerprint &&
        String(stored.orderItemId) === input.orderItemId
      ) {
        const [dto] = await customerReviewDtos([stored]);
        return { ...dto!, idempotent: true };
      }
    }
    throw reviewConflict('Dòng đơn này đã được đánh giá.', 'PRODUCT_REVIEW_DUPLICATE');
  }
}

export async function updateCustomerReview(actorId: string, reviewIdValue: unknown, raw: unknown) {
  await ensureReviewIndexes();
  await requireActiveRole(actorId, 'CUSTOMER');
  const reviewId = requireObjectId(reviewIdValue, 'Đánh giá');
  const input = parseUpdateReviewInput(raw);
  const existing = await ProductReview.findById(reviewId).lean<ReviewRecord | null>().exec();
  if (!existing || existing.origin === 'LOCAL_PRESENTATION' || String(existing.customerId) !== actorId)
    throw reviewNotFound();
  if (existing.status !== 'PENDING') throw reviewConflict('Chỉ có thể sửa đánh giá đang chờ duyệt.');

  const { order, line } = await loadOrderLine(String(existing.orderId), String(existing.orderItemId));
  await assertEligible({
    order,
    customerId: actorId,
    orderItemId: String(existing.orderItemId),
    variantId: String(existing.variantId),
    orderedQuantity: parseOrderedQuantity(line?.quantity),
    excludeReviewId: reviewId,
  });
  if (!line || String(line.variantId) !== String(existing.variantId)) {
    throw reviewConflict(ELIGIBILITY_MESSAGES.VARIANT_MISMATCH, 'PRODUCT_REVIEW_NOT_ELIGIBLE');
  }

  const imageIds =
    input.imageUrls === undefined
      ? undefined
      : [...new Set(input.imageUrls.map(productImageAssetId).filter((id): id is string => id !== null))].map(
          (id) => new Types.ObjectId(id),
        );
  await mongoose.connection.transaction(async (session) => {
    if (imageIds !== undefined && imageIds.length > 0) {
      await attachProductImageAssets(input.imageUrls!, session);
    }
    const setImage = imageIds === undefined ? {} : { imageAssetIds: imageIds };
    const result = await ProductReview.updateOne(
      {
        _id: reviewId,
        customerId: new Types.ObjectId(actorId),
        status: 'PENDING',
        version: input.expectedVersion,
      },
      {
        $set: {
          rating: input.rating,
          title: input.title,
          content: input.content,
          version: input.expectedVersion + 1,
          ...setImage,
        },
      },
      { session },
    ).exec();
    if (result.matchedCount !== 1) throw reviewConflict('Đánh giá vừa thay đổi. Tải lại rồi thử lại.');
  });
  const updated = await ProductReview.findById(reviewId).lean<ReviewRecord>().exec();
  if (!updated) throw reviewUnavailable();
  const [dto] = await customerReviewDtos([updated]);
  return dto;
}

export async function listCustomerReviews(actorId: string, query: Record<string, unknown>) {
  await requireActiveRole(actorId, 'CUSTOMER');
  const parsed = parseCustomerReviewQuery(query);
  const filter: Record<string, unknown> = {
    customerId: new Types.ObjectId(actorId),
    origin: { $ne: 'LOCAL_PRESENTATION' },
  };
  if (parsed.productId) filter.productId = new Types.ObjectId(parsed.productId);
  const totalItems = await ProductReview.countDocuments(filter).exec();
  const reviews = await ProductReview.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((parsed.page - 1) * parsed.pageSize)
    .limit(parsed.pageSize)
    .lean<ReviewRecord[]>()
    .exec();
  return pageResult(await customerReviewDtos(reviews), totalItems, parsed);
}

export async function listCustomerReviewEligibility(actorId: string, query: Record<string, unknown>) {
  await ensureReviewIndexes();
  await requireActiveRole(actorId, 'CUSTOMER');
  const productId = parseEligibilityProductId(query);
  const orders = await Order.find({ customerId: new Types.ObjectId(actorId) })
    .select('status deliveredAt demoOnly simulationProviderId customerId items')
    .sort({ deliveredAt: -1, _id: 1 })
    .lean<ReviewOrderRecord[]>()
    .exec();
  if (!orders.length) return { productId, items: [] };

  const candidates = orders.flatMap((order) =>
    order.items
      .filter((line) => line._id !== undefined && line.variantId !== undefined)
      .map((line) => ({ order, line })),
  );
  const variantIds = [
    ...new Set(
      candidates.map(({ line }) => String(line.variantId)).filter((id) => Types.ObjectId.isValid(id)),
    ),
  ];
  if (!variantIds.length) return { productId, items: [] };
  const variants = await Variant.find({ _id: { $in: variantIds.map((id) => new Types.ObjectId(id)) } })
    .select('productId')
    .lean<Array<{ _id: Types.ObjectId; productId: Types.ObjectId }>>()
    .exec();
  const variantProductIds = new Map(
    variants.map((variant) => [String(variant._id), String(variant.productId)]),
  );
  const productIds = [...new Set([...variantProductIds.values()].filter((id) => Types.ObjectId.isValid(id)))];
  const products = productIds.length
    ? await Product.find({
        _id: { $in: productIds.map((id) => new Types.ObjectId(id)) },
        isArchived: { $ne: true },
      })
        .select('_id')
        .lean<Array<{ _id: Types.ObjectId }>>()
        .exec()
    : [];
  const activeProductIds = new Set(products.map((product) => String(product._id)));
  const relevant = candidates.filter(({ line }) => {
    const mappedProductId = variantProductIds.get(String(line.variantId));
    return mappedProductId === productId && activeProductIds.has(mappedProductId);
  });
  if (!relevant.length) return { productId, items: [] };

  const lineIds = relevant.map(({ line }) => String(line._id));
  const lineObjectIds = lineIds.map((id) => new Types.ObjectId(id));
  const [reviews, returnRequests, deductions] = await Promise.all([
    ProductReview.find({ orderItemId: { $in: lineObjectIds } })
      .select('orderItemId')
      .lean<Array<{ orderItemId: Types.ObjectId }>>()
      .exec(),
    CustomerReturnRequest.find({ status: { $ne: 'REJECTED' }, 'lines.orderItemId': { $in: lineObjectIds } })
      .select('lines')
      .lean<Array<{ lines: Array<{ orderItemId: Types.ObjectId }> }>>()
      .exec(),
    SalesDeductionDecision.find({ orderItemId: { $in: lineObjectIds } })
      .select('orderItemId')
      .lean<Array<{ orderItemId: Types.ObjectId }>>()
      .exec(),
  ]);
  const reviewCountByLine = new Map<string, number>();
  for (const review of reviews) {
    const key = String(review.orderItemId);
    reviewCountByLine.set(key, (reviewCountByLine.get(key) ?? 0) + 1);
  }
  const returningLines = new Set(
    returnRequests.flatMap((request) => request.lines.map((line) => String(line.orderItemId))),
  );
  const deductedLines = new Set(deductions.map((decision) => String(decision.orderItemId)));
  const items = [];
  for (const { order, line } of relevant) {
    const orderItemId = String(line._id);
    const orderedQuantity = parseOrderedQuantity(line.quantity);
    const existingReviewCount = reviewCountByLine.get(orderItemId) ?? 0;
    const result = evaluateReviewEligibility({
      order,
      customerId: actorId,
      orderItemId,
      variantId: String(line.variantId),
      orderedQuantity,
      existingReviewCount,
      hasBlockingReturn: returningLines.has(orderItemId),
      hasDeduction: deductedLines.has(orderItemId),
    });
    if (!result.eligible) continue;
    items.push({
      orderId: String(order._id),
      orderItemId,
      productId,
      productName: line.productName ?? '',
      sku: line.sku ?? '',
      orderedQuantity,
      reviewedQuantity: existingReviewCount,
      remainingReviews: orderedQuantity - existingReviewCount,
      variantAttributes: normalizeReviewVariantAttributes(line.attributes),
    });
  }
  return { productId, items };
}

export async function moderateReview(actorId: string, reviewIdValue: unknown, raw: unknown) {
  await ensureReviewIndexes();
  await requireActiveRole(actorId, 'ADMIN');
  const reviewId = requireObjectId(reviewIdValue, 'Đánh giá');
  const input = parseModerateReviewInput(raw, reviewId.toHexString(), actorId);
  const existing = await ProductReview.findById(reviewId).lean<ReviewRecord | null>().exec();
  if (!existing) throw reviewNotFound();
  if (existing.moderationIdempotencyKey) {
    if (
      existing.moderationIdempotencyKey !== input.idempotencyKey ||
      existing.moderationFingerprint !== input.requestFingerprint
    ) {
      throw reviewConflict('Mã yêu cầu duyệt đã dùng cho nội dung khác.');
    }
    const [dto] = await adminReviewDtos([existing]);
    return { ...dto!, idempotent: true };
  }

  const result = await ProductReview.updateOne(
    { _id: reviewId, status: 'PENDING', version: input.expectedVersion },
    {
      $set: {
        status: input.status,
        rejectionReason: input.rejectionReason,
        reviewedAt: new Date(),
        reviewedBy: new Types.ObjectId(actorId),
        moderationIdempotencyKey: input.idempotencyKey,
        moderationFingerprint: input.requestFingerprint,
        version: input.expectedVersion + 1,
      },
    },
  ).exec();
  if (result.matchedCount !== 1) throw reviewConflict('Đánh giá vừa thay đổi. Tải lại rồi thử lại.');
  const updated = await ProductReview.findById(reviewId).lean<ReviewRecord>().exec();
  if (!updated) throw reviewUnavailable();
  const [dto] = await adminReviewDtos([updated]);
  return { ...dto!, idempotent: false };
}

export async function listAdminReviews(query: Record<string, unknown>) {
  const parsed = parseAdminReviewQuery(query);
  const filter: Record<string, unknown> = {};
  if (parsed.status) filter.status = parsed.status;
  if (parsed.q) {
    const regex = diacriticInsensitiveRegex(parsed.q);
    const [products, variants] = await Promise.all([
      Product.find({ name: regex }).select('_id').lean<Array<{ _id: Types.ObjectId }>>().exec(),
      Variant.find({ sku: regex }).select('_id').lean<Array<{ _id: Types.ObjectId }>>().exec(),
    ]);
    filter.$or = [
      { title: regex },
      { content: regex },
      { productId: { $in: products.map((product) => product._id) } },
      { variantId: { $in: variants.map((variant) => variant._id) } },
    ];
  }
  const totalItems = await ProductReview.countDocuments(filter).exec();
  const reviews = await ProductReview.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((parsed.page - 1) * parsed.pageSize)
    .limit(parsed.pageSize)
    .lean<ReviewRecord[]>()
    .exec();
  return pageResult(await adminReviewDtos(reviews), totalItems, parsed);
}

export async function getPublicProductReviewSummary(productId: Types.ObjectId) {
  const visible = publicReviewOriginFilter();
  const [ratings, helpfulAggregate, imagesCount] = await Promise.all([
    ProductReview.find({ productId, status: 'APPROVED', ...visible })
      .select('rating helpfulCount')
      .lean<Array<{ rating: number; helpfulCount?: number }>>()
      .exec(),
    ProductReview.aggregate<{ total: number }>([
      { $match: { productId, status: 'APPROVED', ...visible } },
      { $group: { _id: null, total: { $sum: { $ifNull: ['$helpfulCount', 0] } } } },
    ]).exec(),
    ProductReview.countDocuments({
      productId,
      status: 'APPROVED',
      ...visible,
      imageAssetIds: { $exists: true, $ne: [] },
    }).exec(),
  ]);
  return {
    ...summarizeReviewRatings(ratings.map((review) => review.rating)),
    helpfulCount: helpfulAggregate[0]?.total ?? 0,
    reviewsWithImages: imagesCount,
  };
}

export async function toggleReviewHelpful(
  actorId: string,
  reviewIdValue: unknown,
): Promise<{ helpful: boolean; helpfulCount: number }> {
  await ensureReviewIndexes();
  await requireActiveRole(actorId, 'CUSTOMER');
  const reviewId = requireObjectId(reviewIdValue, 'Đánh giá');
  const existing = await ProductReview.findById(reviewId).lean<ReviewRecord | null>().exec();
  if (!existing || existing.status !== 'APPROVED') throw reviewNotFound();
  if (String(existing.customerId) === actorId) {
    throw reviewConflict(
      'Không thể đánh dấu hữu ích cho đánh giá của chính bạn.',
      'PRODUCT_REVIEW_FORBIDDEN',
    );
  }
  const marked = Array.isArray(existing.helpfulBy) && existing.helpfulBy.some((id) => String(id) === actorId);
  const actorObjectId = new Types.ObjectId(actorId);
  const matchCondition = marked
    ? { _id: reviewId, status: 'APPROVED' as const, helpfulBy: actorObjectId }
    : { _id: reviewId, status: 'APPROVED' as const, helpfulBy: { $ne: actorObjectId } };
  const update = marked
    ? { $pull: { helpfulBy: actorObjectId }, $inc: { helpfulCount: -1 } }
    : { $addToSet: { helpfulBy: actorObjectId }, $inc: { helpfulCount: 1 } };
  const result = await ProductReview.updateOne(matchCondition, update).exec();
  if (result.matchedCount !== 1) throw reviewConflict('Đánh giá vừa thay đổi. Tải lại rồi thử lại.');
  const updated = await ProductReview.findById(reviewId).lean<ReviewRecord>().exec();
  if (!updated) throw reviewUnavailable();
  return {
    helpful: !marked,
    helpfulCount:
      typeof updated.helpfulCount === 'number' && updated.helpfulCount >= 0 ? updated.helpfulCount : 0,
  };
}

export async function listCustomerHelpfulReviews(
  actorId: string,
  query: Record<string, unknown>,
): Promise<{ reviewIds: string[] }> {
  await requireActiveRole(actorId, 'CUSTOMER');
  const filter: Record<string, unknown> = { status: 'APPROVED', helpfulBy: new Types.ObjectId(actorId) };
  if (
    query.productId !== undefined &&
    typeof query.productId === 'string' &&
    Types.ObjectId.isValid(query.productId)
  ) {
    filter.productId = new Types.ObjectId(query.productId);
  }
  const reviews = await ProductReview.find(filter)
    .select('_id')
    .lean<Array<{ _id: Types.ObjectId }>>()
    .exec();
  return { reviewIds: reviews.map((review) => String(review._id)) };
}

export async function listPublicProductReviews(productId: Types.ObjectId, query: Record<string, unknown>) {
  const parsed = parsePublicReviewQuery(query);
  const approved = { productId, status: 'APPROVED' as const, ...publicReviewOriginFilter() };
  const filtered: Record<string, unknown> = {
    ...approved,
    ...(parsed.rating === undefined ? {} : { rating: parsed.rating }),
  };
  if (parsed.hasImages === true) filtered.imageAssetIds = { $exists: true, $ne: [] };
  const sort = parsed.sort ?? 'newest';
  const sortSpec: Record<string, 1 | -1> =
    sort === 'oldest'
      ? { createdAt: 1, _id: 1 }
      : sort === 'highest'
        ? { rating: -1, createdAt: -1, _id: -1 }
        : sort === 'lowest'
          ? { rating: 1, createdAt: -1, _id: -1 }
          : sort === 'helpful'
            ? { helpfulCount: -1, createdAt: -1, _id: -1 }
            : { createdAt: -1, _id: -1 };
  const [totalItems, ratings, reviews, helpfulAggregate, imagesCount] = await Promise.all([
    ProductReview.countDocuments(filtered).exec(),
    ProductReview.find(approved)
      .select('rating helpfulCount')
      .lean<Array<{ rating: number; helpfulCount?: number }>>()
      .exec(),
    ProductReview.find(filtered)
      .sort(sortSpec)
      .skip((parsed.page - 1) * parsed.pageSize)
      .limit(parsed.pageSize)
      .lean<ReviewRecord[]>()
      .exec(),
    ProductReview.aggregate<{ total: number }>([
      { $match: approved },
      { $group: { _id: null, total: { $sum: { $ifNull: ['$helpfulCount', 0] } } } },
    ]).exec(),
    ProductReview.countDocuments({
      productId,
      status: 'APPROVED',
      ...publicReviewOriginFilter(),
      imageAssetIds: { $exists: true, $ne: [] },
    }).exec(),
  ]);
  const summary = summarizeReviewRatings(ratings.map((item) => item.rating));
  const reviewerNames = await loadReviewerNames(reviews);
  return {
    ...pageResult(
      reviews.map((review) => publicReviewDto(review, reviewerNames.get(String(review._id)) ?? 'Khách hàng')),
      totalItems,
      parsed,
    ),
    summary: {
      ...summary,
      helpfulCount: helpfulAggregate[0]?.total ?? 0,
      reviewsWithImages: imagesCount,
    },
  };
}
