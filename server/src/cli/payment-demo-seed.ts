import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import Category from '../models/Category.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryReceipt from '../models/InventoryReceipt.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import Product from '../models/Product.js';
import RefundCase from '../models/RefundCase.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import User from '../models/User.js';
import { registerCustomer } from '../auth/account-service.js';
import { getCustomerCart, putCustomerCartItem } from '../cart/cart-service.js';
import { createCheckoutQuote } from '../checkout/quote-service.js';
import Variant from '../models/Variant.js';
import { initializeAuthIndexes } from '../auth/readiness.js';
import { createCategory, createProduct, createVariant } from '../catalog/catalog-service.js';
import { normalizeVariantAttributeMaps } from '../catalog/variant-attributes.js';
import { initializeCatalogReadiness } from '../catalog/readiness.js';
import { createOpeningBalance, postOpeningBalance } from '../inventory/inventory-service.js';
import { initializeInventoryReadinessForDemoSeed } from '../inventory/readiness.js';
import { initializeCartReadiness } from '../cart/readiness.js';
import { assertOrderTransactionReady, initializeOrderReadiness } from '../orders/readiness.js';
import { advanceShippingConfigFence } from '../shipping/shipping-fence.js';
import { initializeShippingReadiness } from '../shipping/readiness.js';
import { createOrderWithPaymentIntent } from '../payments/payment-intent-service.js';
import { executeLocalPaymentSimulatorAction } from '../payments/local-payment-simulator-service.js';
import { getLocalSimulatorCapability, resolvePlacementReadiness } from '../payments/payment-capabilities.js';
import {
  MongoPaymentAttemptStore,
  handoffPaymentAttempt,
} from '../payments/payment-orchestration-service.js';
import { getConfiguredPaymentProvider } from '../payments/payment-provider.js';
import { cancelCustomerOrder } from '../orders/order-expiry-service.js';
import { transitionAdminOrder } from '../orders/order-admin-service.js';
import {
  DECISION_19_PROVINCE_CATALOGUE,
  downloadDecision19ProvinceCataloguePdf,
  importDecision19ProvinceCataloguePdf,
} from '../shipping/locality-import.js';
import {
  resolvePaymentDemoSeedRecordAction,
  resolvePaymentDemoSeedTarget,
} from './payment-demo-seed-guard.js';

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const credentialsDirectory = resolve(serverDirectory, '.demo-seed');
const customerCredentialsPath = resolve(credentialsDirectory, 'payment-demo-customer-credentials.local.json');
const DEMO_SEED_KEY = 'payment-simulator-v1';
const CATEGORY_NAME = 'Nội thất thanh toán mô phỏng (Demo)';
const PRODUCT_CODE = 'DEMO-PAYMENT-SIM-001';
const PRODUCT_SLUG = 'demo-thanh-toan-mo-phong-sofa';
const PRODUCT_NAME = 'Sofa mẫu cho thanh toán mô phỏng (Demo)';
const SKU = 'DEMO-PAYMENT-SIM-001-V1';
const GROUP_CODE = 'demo-payment-simulator';
const GROUP_NAME = 'Nhóm vận chuyển mẫu (Demo)';
const PRODUCT_PRICE_VND = 1_900_000n;
const OPENING_QUANTITY = 10n;
const GROUP_SURCHARGE_VND = 5_000n;
const LOCALITY_BASE_FEE_VND = 35_000n;
const OPENING_NOTE = `[payment-demo:${DEMO_SEED_KEY}] Tồn đầu kỳ mẫu demo, không dùng cho kinh doanh.`;
const DEMO_DESCRIPTION =
  'Dữ liệu mẫu chỉ phục vụ demo thanh toán; sản phẩm, giá và phí này chưa được duyệt kinh doanh.';
const DEMO_CUSTOMER_EMAIL = 'demo-customer@furniture.local';
const DEMO_CUSTOMER_NAME = 'Khách demo nội thất';
const ORDER_FIXTURE_PREFIX = 'payment-demo-admin-ux-v1-';
const REFUND_DEMO_NOTE = 'Hồ sơ và sổ hoàn mô phỏng; không xác nhận chuyển tiền thật.';

interface DemoCustomerCredentials {
  schemaVersion: 1;
  databaseName: 'furniture_payment_demo';
  email: string;
  displayName: string;
  password: string;
}

