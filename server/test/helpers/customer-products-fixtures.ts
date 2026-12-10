import { randomUUID } from 'node:crypto';
import { createCategory } from '../../src/catalog/catalog-service.js';
import Category from '../../src/models/Category.js';
import CustomerRecentlyViewed from '../../src/models/CustomerRecentlyViewed.js';
import Product from '../../src/models/Product.js';
import RecentlyViewedMergeAttempt from '../../src/models/RecentlyViewedMergeAttempt.js';
import User from '../../src/models/User.js';
import WishlistItem from '../../src/models/WishlistItem.js';
import {
  catalogApiRequest,
  createCatalogUser,
  loginCatalogUser,
  type CatalogTestSession,
} from './catalog-api.js';

export interface CustomerProductsFixture {
  admin: CatalogTestSession;
  customers: [CatalogTestSession, CatalogTestSession];
  customerIds: [string, string];
  staff: CatalogTestSession;
  categoryId: string;
  categoryIds: { activeRoot: string; active: string; hiddenRoot: string; hidden: string };
  userIds: string[];
  productIds: { active: string; discontinued: string; hidden: string };
}

/** Creates isolated identities and catalog fixtures inside the guarded catalog test database. */
export async function createCustomerProductsFixture(): Promise<CustomerProductsFixture> {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const [adminUser, firstCustomer, secondCustomer, staffUser] = await Promise.all([
    createCatalogUser('ADMIN', `cp-admin-${suffix}@example.test`),
    createCatalogUser('CUSTOMER', `cp-customer-a-${suffix}@example.test`),
    createCatalogUser('CUSTOMER', `cp-customer-b-${suffix}@example.test`),
    createCatalogUser('STAFF', `cp-staff-${suffix}@example.test`),
  ]);
  const [admin, customerA, customerB, staff] = await Promise.all([
    loginCatalogUser(adminUser.email),
    loginCatalogUser(firstCustomer.email),
    loginCatalogUser(secondCustomer.email),
    loginCatalogUser(staffUser.email),
  ]);
  const [activeRoot, hiddenRoot] = await Promise.all([
    createCategory({ name: `Customer products ${suffix}` }),
    createCategory({ name: `Hidden customer products ${suffix}` }),
  ]);
  const [activeCategory, hiddenCategory] = await Promise.all([
    createCategory({ name: `Customer products leaf ${suffix}`, parentId: activeRoot.id }),
    createCategory({ name: `Hidden customer products leaf ${suffix}`, parentId: hiddenRoot.id }),
  ]);
  const productIds: CustomerProductsFixture['productIds'] = { active: '', discontinued: '', hidden: '' };

  for (const [key, categoryId, businessStatus] of [
    ['active', activeCategory.id, 'ACTIVE'],
    ['discontinued', activeCategory.id, 'DISCONTINUED'],
    ['hidden', hiddenCategory.id, 'ACTIVE'],
  ] as const) {
    const result = await catalogApiRequest(
      '/api/admin/catalog/products',
      'POST',
      {
        name: `${key} product ${suffix}`,
        productCode: `CP-${key}-${suffix}`,
        slug: `cp-${key}-${suffix}`,
        categoryId,
        businessStatus,
        description: `Test fixture ${key}`,
        images: [],
      },
      admin,
    );
    if (!result.ok) throw new Error(`Could not create ${key} customer-products fixture: ${result.status}`);
    const body = (await result.json()) as { product: { id: string } };
    productIds[key] = body.product.id;
  }
  await Category.updateOne({ _id: hiddenRoot.id }, { $set: { isActive: false } });
  return {
    admin,
    customers: [customerA, customerB],
    customerIds: [String(firstCustomer._id), String(secondCustomer._id)],
    staff,
    categoryId: activeCategory.id,
    categoryIds: {
      activeRoot: activeRoot.id,
      active: activeCategory.id,
      hiddenRoot: hiddenRoot.id,
      hidden: hiddenCategory.id,
    },
    userIds: [
      String(adminUser._id),
      String(firstCustomer._id),
      String(secondCustomer._id),
      String(staffUser._id),
    ],
    productIds,
  };
}

export async function cleanupCustomerProductsFixture(fixture: CustomerProductsFixture): Promise<void> {
  const customerIds = fixture.customerIds;
  const productIds = Object.values(fixture.productIds).filter(Boolean);
  await Promise.all([
    WishlistItem.deleteMany({
      $or: [{ customerId: { $in: customerIds } }, { productId: { $in: productIds } }],
    }).exec(),
    CustomerRecentlyViewed.deleteMany({ customerId: { $in: customerIds } }).exec(),
    RecentlyViewedMergeAttempt.deleteMany({ customerId: { $in: customerIds } }).exec(),
    Product.deleteMany({ _id: { $in: productIds } }).exec(),
    User.deleteMany({ _id: { $in: fixture.userIds } }).exec(),
  ]);
  await Category.deleteMany({ _id: { $in: Object.values(fixture.categoryIds) } }).exec();
}
