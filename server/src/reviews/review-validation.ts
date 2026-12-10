import { createHash } from 'node:crypto';
import { invalidCatalogInput } from '../catalog/errors.js';

export const REVIEW_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const REVIEWER_LABEL = 'Khách hàng đã mua';
const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const SHORT_TEXT = 100;

function assertObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalidCatalogInput('Dữ liệu đánh giá không hợp lệ.');
  return value as Record<string, unknown>;
}

function assertAllowedKeys(input: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(input).some((key) => !allowed.includes(key))) {
    throw invalidCatalogInput('Đánh giá chứa thông tin không được phép gửi từ khách hàng.');
  }
}

function readId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value))
    throw invalidCatalogInput(`${field} không hợp lệ.`);
  return value.toLowerCase();
}

export function readReviewIdempotencyKey(value: unknown): string {
  if (typeof value !== 'string' || !IDEMPOTENCY_KEY.test(value)) {
    throw invalidCatalogInput('Mã yêu cầu đánh giá phải có từ 8 đến 128 ký tự.');
  }
  return value;
}

export function readReviewRating(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
    throw invalidCatalogInput('Điểm đánh giá phải là số nguyên từ 1 đến 5.');
  }
  return value;
}

export function readReviewTitle(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.trim().length > 120)
    throw invalidCatalogInput('Tiêu đề đánh giá tối đa 120 ký tự.');
  return value.trim();
}

export function readReviewContent(value: unknown): string {
  if (typeof value !== 'string') throw invalidCatalogInput('Nội dung đánh giá không hợp lệ.');
  const content = value.trim();
  if (content.length < 20 || content.length > 2000)
    throw invalidCatalogInput('Nội dung đánh giá phải có từ 20 đến 2000 ký tự.');
  return content;
}

export function readExpectedVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw invalidCatalogInput('Phiên bản đánh giá không hợp lệ.');
  }
  return value;
}

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export interface CreateReviewInput {
  orderId?: string;
  orderItemId: string;
  idempotencyKey: string;
  rating: number;
  title: string;
  content: string;
  imageUrls: string[];
  requestFingerprint: string;
}

export function readReviewImageUrls(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw invalidCatalogInput('Danh sách ảnh đánh giá không hợp lệ.');
  if (value.length > 5) throw invalidCatalogInput('Đánh giá chỉ được kèm tối đa 5 ảnh.');
  const urls: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !/^\/api\/catalog\/images\/[a-f0-9]{24}$/i.test(item)) {
      throw invalidCatalogInput('Đường dẫn ảnh đánh giá không hợp lệ.');
    }
    urls.push(item);
  }
  return [...new Set(urls)];
}

export function parseCreateReviewInput(raw: unknown): CreateReviewInput {
  const input = assertObject(raw);
  assertAllowedKeys(input, [
    'orderId',
    'orderItemId',
    'idempotencyKey',
    'rating',
    'title',
    'content',
    'imageUrls',
  ]);
  const result = {
    ...(input.orderId === undefined ? {} : { orderId: readId(input.orderId, 'Đơn hàng') }),
    orderItemId: readId(input.orderItemId, 'Dòng đơn hàng'),
    idempotencyKey: readReviewIdempotencyKey(input.idempotencyKey),
    rating: readReviewRating(input.rating),
    title: readReviewTitle(input.title),
    content: readReviewContent(input.content),
    imageUrls: readReviewImageUrls(input.imageUrls),
  };
  // orderId is derived from the authenticated customer's order line, never trusted from the request.
  return {
    ...result,
    requestFingerprint: fingerprint({
      orderItemId: result.orderItemId,
      idempotencyKey: result.idempotencyKey,
      rating: result.rating,
      title: result.title,
      content: result.content,
      imageUrls: result.imageUrls,
    }),
  };
}

export interface UpdateReviewInput {
  rating: number;
  title: string;
  content: string;
  expectedVersion: number;
  imageUrls?: string[];
}

export function parseUpdateReviewInput(raw: unknown): UpdateReviewInput {
  const input = assertObject(raw);
  assertAllowedKeys(input, ['rating', 'title', 'content', 'expectedVersion', 'imageUrls']);
  return {
    rating: readReviewRating(input.rating),
    title: readReviewTitle(input.title),
    content: readReviewContent(input.content),
    expectedVersion: readExpectedVersion(input.expectedVersion),
    ...(input.imageUrls === undefined ? {} : { imageUrls: readReviewImageUrls(input.imageUrls) }),
  };
}

export interface ModerateReviewInput {
  status: Exclude<ReviewStatus, 'PENDING'>;
  rejectionReason: string;
  expectedVersion: number;
  idempotencyKey: string;
  requestFingerprint: string;
}