async function assertWritableDemoPrimary(databaseName: string): Promise<void> {
  const connection = mongoose.connection;
  if (connection.readyState !== 1 || connection.name !== databaseName || !connection.db) {
    throw new Error('MongoDB chưa kết nối đúng cơ sở dữ liệu demo; dừng seed.');
  }
  const hello = await connection.db.admin().command({ hello: 1 });
  if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true) {
    throw new Error('Cơ sở dữ liệu demo phải là primary trên replica set rs0.');
  }
  const status = await connection.db.admin().command({ replSetGetStatus: 1 });
  const self = (
    status.members as Array<{ self?: boolean; stateStr?: string; health?: number }> | undefined
  )?.find((member) => member.self === true);
  if (status.set !== 'rs0' || self?.stateStr !== 'PRIMARY' || self.health !== 1) {
    throw new Error('Không xác minh được primary khỏe mạnh của cơ sở dữ liệu demo.');
  }
}

async function initializeSeedReadiness(): Promise<void> {
  const [authReady, catalog, inventory, cart, order, shipping] = await Promise.all([
    initializeAuthIndexes(),
    initializeCatalogReadiness(),
    initializeInventoryReadinessForDemoSeed(),
    initializeCartReadiness(),
    initializeOrderReadiness(),
    initializeShippingReadiness(),
  ]);
  if (
    !authReady ||
    !catalog.indexesReady ||
    !catalog.transactionsSupported ||
    !inventory.indexesReady ||
    !inventory.transactionsSupported ||
    !cart.indexesReady ||
    !cart.transactionsSupported ||
    !order.indexesReady ||
    !order.transactionsSupported ||
    !shipping.indexesReady
  ) {
    throw new Error('Một hoặc nhiều chức năng chưa sẵn sàng cho seed demo; chưa ghi dữ liệu mẫu.');
  }
  assertOrderTransactionReady(order);
}

async function ensureOfficialCatalogue(adminId: Types.ObjectId): Promise<void> {
  let current = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).exec();
  if (!current) {
    const source = await downloadDecision19ProvinceCataloguePdf();
    await importDecision19ProvinceCataloguePdf(source.bytes, String(adminId), {
      downloadedAt: source.downloadedAt,
    });
    current = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).exec();
  }
  if (
    !current ||
    current.sourceUrl !== DECISION_19_PROVINCE_CATALOGUE.sourceUrl ||
    current.sourcePublisher !== DECISION_19_PROVINCE_CATALOGUE.sourcePublisher ||
    current.sourceDocumentId !== DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId ||
    current.sourceVersion !== DECISION_19_PROVINCE_CATALOGUE.sourceVersion
  ) {
    throw new Error('Cơ sở dữ liệu demo chưa có catalogue Decision 19 chính thức đã xác minh.');
  }
  const localityCount = await AdministrativeLocality.countDocuments({ catalogVersionId: current._id });
  if (localityCount !== DECISION_19_PROVINCE_CATALOGUE.expectedProvinceCount) {
    throw new Error('Catalogue tỉnh/thành trong cơ sở dữ liệu demo không đủ bản ghi chính thức.');
  }
}

async function ensureCategory(): Promise<Types.ObjectId> {
  const expected = { name: CATEGORY_NAME, parentId: null, isActive: true };
  let category = await Category.findOne({ name: CATEGORY_NAME }).exec();
  if (category) {
    resolvePaymentDemoSeedRecordAction(
      {
        name: category.name,
        parentId: category.parentId ? String(category.parentId) : null,
        isActive: category.isActive,
      },
      expected,
    );
    return category._id;
  }
  const created = await createCategory({ name: CATEGORY_NAME });
  category = await Category.findById(created.id).exec();
  if (!category) throw new Error('Không thể tải danh mục demo vừa tạo.');
  return category._id;
}

async function ensureShippingGroup(adminId: Types.ObjectId): Promise<Types.ObjectId> {
  const expected = {
    code: GROUP_CODE,
    name: GROUP_NAME,
    description: DEMO_DESCRIPTION,
    perUnitSurchargeVnd: GROUP_SURCHARGE_VND.toString(),
    isActive: true,
    demoOnly: true,
  };
  let group = await ShippingGroup.findOne({ code: GROUP_CODE }).exec();
  if (group) {
    resolvePaymentDemoSeedRecordAction(
      {
        code: group.code,
        name: group.name,
        description: group.description,
        perUnitSurchargeVnd: String(group.perUnitSurchargeVnd),
        isActive: group.isActive,
        demoOnly: group.demoOnly,
      },
      expected,
    );
    return group._id;
  }
  const groupId = new Types.ObjectId();
  await mongoose.connection.transaction(async (session) => {
    await ShippingGroup.create(
      [
        {
          _id: groupId,
          ...expected,
          perUnitSurchargeVnd: GROUP_SURCHARGE_VND,
          revision: 0,
          createdBy: adminId,
          updatedBy: adminId,
        },
      ],
      { session },
    );
    await advanceShippingConfigFence(`shipping-group:${groupId}`, session);
  });
  group = await ShippingGroup.findById(groupId).exec();
  if (!group) throw new Error('Không thể tải nhóm vận chuyển demo vừa tạo.');
  return group._id;
}

