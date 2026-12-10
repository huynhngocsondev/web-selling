import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import RecentlyViewedMergeAttempt from '../models/RecentlyViewedMergeAttempt.js';
import {
  CustomerProductsError,
  customerProductsUnavailable,
  invalidCustomerProductsInput,
} from './customer-products-errors.js';
import { customerProductsWriteUnavailable } from './readiness.js';
import type { RecentHistoryInput } from './recently-viewed-policy.js';
import {
  applyMergedRecentlyViewed,
  readCustomerRecentlyViewedForMerge,
  responseForMerge,
} from './recently-viewed-service.js';

interface ParsedMerge {
  syncAttemptId: string;
  targetCustomerId: string;
  customerId: Types.ObjectId;
  items: RecentHistoryInput[];
  fingerprint: string;
}

let beforeMergeTransactionForTests: (() => Promise<void>) | undefined;

export function setBeforeRecentHistoryMergeTransactionForTests(hook?: () => Promise<void>): void {
  beforeMergeTransactionForTests = hook;
}

function parseMergeRequest(value: unknown): Omit<ParsedMerge, 'fingerprint'> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalidCustomerProductsInput('Thông tin đồng bộ không hợp lệ.');
  const body = value as Record<string, unknown>;
  if (
    typeof body.syncAttemptId !== 'string' ||
    body.syncAttemptId.length < 16 ||
    body.syncAttemptId.length > 100 ||
    !/^[a-zA-Z0-9_-]+$/.test(body.syncAttemptId)
  )
    throw invalidCustomerProductsInput('Mã lần đồng bộ không hợp lệ.');
  if (typeof body.targetCustomerId !== 'string' || !Types.ObjectId.isValid(body.targetCustomerId)) {
    throw invalidCustomerProductsInput('Tài khoản đích không hợp lệ.');
  }
  if (!Array.isArray(body.items) || body.items.length > 20)
    throw invalidCustomerProductsInput('Danh sách sản phẩm đồng bộ không hợp lệ.');
  const items: RecentHistoryInput[] = body.items.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw invalidCustomerProductsInput('Lượt xem không hợp lệ.');
    const item = value as Record<string, unknown>;
    if (
      typeof item.productId !== 'string' ||
      !Types.ObjectId.isValid(item.productId) ||
      typeof item.lastViewedAt !== 'string' ||
      !Number.isFinite(Date.parse(item.lastViewedAt))
    ) {
      throw invalidCustomerProductsInput('Lượt xem không hợp lệ.');
    }
    return { productId: item.productId.toLowerCase(), lastViewedAt: new Date(item.lastViewedAt) };
  });
  return {
    syncAttemptId: body.syncAttemptId,
    targetCustomerId: body.targetCustomerId.toLowerCase(),
    customerId: new Types.ObjectId(body.targetCustomerId),
    items,
  };
}

function fingerprint(items: RecentHistoryInput[]): string {
  const canonical = items.map((item) => ({
    productId: item.productId.toLowerCase(),
    lastViewedAt: new Date(item.lastViewedAt).toISOString(),
  }));
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function mergeConflict(message: string): CustomerProductsError {
  return new CustomerProductsError(409, 'RECENT_HISTORY_SYNC_CONFLICT', message);
}

async function bindAttempt(input: ParsedMerge) {
  try {
    const [created] = await RecentlyViewedMergeAttempt.create([
      {
        customerId: input.customerId,
        syncAttemptId: input.syncAttemptId,
        payloadFingerprint: input.fingerprint,
        status: 'PENDING',
      },
    ]);
    return created;
  } catch (error) {
    if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 11000))
      throw error;
    const existing = await RecentlyViewedMergeAttempt.findOne({ syncAttemptId: input.syncAttemptId }).exec();
    if (!existing) throw error;
    if (!existing.customerId.equals(input.customerId))
      throw mergeConflict('Lần đồng bộ đã gắn với tài khoản khác.');
    if (existing.payloadFingerprint !== input.fingerprint)
      throw mergeConflict('Nội dung lần đồng bộ không khớp dữ liệu đã lưu.');
    return existing;
  }
}

export async function mergeCustomerRecentlyViewed(customerIdValue: string, value: unknown) {
  if (customerProductsWriteUnavailable(true)) throw customerProductsUnavailable();
  if (!Types.ObjectId.isValid(customerIdValue)) throw invalidCustomerProductsInput('Tài khoản không hợp lệ.');
  const parsed = parseMergeRequest(value);
  const authenticatedCustomerId = new Types.ObjectId(customerIdValue);
  if (parsed.customerId.toHexString() !== authenticatedCustomerId.toHexString()) {
    throw mergeConflict('Tài khoản đích không khớp phiên đăng nhập.');
  }
  const input: ParsedMerge = {
    ...parsed,
    customerId: authenticatedCustomerId,
    fingerprint: fingerprint(parsed.items),
  };
  const bound = await bindAttempt(input);
  if (bound.status === 'COMPLETED') {
    const result = await responseForMerge(authenticatedCustomerId);
    return {
      ...result,
      syncAttemptId: input.syncAttemptId,
      targetCustomerId: authenticatedCustomerId.toHexString(),
    };
  }

  if (beforeMergeTransactionForTests) await beforeMergeTransactionForTests();

  try {
    await mongoose.connection.transaction(async (session) => {
      const attempt = await RecentlyViewedMergeAttempt.findOne({ syncAttemptId: input.syncAttemptId })
        .session(session)
        .exec();
      if (
        !attempt ||
        !attempt.customerId.equals(authenticatedCustomerId) ||
        attempt.payloadFingerprint !== input.fingerprint
      ) {
        throw mergeConflict('Lần đồng bộ không khớp dữ liệu đã gắn.');
      }
      if (attempt.status === 'COMPLETED') return;
      const current = await readCustomerRecentlyViewedForMerge(authenticatedCustomerId, session);
      const resultVersion = await applyMergedRecentlyViewed(
        authenticatedCustomerId,
        current.items,
        input.items,
        new Date(),
        session,
      );
      attempt.status = 'COMPLETED';
      attempt.committedAt = new Date();
      attempt.resultVersion = resultVersion;
      await attempt.save({ session });
    });
  } catch (error) {
    throw error;
  }
  const result = await responseForMerge(authenticatedCustomerId);
  return {
    ...result,
    syncAttemptId: input.syncAttemptId,
    targetCustomerId: authenticatedCustomerId.toHexString(),
  };
}

export async function getMergeAttemptForTests(syncAttemptId: string) {
  return RecentlyViewedMergeAttempt.findOne({ syncAttemptId }).lean().exec();
}