export function parseModerateReviewInput(
  raw: unknown,
  reviewId: string,
  actorId: string,
): ModerateReviewInput {
  const input = assertObject(raw);
  assertAllowedKeys(input, ['decision', 'reason', 'expectedVersion', 'idempotencyKey']);
  if (input.decision !== 'APPROVE' && input.decision !== 'REJECT') {
    throw invalidCatalogInput('Chỉ có thể duyệt hoặc từ chối đánh giá.');
  }
  const decision = input.decision;
  const status: Exclude<ReviewStatus, 'PENDING'> = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  const rejectionReason =
    input.reason === undefined || input.reason === null
      ? ''
      : typeof input.reason === 'string'
        ? input.reason.trim()
        : null;
  if (
    rejectionReason === null ||
    rejectionReason.length > 1000 ||
    (status === 'REJECTED' && !rejectionReason)
  ) {
    throw invalidCatalogInput('Từ chối đánh giá cần nêu lý do.');
  }
  const result = {
    status,
    rejectionReason,
    expectedVersion: readExpectedVersion(input.expectedVersion),
    idempotencyKey: readReviewIdempotencyKey(input.idempotencyKey),
  };
  return {
    ...result,
    requestFingerprint: fingerprint({
      reviewId,
      actorId,
      decision,
      reason: rejectionReason,
      expectedVersion: result.expectedVersion,
      idempotencyKey: result.idempotencyKey,
    }),
  };
}

export const REVIEW_SORTS = ['newest', 'oldest', 'highest', 'lowest', 'helpful'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

export interface ReviewListQuery {
  page: number;
  pageSize: number;
  rating?: number;
  status?: ReviewStatus;
  q?: string;
  productId?: string;
  sort?: ReviewSort;
  hasImages?: boolean;
}

function readQueryPage(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))
    throw invalidCatalogInput('Trang phải là số nguyên dương.');
  const page = Number(value);
  if (!Number.isSafeInteger(page) || page > 1_000_000)
    throw invalidCatalogInput('Trang được yêu cầu quá lớn.');
  return page;
}

function readQueryLimit(value: unknown, allowed: readonly string[], fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !allowed.includes(value))
    throw invalidCatalogInput('Số dòng mỗi trang không hợp lệ.');
  return Number(value);
}

function readQueryText(value: unknown): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.trim().length > SHORT_TEXT)
    throw invalidCatalogInput('Từ khóa tìm kiếm không hợp lệ.');
  return value.trim();
}

export function parsePublicReviewQuery(query: Record<string, unknown>): ReviewListQuery {
  const pageSize = readQueryLimit(query.limit, ['5', '10', '20'], 10);
  const result: ReviewListQuery = { page: readQueryPage(query.page), pageSize };
  if (query.rating !== undefined) {
    if (typeof query.rating !== 'string' || !['1', '2', '3', '4', '5'].includes(query.rating)) {
      throw invalidCatalogInput('Mức điểm đánh giá không hợp lệ.');
    }
    result.rating = Number(query.rating);
  }
  if (query.sort !== undefined) {
    if (typeof query.sort !== 'string' || !REVIEW_SORTS.includes(query.sort as ReviewSort)) {
      throw invalidCatalogInput('Kiểu sắp xếp đánh giá không hợp lệ.');
    }
    result.sort = query.sort as ReviewSort;
  }
  if (query.hasImages !== undefined) {
    if (query.hasImages === 'true') result.hasImages = true;
    else if (query.hasImages === 'false') result.hasImages = false;
    else throw invalidCatalogInput('Bộ lọc ảnh đánh giá không hợp lệ.');
  }
  return result;
}

export function parseAdminReviewQuery(query: Record<string, unknown>): ReviewListQuery {
  const pageSize = readQueryLimit(query.limit, ['10', '20', '50'], 10);
  const result: ReviewListQuery = { page: readQueryPage(query.page), pageSize };
  if (query.status !== undefined) {
    if (typeof query.status !== 'string' || !REVIEW_STATUSES.includes(query.status as ReviewStatus)) {
      throw invalidCatalogInput('Trạng thái đánh giá không hợp lệ.');
    }
    result.status = query.status as ReviewStatus;
  }
  const q = readQueryText(query.q);
  if (q) result.q = q;
  return result;
}

export function parseCustomerReviewQuery(query: Record<string, unknown>): ReviewListQuery {
  const result: ReviewListQuery = {
    page: readQueryPage(query.page),
    pageSize: readQueryLimit(query.limit, ['10', '20', '50'], 10),
  };
  if (query.productId !== undefined) result.productId = readId(query.productId, 'Sản phẩm');
  return result;
}

export function parseEligibilityProductId(query: Record<string, unknown>): string {
  const input = assertObject(query);
  assertAllowedKeys(input, ['productId']);
  return readId(input.productId, 'Sản phẩm');
}

/** Order-line attributes are an optional display snapshot; never accept a customer-supplied snapshot. */
export function normalizeReviewVariantAttributes(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value instanceof Map) return {};
  const entries = Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim().length > 0)
    .map(
      ([key, item]) =>
        [key.trim().slice(0, SHORT_TEXT), item.trim().slice(0, SHORT_TEXT)] as [string, string],
    )
    .filter(([key]) => key.length > 0)
    .slice(0, 20);
  return Object.fromEntries(entries);
}