async function ensureProduct(categoryId: Types.ObjectId): Promise<Types.ObjectId> {
  const expected = {
    productCode: PRODUCT_CODE,
    slug: PRODUCT_SLUG,
    categoryId: String(categoryId),
    name: PRODUCT_NAME,
    description: DEMO_DESCRIPTION,
    images: [],
    businessStatus: 'ACTIVE',
  };
  let product = await Product.findOne({ productCode: PRODUCT_CODE }).exec();
  if (product) {
    resolvePaymentDemoSeedRecordAction(
      {
        productCode: product.productCode,
        slug: product.slug,
        categoryId: String(product.categoryId),
        name: product.name,
        description: product.description,
        images: product.images.map((image) => ({ url: image.url, altText: image.altText })),
        businessStatus: product.businessStatus,
      },
      expected,
    );
    return product._id;
  }
  const created = await createProduct({ ...expected, categoryId: String(categoryId) });
  product = await Product.findById(created.id).exec();
  if (!product) throw new Error('Không thể tải sản phẩm demo vừa tạo.');
  return product._id;
}

async function ensureVariant(productId: Types.ObjectId, groupId: Types.ObjectId): Promise<Types.ObjectId> {
  // Catalog stores stable normalized attribute keys; compare the persisted shape,
  // not the legacy labels supplied to createVariant on the first seed run.
  const normalized = normalizeVariantAttributeMaps({ 'Chất liệu': 'Mẫu demo', 'Màu sắc': 'Nâu sáng' });
  const expected = {
    productId: String(productId),
    sku: SKU,
    attributes: normalized.attributes,
    shippingGroupId: String(groupId),
    priceVnd: PRODUCT_PRICE_VND.toString(),
    isActive: true,
  };
  let variant = await Variant.findOne({ sku: SKU }).exec();
  if (variant) {
    resolvePaymentDemoSeedRecordAction(
      {
        productId: String(variant.productId),
        sku: variant.sku,
        attributes: Object.fromEntries(variant.attributes),
        shippingGroupId: variant.shippingGroupId ? String(variant.shippingGroupId) : null,
        priceVnd: String(variant.priceVnd),
        isActive: variant.isActive,
      },
      expected,
    );
    return variant._id;
  }
  const created = await createVariant(String(productId), {
    sku: SKU,
    attributes: expected.attributes,
    shippingGroupId: String(groupId),
    priceVnd: PRODUCT_PRICE_VND.toString(),
    isActive: true,
  });
  variant = await Variant.findById(created.id).exec();
  if (!variant) throw new Error('Không thể tải SKU demo vừa tạo.');
  return variant._id;
}

async function ensureRate(localityId: Types.ObjectId, adminId: Types.ObjectId): Promise<void> {
  const expected = {
    localityId: String(localityId),
    baseFeeVnd: LOCALITY_BASE_FEE_VND.toString(),
    isServed: true,
    demoOnly: true,
  };
  let rate = await ShippingRate.findOne({ localityId }).exec();
  if (rate) {
    resolvePaymentDemoSeedRecordAction(
      {
        localityId: String(rate.localityId),
        baseFeeVnd: String(rate.baseFeeVnd),
        isServed: rate.isServed,
        demoOnly: rate.demoOnly,
      },
      expected,
    );
    return;
  }
  await mongoose.connection.transaction(async (session) => {
    const current = await LocalityCatalogVersion.findOne({ status: 'CURRENT' })
      .select('_id')
      .session(session)
      .lean()
      .exec();
    if (
      !current ||
      String(current._id) !==
        String(
          (await AdministrativeLocality.findById(localityId).session(session).lean().exec())
            ?.catalogVersionId,
        )
    ) {
      throw new Error('Catalogue địa phương đã đổi trong lúc tạo rate demo.');
    }
    await ShippingRate.create(
      [
        {
          localityId,
          baseFeeVnd: LOCALITY_BASE_FEE_VND,
          isServed: true,
          demoOnly: true,
          revision: 0,
          createdBy: adminId,
          updatedBy: adminId,
        },
      ],
      { session },
    );
    await advanceShippingConfigFence(`locality-rate:${localityId}`, session);
  });
  rate = await ShippingRate.findOne({ localityId }).exec();
  if (!rate) throw new Error('Không thể tải phí nền demo vừa tạo.');
}

