import { Types } from 'mongoose';
import WishlistItem from '../models/WishlistItem.js';
import { catalogNotFound } from '../catalog/errors.js';
import { customerProductsUnavailable, invalidCustomerProductsInput } from './customer-products-errors.js';
import { customerProductsWriteUnavailable } from './readiness.js';
import { projectSavedProduct } from './product-list-projection.js';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

function requireReady(): void {
  if (customerProductsWriteUnavailable(true)) throw customerProductsUnavailable();
}

function parsePositiveInteger(value: unknown, fallback: number, field: string, maximum: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))
    throw invalidCustomerProductsInput(`${field} không hợp lệ.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum)
    throw invalidCustomerProductsInput(`${field} vượt giới hạn.`);
  return parsed;
}

export async function listCustomerWishlist(customerIdValue: string, query: Record<string, unknown>) {
  requireReady();
  if (!Types.ObjectId.isValid(customerIdValue)) throw invalidCustomerProductsInput();
  const page = parsePositiveInteger(query.page, 1, 'Trang', 1_000_000);
  const pageSize = parsePositiveInteger(
    query.limit,
    DEFAULT_PAGE_SIZE,
    'Số sản phẩm mỗi trang',
    MAX_PAGE_SIZE,
  );
  const customerId = new Types.ObjectId(customerIdValue);
  const [totalItems, rows] = await Promise.all([
    WishlistItem.countDocuments({ customerId }).exec(),
    WishlistItem.find({ customerId })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean()
      .exec(),
  ]);
  const items = await Promise.all(
    rows.map(async (row) => ({
      id: String(row._id),
      productId: String(row.productId),
      createdAt: row.createdAt.toISOString(),
      ...(await projectSavedProduct(String(row.productId))),
    })),
  );
  return { items, page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

export async function addCustomerWishlistItem(customerIdValue: string, productIdValue: string) {
  requireReady();
  if (!Types.ObjectId.isValid(customerIdValue) || !Types.ObjectId.isValid(productIdValue))
    throw invalidCustomerProductsInput('Sản phẩm không hợp lệ.');
  const projection = await projectSavedProduct(productIdValue);
  if (!projection.product) throw catalogNotFound();
  await WishlistItem.updateOne(
    { customerId: new Types.ObjectId(customerIdValue), productId: new Types.ObjectId(productIdValue) },
    {
      $setOnInsert: {
        customerId: new Types.ObjectId(customerIdValue),
        productId: new Types.ObjectId(productIdValue),
      },
    },
    { upsert: true, runValidators: true },
  ).exec();
  return { productId: productIdValue, ...projection };
}

export async function removeCustomerWishlistItem(
  customerIdValue: string,
  productIdValue: string,
): Promise<void> {
  requireReady();
  if (!Types.ObjectId.isValid(customerIdValue) || !Types.ObjectId.isValid(productIdValue))
    throw invalidCustomerProductsInput('Sản phẩm không hợp lệ.');
  await WishlistItem.deleteOne({
    customerId: new Types.ObjectId(customerIdValue),
    productId: new Types.ObjectId(productIdValue),
  }).exec();
}

export async function getCustomerWishlistStatus(customerIdValue: string, productIdValues: readonly string[]) {
  requireReady();
  if (!Types.ObjectId.isValid(customerIdValue) || productIdValues.length > 50)
    throw invalidCustomerProductsInput('Danh sách sản phẩm yêu cầu kiểm tra không hợp lệ.');
  const productIds = productIdValues.map((productId) => {
    if (!Types.ObjectId.isValid(productId)) throw invalidCustomerProductsInput('Sản phẩm không hợp lệ.');
    return new Types.ObjectId(productId);
  });
  const savedRows = await WishlistItem.find({
    customerId: new Types.ObjectId(customerIdValue),
    productId: { $in: productIds },
  })
    .select('productId')
    .lean()
    .exec();
  const savedIds = new Set(savedRows.map((row) => String(row.productId)));
  return {
    items: productIds.map((productId) => ({
      productId: productId.toHexString(),
      saved: savedIds.has(productId.toHexString()),
    })),
  };
}
