import mongoose, { Types, type ClientSession } from 'mongoose';
import CustomerRecentlyViewed from '../models/CustomerRecentlyViewed.js';
import type { CustomerRecentlyViewedItem } from '../models/CustomerRecentlyViewed.js';
import { customerProductsUnavailable, invalidCustomerProductsInput } from './customer-products-errors.js';
import { customerProductsWriteUnavailable } from './readiness.js';
import { normalizeRecentEntries, type RecentHistoryInput } from './recently-viewed-policy.js';
import { projectSavedProduct } from './product-list-projection.js';

interface HistoryDocument {
  customerId: Types.ObjectId;
  items: CustomerRecentlyViewedItem[];
  version: number;
}

function requireReady(): void {
  if (customerProductsWriteUnavailable(true)) throw customerProductsUnavailable();
}

function parseCustomerId(value: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(value)) throw invalidCustomerProductsInput('Tài khoản không hợp lệ.');
  return new Types.ObjectId(value);
}

function toInputs(items: readonly CustomerRecentlyViewedItem[]): RecentHistoryInput[] {
  return items.map((item) => ({ productId: String(item.productId), lastViewedAt: item.lastViewedAt }));
}

async function loadHistory(
  customerId: Types.ObjectId,
  session?: ClientSession,
): Promise<HistoryDocument | null> {
  let query = CustomerRecentlyViewed.findOne({ customerId });
  if (session) query = query.session(session);
  return query.lean<HistoryDocument>().exec();
}

async function writeHistory(
  customerId: Types.ObjectId,
  items: readonly { productId: string; lastViewedAt: Date }[],
  session?: ClientSession,
): Promise<number> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const current = await loadHistory(customerId, session);
    if (!current) {
      try {
        await CustomerRecentlyViewed.create(
          [
            {
              customerId,
              items: items.map((item) => ({
                productId: new Types.ObjectId(item.productId),
                lastViewedAt: item.lastViewedAt,
              })),
              version: 1,
            },
          ],
          session ? { session } : undefined,
        );
        return 1;
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) continue;
        throw error;
      }
    }

    const result = await CustomerRecentlyViewed.updateOne(
      { customerId, version: current.version },
      {
        $set: {
          items: items.map((item) => ({
            productId: new Types.ObjectId(item.productId),
            lastViewedAt: item.lastViewedAt,
          })),
        },
        $inc: { version: 1 },
      },
      { session, runValidators: true },
    ).exec();
    if (result.modifiedCount === 1) return current.version + 1;
  }
  throw customerProductsUnavailable();
}

function sameItems(
  current: readonly CustomerRecentlyViewedItem[],
  next: readonly { productId: string; lastViewedAt: Date }[],
): boolean {
  return (
    current.length === next.length &&
    current.every(
      (item, index) =>
        String(item.productId) === next[index]?.productId &&
        item.lastViewedAt.getTime() === next[index]?.lastViewedAt.getTime(),
    )
  );
}

async function mutateHistory(
  customerId: Types.ObjectId,
  transform: (items: readonly CustomerRecentlyViewedItem[]) => { productId: string; lastViewedAt: Date }[],
  session?: ClientSession,
): Promise<{ items: { productId: string; lastViewedAt: Date }[]; version: number }> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const current = await loadHistory(customerId, session);
    const next = transform(current?.items ?? []);
    if (current && sameItems(current.items, next)) {
      return {
        items: current.items.map((item) => ({
          productId: String(item.productId),
          lastViewedAt: item.lastViewedAt,
        })),
        version: current.version,
      };
    }
    if (!current && next.length === 0) return { items: [], version: 0 };
    if (!current) {
      try {
        await CustomerRecentlyViewed.create(
          [
            {
              customerId,
              items: next.map((item) => ({
                productId: new Types.ObjectId(item.productId),
                lastViewedAt: item.lastViewedAt,
              })),
              version: 1,
            },
          ],
          session ? { session } : undefined,
        );
        return { items: next, version: 1 };
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) continue;
        throw error;
      }
    }
    const result = await CustomerRecentlyViewed.updateOne(
      { customerId, version: current.version },
      {
        $set: {
          items: next.map((item) => ({
            productId: new Types.ObjectId(item.productId),
            lastViewedAt: item.lastViewedAt,
          })),
        },
        $inc: { version: 1 },
      },
      { session, runValidators: true },
    ).exec();
    if (result.modifiedCount === 1) return { items: next, version: current.version + 1 };
  }
  throw customerProductsUnavailable();
}