async function ensureOpeningStock(variantId: Types.ObjectId, adminId: Types.ObjectId): Promise<void> {
  const actor = { id: adminId, role: 'ADMIN' as const };
  const expectedBalance = await InventoryBalance.findOne({ variantId }).exec();
  if (!expectedBalance) throw new Error('SKU demo chưa có số dư kho khởi tạo.');
  let voucher = await InventoryReceipt.findOne({ kind: 'OPENING_BALANCE', note: OPENING_NOTE }).exec();
  if (voucher) {
    if (
      voucher.lines.length !== 1 ||
      String(voucher.lines[0]?.variantId) !== String(variantId) ||
      String(voucher.lines[0]?.quantity) !== OPENING_QUANTITY.toString()
    ) {
      throw new Error('Phiếu tồn đầu kỳ demo hiện có không khớp bộ dữ liệu đã duyệt.');
    }
    if (voucher.status === 'DRAFT') {
      await postOpeningBalance(String(voucher._id), actor);
      voucher = await InventoryReceipt.findById(voucher._id).exec();
    } else if (voucher.status !== 'POSTED')
      throw new Error('Phiếu tồn đầu kỳ demo đã bị hủy; không ghi phiếu thay thế.');
  } else if (
    expectedBalance.openingStatus === 'OPENING_PENDING' &&
    expectedBalance.onHand === 0n &&
    expectedBalance.reserved === 0n
  ) {
    const draft = await createOpeningBalance(
      {
        receivedAt: new Date().toISOString(),
        note: OPENING_NOTE,
        lines: [
          {
            variantId: String(variantId),
            quantity: OPENING_QUANTITY.toString(),
            countSource: 'Kiểm kê mẫu demo',
            note: DEMO_DESCRIPTION,
          },
        ],
      },
      actor,
    );
    await postOpeningBalance(draft.id, actor);
    voucher = await InventoryReceipt.findById(draft.id).exec();
  } else {
    throw new Error('Tồn SKU demo đã được khởi tạo nhưng không có phiếu seed khớp; không điều chỉnh số dư.');
  }

  const refreshed = await InventoryBalance.findOne({ variantId }).exec();
  if (
    !refreshed ||
    refreshed.openingStatus !== 'OPENING_RECORDED' ||
    refreshed.onHand > OPENING_QUANTITY ||
    refreshed.reserved < 0n ||
    refreshed.reserved > refreshed.onHand ||
    voucher?.status === 'DRAFT'
  ) {
    throw new Error('Số dư tồn demo sau seed không khớp hoặc vượt quá tồn đầu kỳ mẫu.');
  }
}

async function readDemoCustomerCredentials(): Promise<DemoCustomerCredentials | null> {
  try {
    const value = JSON.parse(
      await readFile(customerCredentialsPath, 'utf8'),
    ) as Partial<DemoCustomerCredentials>;
    if (
      value.schemaVersion !== 1 ||
      value.databaseName !== 'furniture_payment_demo' ||
      typeof value.email !== 'string' ||
      typeof value.displayName !== 'string' ||
      typeof value.password !== 'string'
    ) {
      throw new Error('Tệp credentials CUSTOMER demo hiện có không hợp lệ; không ghi đè.');
    }
    return value as DemoCustomerCredentials;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
      return null;
    throw error;
  }
}

async function ensureDemoCustomer(targetMode: 'LOCAL_DEMO' | 'TEST_ONLY'): Promise<string> {
  const existing = await User.findOne({ email: DEMO_CUSTOMER_EMAIL }).select('role isActive').lean().exec();
  if (existing) {
    if (existing.role !== 'CUSTOMER' || existing.isActive !== true) {
      throw new Error(
        'Tài khoản demo CUSTOMER đã tồn tại nhưng không ở trạng thái mong đợi; không sửa hoặc đặt lại mật khẩu.',
      );
    }
    return DEMO_CUSTOMER_EMAIL;
  }

  const savedCredentials = targetMode === 'LOCAL_DEMO' ? await readDemoCustomerCredentials() : null;
  const credentials: DemoCustomerCredentials = savedCredentials ?? {
    schemaVersion: 1,
    databaseName: 'furniture_payment_demo',
    email: DEMO_CUSTOMER_EMAIL,
    displayName: DEMO_CUSTOMER_NAME,
    password: randomBytes(32).toString('base64url'),
  };
  if (credentials.email !== DEMO_CUSTOMER_EMAIL)
    throw new Error('Credentials CUSTOMER demo không khớp tài khoản seed.');
  if (targetMode === 'LOCAL_DEMO' && !savedCredentials) {
    await mkdir(credentialsDirectory, { recursive: true });
    await writeFile(customerCredentialsPath, `${JSON.stringify(credentials, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });
  }
  await registerCustomer({
    email: credentials.email,
    displayName: credentials.displayName,
    password: credentials.password,
  });
  return DEMO_CUSTOMER_EMAIL;
}

const orderFixtureDefinitions = [
  { suffix: 'pending', kind: 'PENDING' as const },
  { suffix: 'processing', kind: 'PROCESSING' as const },
  { suffix: 'late-pending-refund', kind: 'LATE_PENDING' as const },
  { suffix: 'late-partial-refund', kind: 'LATE_PARTIAL' as const },
  { suffix: 'late-full-refund', kind: 'LATE_FULL' as const },
];

async function createFixtureOrder(input: {
  customerId: string;
  variantId: Types.ObjectId;
  localityId: Types.ObjectId;
  idempotencyKey: string;
  recipientName: string;
}) {
  const cartResult = await getCustomerCart(input.customerId);
  const cart = cartResult.dto;
  await putCustomerCartItem(input.customerId, {
    expectedOwner: 'CUSTOMER',
    expectedCartId: cart.cartId,
    expectedVersion: cart.version,
    variantId: String(input.variantId),
    quantity: '1',
  });
  const refreshedCart = await getCustomerCart(input.customerId);
  const quoteRequest = {
    expectedCartId: refreshedCart.dto.cartId,
    expectedCartVersion: refreshedCart.dto.version,
    recipientName: input.recipientName,
    phone: '0900000000',
    streetAddress: 'Địa chỉ mẫu phục vụ demo',
    localityId: String(input.localityId),
  };
  const quote = await createCheckoutQuote(input.customerId, quoteRequest);
  const readiness = resolvePlacementReadiness(getLocalSimulatorCapability(), { ready: true });
  const intent = await createOrderWithPaymentIntent(
    input.customerId,
    quoteRequest,
    quote.quoteFingerprint,
    input.idempotencyKey,
    'LOCAL_SIMULATOR',
    { providerId: 'LOCAL_SIMULATOR', recheckPaymentCapability: async () => readiness },
  );
  if (intent.status !== 'CREATED')
    throw new Error(`Đơn demo ${input.idempotencyKey} đã tồn tại nhưng không khôi phục được fixture.`);
  const provider = getConfiguredPaymentProvider('LOCAL_SIMULATOR');
  if (!provider) throw new Error('LOCAL_SIMULATOR không sẵn sàng trong process seed đã được guard.');
  const handoff = await handoffPaymentAttempt({
    attemptId: intent.attemptId,
    now: new Date(),
    provider,
    store: new MongoPaymentAttemptStore(),
  });
  if (handoff.status !== 'HANDOFF_CREATED')
    throw new Error(`Không thể tạo handoff LOCAL_SIMULATOR cho ${input.idempotencyKey}.`);
  return intent;
}

async function ensureDemoOrderFixtures(input: {
  customerId: string;
  adminId: Types.ObjectId;
  variantId: Types.ObjectId;
  localityId: Types.ObjectId;
}): Promise<void> {
  for (const [index, definition] of orderFixtureDefinitions.entries()) {
    const idempotencyKey = `${ORDER_FIXTURE_PREFIX}${definition.suffix}`;
    let order = await Order.findOne({ customerId: input.customerId, idempotencyKey }).exec();
    if (!order) {
      const intent = await createFixtureOrder({
        customerId: input.customerId,
        variantId: input.variantId,
        localityId: input.localityId,
        idempotencyKey,
        recipientName: `${DEMO_CUSTOMER_NAME} ${index + 1}`,
      });
      order = await Order.findById(intent.order.id).exec();
    }
    if (
      !order ||
      order.simulationProviderId !== 'LOCAL_SIMULATOR' ||
      order.deadlinePolicyVersion !== '008_V1'
    ) {
      throw new Error(`Đơn demo ${idempotencyKey} không khớp fixture LOCAL_SIMULATOR; dừng seed.`);
    }

    const payment = await Payment.findOne({ orderId: order._id }).exec();
    let attempt = payment
      ? await PaymentAttempt.findOne({ paymentId: payment._id }).sort({ createdAt: 1 }).exec()
      : null;
    if (
      !payment ||
      !attempt ||
      payment.method !== 'LOCAL_SIMULATOR' ||
      payment.providerId !== 'LOCAL_SIMULATOR' ||
      payment.customerId.toString() !== input.customerId ||
      payment.orderId.toString() !== String(order._id) ||
      attempt.method !== 'LOCAL_SIMULATOR' ||
      attempt.providerId !== 'LOCAL_SIMULATOR' ||
      attempt.orderId.toString() !== String(order._id)
    ) {
      throw new Error(`Payment/attempt của ${idempotencyKey} không khớp; dừng seed.`);
    }
    if (attempt.status === 'READY_TO_SUBMIT' || attempt.status === 'SUBMITTING') {
      const provider = getConfiguredPaymentProvider('LOCAL_SIMULATOR');
      if (!provider) throw new Error('LOCAL_SIMULATOR không sẵn sàng trong process seed đã được guard.');
      const handoff = await handoffPaymentAttempt({
        attemptId: attempt.attemptId,
        now: new Date(),
        provider,
        store: new MongoPaymentAttemptStore(),
      });
      if (
        handoff.status !== 'HANDOFF_CREATED' &&
        handoff.status !== 'UNKNOWN' &&
        handoff.status !== 'REPLAY'
      ) {
        throw new Error(`Không thể khôi phục handoff LOCAL_SIMULATOR cho ${idempotencyKey}.`);
      }
      attempt = await PaymentAttempt.findById(attempt._id).exec();
      if (!attempt) throw new Error(`Không tải được attempt LOCAL_SIMULATOR của ${idempotencyKey}.`);
    }

    if (definition.kind === 'PENDING') {
      if (
        order.status !== 'PENDING_PAYMENT' ||
        !['PENDING', 'UNKNOWN'].includes(attempt.status) ||
        !['PENDING', 'UNPAID'].includes(payment.status)
      )
        throw new Error('Order/payment pending demo đã bị thay đổi; dừng seed.');
      if (
        attempt.status === 'PENDING' &&
        !(await PaymentEvent.exists({ orderId: order._id, providerEventId: `${idempotencyKey}:PENDING` }))
      ) {
        await executeLocalPaymentSimulatorAction({
          customerId: input.customerId,
          orderId: String(order._id),
          body: { scenario: 'PENDING', idempotencyKey },
          now: new Date(),
        });
      }
      continue;
    }

    if (definition.kind === 'PROCESSING') {
      if (order.status === 'PENDING_PAYMENT' && payment.status !== 'PAID') {
        await executeLocalPaymentSimulatorAction({
          customerId: input.customerId,
          orderId: String(order._id),
          body: { scenario: 'SUCCESS', idempotencyKey },
          now: new Date(),
        });
      }
      order = await Order.findById(order._id).exec();
      if (!order) throw new Error('Không tải được order demo sau receipt thành công.');
      if (order.status === 'CONFIRMED')
        await transitionAdminOrder(String(input.adminId), String(order._id), order.version, 'PROCESSING');
      else if (order.status !== 'PROCESSING')
        throw new Error('Order thanh toán thành công demo không ở trạng thái PROCESSING mong đợi.');
      const [settledPayment, settledAttempt] = await Promise.all([
        Payment.findById(payment._id).lean().exec(),
        PaymentAttempt.findById(attempt._id).lean().exec(),
      ]);
      if (
        !settledPayment ||
        settledPayment.status !== 'PAID' ||
        settledAttempt?.status !== 'SUCCEEDED_VERIFIED'
      ) {
        throw new Error('Payment/attempt paid demo đã bị thay đổi; dừng seed.');
      }
      continue;
    }

    if (order.status === 'PENDING_PAYMENT') {
      if (
        attempt.status === 'PENDING' &&
        !(await PaymentEvent.exists({ orderId: order._id, providerEventId: `${idempotencyKey}:PENDING` }))
      ) {
        await executeLocalPaymentSimulatorAction({
          customerId: input.customerId,
          orderId: String(order._id),
          body: { scenario: 'PENDING', idempotencyKey },
          now: new Date(),
        });
      }
      order = await Order.findById(order._id).exec();
      if (!order) throw new Error('Không tải được order demo trước khi hủy.');
      await cancelCustomerOrder(input.customerId, String(order._id), order.version, new Date());
    }
    order = await Order.findById(order._id).exec();
    if (!order || order.status !== 'CANCELLED')
      throw new Error('Order demo khoản đến muộn phải vẫn ở CANCELLED.');
    if (payment.status !== 'PENDING' || !['PENDING', 'UNKNOWN'].includes(attempt.status)) {
      throw new Error('Payment/attempt của order đã hủy demo bị thay đổi; dừng seed.');
    }
    if (!(await PaymentEvent.exists({ orderId: order._id, eventKind: 'VERIFIED_RECEIPT' }))) {
      await executeLocalPaymentSimulatorAction({
        customerId: input.customerId,
        orderId: String(order._id),
        body: { scenario: 'LATE_RECEIPT', idempotencyKey },
        now: new Date(),
      });
    }
    const receipt = await PaymentEvent.findOne({ orderId: order._id, eventKind: 'VERIFIED_RECEIPT' }).exec();
    if (!receipt || receipt.claimState !== 'RECONCILIATION' || receipt.reasonCode !== 'ORDER_TERMINAL') {
      throw new Error('Receipt đến muộn demo phải nằm trong đối soát ORDER_TERMINAL.');
    }
    await ensureDemoRefundFixture({ order, payment, receipt, adminId: input.adminId, kind: definition.kind });
  }
}

async function ensureDemoRefundFixture(input: {
  order: InstanceType<typeof Order>;
  payment: InstanceType<typeof Payment>;
  receipt: InstanceType<typeof PaymentEvent>;
  adminId: Types.ObjectId;
  kind: 'LATE_PENDING' | 'LATE_PARTIAL' | 'LATE_FULL';
}): Promise<void> {
  const target = 25_000n;
  const refunded = input.kind === 'LATE_PENDING' ? 0n : input.kind === 'LATE_PARTIAL' ? 10_000n : target;
  const status =
    input.kind === 'LATE_PENDING'
      ? 'PENDING_REVIEW'
      : input.kind === 'LATE_PARTIAL'
        ? 'PARTIALLY_REFUNDED'
        : 'REFUNDED';
  let refundCase = await RefundCase.findOne({ orderId: input.order._id, demoOnly: true }).exec();
  if (refundCase) {
    if (
      refundCase.paymentId.toString() !== input.payment._id.toString() ||
      refundCase.receiptEventIds.length !== 1 ||
      refundCase.receiptEventIds[0]?.toString() !== input.receipt._id.toString() ||
      refundCase.targetAmountVnd !== target ||
      refundCase.amountRefundedVnd !== refunded ||
      refundCase.status !== status ||
      refundCase.notes !== REFUND_DEMO_NOTE
    ) {
      throw new Error('Hồ sơ hoàn demo đã tồn tại nhưng không khớp fixture; không ghi đè.');
    }
    const transferEvents = await PaymentEvent.find({
      refundCaseId: refundCase._id,
      demoOnly: true,
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
    })
      .lean()
      .exec();
    if (
      transferEvents.length !== (refunded > 0n ? 1 : 0) ||
      (refunded > 0n &&
        (!refundCase.eventIds.some((id) => String(id) === String(transferEvents[0]?._id)) ||
          transferEvents[0]?.provider !== 'LOCAL_SIMULATOR' ||
          transferEvents[0]?.source !== 'LOCAL_SIMULATOR_DEMO_SEED' ||
          String(transferEvents[0]?.amountVnd) !== refunded.toString() ||
          transferEvents[0]?.idempotencyKey !== `demo-only:${input.kind}`))
    ) {
      throw new Error('Sổ hoàn demo hiện có không khớp hồ sơ; dừng seed.');
    }
    return;
  }
  const refundCaseId = new Types.ObjectId();
  const transferEventId = refunded > 0n ? new Types.ObjectId() : null;
  const now = new Date();
  await mongoose.connection.transaction(async (session) => {
    await RefundCase.create(
      [
        {
          _id: refundCaseId,
          orderId: input.order._id,
          paymentId: input.payment._id,
          receiptEventIds: [input.receipt._id],
          reconciliationId: null,
          demoOnly: true,
          targetAmountVnd: target,
          amountRefundedVnd: refunded,
          reason: 'PAYMENT_AFTER_CANCELLATION',
          status,
          createdBy: input.adminId,
          resolvedBy: refunded > 0n ? input.adminId : null,
          refundConfirmedBy: status === 'REFUNDED' ? input.adminId : null,
          refundedAt: status === 'REFUNDED' ? now : null,
          eventIds: transferEventId ? [transferEventId] : [],
          notes: REFUND_DEMO_NOTE,
          version: refunded > 0n ? 1 : 0,
        },
      ],
      { session, ordered: true },
    );
    if (transferEventId) {
      await PaymentEvent.create(
        [
          {
            _id: transferEventId,
            eventKind: 'REFUND_TRANSFER_CONFIRMED',
            provider: 'LOCAL_SIMULATOR',
            providerAccountScope: 'LOCAL_SIMULATOR',
            refundCaseId,
            orderId: input.order._id,
            paymentId: input.payment._id,
            source: 'LOCAL_SIMULATOR_DEMO_SEED',
            bankReference: `DEMO_ONLY:${input.kind}`,
            amountVnd: refunded,
            currency: 'VND',
            observedAt: now,
            verifiedAt: now,
            processedAt: now,
            actorId: input.adminId,
            processingStatus: 'PROCESSED',
            attemptCount: 0,
            claimState: 'UNCLAIMED',
            reasonCode: 'DEMO_ONLY_NOT_ACTUAL_TRANSFER',
            idempotencyKey: `demo-only:${input.kind}`,
            demoOnly: true,
          },
        ],
        { session, ordered: true },
      );
    }
  });
  refundCase = await RefundCase.findById(refundCaseId).exec();
  if (!refundCase) throw new Error('Không thể xác minh hồ sơ hoàn demo vừa tạo.');
}

async function main(): Promise<void> {
  dotenv.config({ path: resolve(serverDirectory, '.env') });
  const target = resolvePaymentDemoSeedTarget({
    explicitUri: process.env.PAYMENT_DEMO_MONGODB_URI,
    applicationMongoUri: process.env.MONGODB_URI,
    nodeEnv: process.env.NODE_ENV ?? 'development',
    args: process.argv.slice(2),
    authTestDatabase: process.env.AUTH_TEST_DATABASE,
  });
  const adminIdValue = process.env.PAYMENT_DEMO_ADMIN_ID?.trim();
  if (adminIdValue && !Types.ObjectId.isValid(adminIdValue))
    throw new Error('PAYMENT_DEMO_ADMIN_ID is invalid.');

  try {
    await mongoose.connect(target.uri);
    await assertWritableDemoPrimary(target.databaseName);
    await initializeSeedReadiness();
    const adminFilter = adminIdValue
      ? { _id: new Types.ObjectId(adminIdValue), role: 'ADMIN', isActive: true }
      : { role: 'ADMIN', isActive: true, isInitialAdmin: true };
    const adminMatches = await User.find(adminFilter).select('_id').limit(2).lean().exec();
    if (adminMatches.length !== 1) {
      throw new Error(
        'The guarded demo database must contain exactly one selected active ADMIN; bootstrap it in that database first.',
      );
    }
    const adminId = adminMatches[0]!._id;

    await ensureOfficialCatalogue(adminId);
    const locality = await AdministrativeLocality.findOne().sort({ name: 1, sourceLocalityCode: 1 }).exec();
    if (!locality) throw new Error('Official locality catalogue has no locality rows.');
    const groupId = await ensureShippingGroup(adminId);
    await ensureRate(locality._id, adminId);
    const categoryId = await ensureCategory();
    const productId = await ensureProduct(categoryId);
    const variantId = await ensureVariant(productId, groupId);
    await ensureOpeningStock(variantId, adminId);
    const demoCustomerEmail = await ensureDemoCustomer(target.mode);
    const demoCustomerCredentials = target.mode === 'LOCAL_DEMO' ? await readDemoCustomerCredentials() : null;
    const customer = await User.findOne({ email: demoCustomerEmail, role: 'CUSTOMER', isActive: true })
      .select('_id')
      .lean()
      .exec();
    if (!customer) throw new Error('Không tìm thấy CUSTOMER demo sau khi chuẩn bị tài khoản.');
    await ensureDemoOrderFixtures({
      customerId: String(customer._id),
      adminId,
      variantId,
      localityId: locality._id,
    });
    const fixtures = await Order.countDocuments({
      customerId: customer._id,
      idempotencyKey: new RegExp(`^${ORDER_FIXTURE_PREFIX}`),
    });
    console.log(
      JSON.stringify({
        outcome: 'seeded-or-verified',
        database: target.databaseName,
        mode: target.mode,
        catalogueSourceDocument: DECISION_19_PROVINCE_CATALOGUE.sourceDocumentId,
        locality: locality.name,
        productCode: PRODUCT_CODE,
        sku: SKU,
        demoOnly: true,
        demoCustomerEmail,
        orderFixtures: fixtures,
        ...(demoCustomerCredentials
          ? { customerCredentialsPath: 'server/.demo-seed/payment-demo-customer-credentials.local.json' }
          : {}),
      }),
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Payment demo seed failed.');
  process.exitCode = 1;
});