async function projectHistory(items: readonly CustomerRecentlyViewedItem[]) {
  return Promise.all(
    items.map(async (item) => ({
      productId: String(item.productId),
      lastViewedAt: item.lastViewedAt.toISOString(),
      ...(await projectSavedProduct(String(item.productId))),
    })),
  );
}

export async function getCustomerRecentlyViewed(customerIdValue: string, now = new Date()) {
  requireReady();
  const customerId = parseCustomerId(customerIdValue);
  const current = await loadHistory(customerId);
  if (!current) return { items: [], version: 0 };
  const items = normalizeRecentEntries(toInputs(current.items), now);
  if (
    items.length !== current.items.length ||
    items.some(
      (item, index) =>
        item.productId !== String(current.items[index]?.productId) ||
        item.lastViewedAt.getTime() !== current.items[index]?.lastViewedAt.getTime(),
    )
  ) {
    const pruned = await mutateHistory(customerId, (latest) => normalizeRecentEntries(toInputs(latest), now));
    const projected = await projectHistory(
      pruned.items.map((item) => ({
        productId: new Types.ObjectId(item.productId),
        lastViewedAt: item.lastViewedAt,
      })),
    );
    return { items: projected, version: pruned.version };
  }
  const projected = await projectHistory(
    items.map((item) => ({ productId: new Types.ObjectId(item.productId), lastViewedAt: item.lastViewedAt })),
  );
  return { items: projected, version: current.version };
}

export async function recordCustomerRecentlyViewed(
  customerIdValue: string,
  productIdValue: string,
  now = new Date(),
) {
  requireReady();
  const customerId = parseCustomerId(customerIdValue);
  if (!Types.ObjectId.isValid(productIdValue)) throw invalidCustomerProductsInput('Sản phẩm không hợp lệ.');
  const product = await projectSavedProduct(productIdValue);
  if (!product.product)
    throw invalidCustomerProductsInput('Chỉ có thể ghi nhận sản phẩm đang hiển thị công khai.');
  await mutateHistory(customerId, (current) =>
    normalizeRecentEntries([{ productId: productIdValue, lastViewedAt: now }, ...toInputs(current)], now),
  );
  return { productId: productIdValue, ...product };
}

export async function removeCustomerRecentlyViewed(
  customerIdValue: string,
  productIdValue: string,
): Promise<void> {
  requireReady();
  const customerId = parseCustomerId(customerIdValue);
  if (!Types.ObjectId.isValid(productIdValue)) throw invalidCustomerProductsInput('Sản phẩm không hợp lệ.');
  await mutateHistory(customerId, (current) =>
    normalizeRecentEntries(toInputs(current).filter((item) => item.productId !== productIdValue)),
  );
}

export async function clearCustomerRecentlyViewed(customerIdValue: string): Promise<void> {
  requireReady();
  const customerId = parseCustomerId(customerIdValue);
  await mutateHistory(customerId, () => []);
}

export async function readCustomerRecentlyViewedForMerge(customerId: Types.ObjectId, session: ClientSession) {
  const current = await loadHistory(customerId, session);
  return current ?? { customerId, items: [], version: 0 };
}

export async function applyMergedRecentlyViewed(
  customerId: Types.ObjectId,
  accountItems: readonly CustomerRecentlyViewedItem[],
  guestItems: readonly RecentHistoryInput[],
  now: Date,
  session: ClientSession,
): Promise<number> {
  requireReady();
  const merged = normalizeRecentEntries([...toInputs(accountItems), ...guestItems], now);
  return writeHistory(customerId, merged, session);
}

export async function responseForMerge(customerId: Types.ObjectId, session?: ClientSession) {
  const current = await loadHistory(customerId, session);
  const items = normalizeRecentEntries(current ? toInputs(current.items) : []);
  return {
    items: await projectHistory(
      items.map((item) => ({
        productId: new Types.ObjectId(item.productId),
        lastViewedAt: item.lastViewedAt,
      })),
    ),
    version: current?.version ?? 0,
  };
}

export function isMongoDuplicateKey(error: unknown): boolean {
  return error instanceof mongoose.mongo.MongoServerError && error.code === 11000;
}
