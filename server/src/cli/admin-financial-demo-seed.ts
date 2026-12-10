import { createHash, randomBytes } from 'node:crypto';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import Category from '../models/Category.js';
import InventoryBalance from '../models/InventoryBalance.js';
import InventoryMovement from '../models/InventoryMovement.js';
import InventoryReservation from '../models/InventoryReservation.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import PaymentEvent from '../models/PaymentEvent.js';
import Product from '../models/Product.js';
import RefundCase from '../models/RefundCase.js';
import User from '../models/User.js';
import Variant from '../models/Variant.js';
import { initializeAuthIndexes } from '../auth/readiness.js';
import { hashPassword } from '../auth/password.js';
import { initializeCatalogReadiness } from '../catalog/readiness.js';
import { assertOrderTransactionReady, initializeOrderReadiness } from '../orders/readiness.js';
import { resolveAdminFinancialSeedTarget } from './admin-financial-demo-seed-guard.js';

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: resolve(serverDirectory, '.env') });

const SEED_KEY = 'admin-financial-demo-v1';
const CUSTOMER_EMAIL = 'admin-financial-sample-customer@furniture.local';
const CUSTOMER_NAME = 'Khách hàng mẫu — Dữ liệu mẫu';
const CATEGORY_NAME = 'Danh mục mẫu tài chính quản trị';
const PRODUCT_CODE = 'DEMO-ADMIN-FINANCIAL-001';
const PRODUCT_SLUG = 'demo-admin-financial-sample-product';
const PRODUCT_NAME = 'Sản phẩm mẫu cho bảng tài chính quản trị';
const PRODUCT_DESCRIPTION = 'Dữ liệu mẫu nội bộ, đã ngừng kinh doanh; không dùng để đặt hàng.';
const SKU = 'DEMO-ADMIN-FINANCIAL-001-V1';
const SAMPLE_UNIT_PRICE = 1_900_000n;
const SAMPLE_BASE_FEE = 35_000n;
const SAMPLE_GROUP_FEE = 5_000n;
const AMOUNT_DUE = SAMPLE_UNIT_PRICE + SAMPLE_BASE_FEE + SAMPLE_GROUP_FEE;
const PARTIAL_REFUND = AMOUNT_DUE / 2n;
const REFUND_NOTE = 'Dữ liệu mẫu mô phỏng, không xác nhận đã chuyển tiền thật.';

type ScenarioKind = 'PENDING' | 'PAID' | 'LATE_PENDING' | 'LATE_PARTIAL' | 'LATE_FULL';
interface Scenario {
  suffix: string;
  orderCode: string;
  kind: ScenarioKind;
}

const SCENARIOS: Scenario[] = [
  { suffix: 'pending', orderCode: 'DEMO-ADMIN-PENDING-01', kind: 'PENDING' },
  { suffix: 'paid', orderCode: 'DEMO-ADMIN-PAID-01', kind: 'PAID' },
  { suffix: 'late-pending', orderCode: 'DEMO-ADMIN-LATE-PENDING-01', kind: 'LATE_PENDING' },
  { suffix: 'late-partial', orderCode: 'DEMO-ADMIN-LATE-PARTIAL-01', kind: 'LATE_PARTIAL' },
  { suffix: 'late-full', orderCode: 'DEMO-ADMIN-LATE-FULL-01', kind: 'LATE_FULL' },
];

function stableId(value: string): Types.ObjectId {
  const hex = createHash('sha256').update(`${SEED_KEY}:${value}`).digest('hex').slice(0, 24);
  return new Types.ObjectId(hex);
}

function assertLocalPrimary(databaseName: string): Promise<void> {
  return (async () => {
    const connection = mongoose.connection;
    if (connection.readyState !== 1 || connection.name !== databaseName || !connection.db) {
      throw new Error('MongoDB chưa kết nối đúng database đã xác minh; dừng seed.');
    }
    const hello = await connection.db.admin().command({ hello: 1 });
    if (hello.setName !== 'rs0' || hello.isWritablePrimary !== true) {
      throw new Error('Seed yêu cầu writable primary trên replica set rs0.');
    }
    const status = await connection.db.admin().command({ replSetGetStatus: 1 });
    const self = (
      status.members as Array<{ self?: boolean; stateStr?: string; health?: number }> | undefined
    )?.find((member) => member.self === true);
    if (status.set !== 'rs0' || self?.stateStr !== 'PRIMARY' || self.health !== 1) {
      throw new Error('Không xác minh được primary rs0 khỏe mạnh.');
    }
  })();
}

async function selectAdmin(): Promise<Types.ObjectId> {
  const explicitId = process.env.ADMIN_FINANCIAL_DEMO_SEED_ADMIN_ID?.trim();
  if (explicitId && !Types.ObjectId.isValid(explicitId))
    throw new Error('ADMIN_FINANCIAL_DEMO_SEED_ADMIN_ID không hợp lệ.');
  const query = explicitId
    ? { _id: new Types.ObjectId(explicitId), role: 'ADMIN', isActive: true }
    : { role: 'ADMIN', isActive: true, isInitialAdmin: true };
  const matches = await User.find(query).select('_id').limit(2).lean().exec();
  if (matches.length !== 1)
    throw new Error('Database phải có đúng một ADMIN đang hoạt động được chọn trước khi seed.');
  return matches[0]!._id;
}

interface CatalogRefs {
  customerId: Types.ObjectId;
  categoryId: Types.ObjectId;
  productId: Types.ObjectId;
  variantId: Types.ObjectId;
  localityId: Types.ObjectId;
  catalogVersionId: Types.ObjectId;
  localityCode: string;
  localityName: string;
}

async function currentLocality(): Promise<{
  localityId: Types.ObjectId;
  catalogVersionId: Types.ObjectId;
  code: string;
  name: string;
}> {
  const current = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).select('_id').lean().exec();
  if (!current) throw new Error('Không có catalogue tỉnh/thành hiện hành; không thể tạo snapshot order mẫu.');
  const locality = await AdministrativeLocality.findOne({ catalogVersionId: current._id })
    .sort({ name: 1, sourceLocalityCode: 1 })
    .lean()
    .exec();
  if (!locality) throw new Error('Catalogue hiện hành không có locality; không thể tạo snapshot order mẫu.');
  return {
    localityId: locality._id,
    catalogVersionId: current._id,
    code: locality.sourceLocalityCode,
    name: locality.name,
  };
}

async function verifyCatalogRecords(): Promise<{
  customerId: Types.ObjectId;
  categoryId: Types.ObjectId;
  productId: Types.ObjectId;
  variantId: Types.ObjectId;
}> {
  const customerId = stableId('customer');
  const categoryId = stableId('category');
  const productId = stableId('product');
  const variantId = stableId('variant');
  const [
    customerById,
    customerByEmail,
    categoryById,
    categoryByName,
    productById,
    productByCode,
    variantById,
    variantBySku,
  ] = await Promise.all([
    User.findById(customerId).select('_id email displayName role isActive').lean().exec(),
    User.findOne({ email: CUSTOMER_EMAIL }).select('_id email displayName role isActive').lean().exec(),
    Category.findById(categoryId).select('_id name parentId isActive').lean().exec(),
    Category.findOne({ name: CATEGORY_NAME }).select('_id name parentId isActive').lean().exec(),
    Product.findById(productId)
      .select('_id productCode slug categoryId name description businessStatus')
      .lean()
      .exec(),
    Product.findOne({ productCode: PRODUCT_CODE })
      .select('_id productCode slug categoryId name description businessStatus')
      .lean()
      .exec(),
    Variant.findById(variantId).select('_id productId sku priceVnd isActive shippingGroupId').lean().exec(),
    Variant.findOne({ sku: SKU }).select('_id productId sku priceVnd isActive shippingGroupId').lean().exec(),
  ]);
  if (customerById && customerByEmail && String(customerById._id) !== String(customerByEmail._id)) {
    throw new Error('Email tài khoản mẫu đã bị một tài khoản khác sử dụng; dừng seed.');
  }
  const customer = customerById ?? customerByEmail;
  if (
    customer &&
    (String(customer._id) !== String(customerId) ||
      customer.displayName !== CUSTOMER_NAME ||
      customer.role !== 'CUSTOMER' ||
      customer.isActive !== true)
  ) {
    throw new Error('Tài khoản mẫu hiện có không khớp; không sửa hoặc đặt lại tài khoản.');
  }
  if (categoryById && categoryByName && String(categoryById._id) !== String(categoryByName._id)) {
    throw new Error('Tên danh mục mẫu đã được dùng bởi record khác; dừng seed.');
  }
  const category = categoryById ?? categoryByName;
  if (
    category &&
    (String(category._id) !== String(categoryId) ||
      category.name !== CATEGORY_NAME ||
      category.parentId ||
      category.isActive)
  ) {
    throw new Error('Danh mục mẫu hiện có không khớp; không sửa record.');
  }
  if (productById && productByCode && String(productById._id) !== String(productByCode._id)) {
    throw new Error('Mã sản phẩm mẫu đã được dùng bởi record khác; dừng seed.');
  }
  const product = productById ?? productByCode;
  if (
    product &&
    (String(product._id) !== String(productId) ||
      product.productCode !== PRODUCT_CODE ||
      product.slug !== PRODUCT_SLUG ||
      String(product.categoryId) !== String(categoryId) ||
      product.name !== PRODUCT_NAME ||
      product.description !== PRODUCT_DESCRIPTION ||
      product.businessStatus !== 'DISCONTINUED')
  ) {
    throw new Error('Sản phẩm mẫu hiện có không khớp; không sửa record.');
  }
  if (variantById && variantBySku && String(variantById._id) !== String(variantBySku._id)) {
    throw new Error('SKU mẫu đã được dùng bởi record khác; dừng seed.');
  }
  const variant = variantById ?? variantBySku;
  if (
    variant &&
    (String(variant._id) !== String(variantId) ||
      String(variant.productId) !== String(productId) ||
      variant.sku !== SKU ||
      String(variant.priceVnd) !== SAMPLE_UNIT_PRICE.toString() ||
      variant.isActive !== true ||
      variant.shippingGroupId)
  ) {
    throw new Error('SKU mẫu hiện có không khớp; không sửa record.');
  }
  const balance = await InventoryBalance.findOne({ variantId })
    .select('onHand reserved openingStatus')
    .lean()
    .exec();
  if (
    balance &&
    (balance.openingStatus !== 'OPENING_PENDING' ||
      String(balance.onHand) !== '0' ||
      String(balance.reserved) !== '0' ||
      (await InventoryMovement.exists({ variantId })))
  ) {
    throw new Error('SKU mẫu đã có số dư hoặc lịch sử kho; seed từ chối thay đổi hoặc gắn lại tồn kho.');
  }
  return { customerId, categoryId, productId, variantId };
}

function expectedOrderStatus(kind: ScenarioKind): string {
  if (kind === 'PAID') return 'PROCESSING';
  if (kind.startsWith('LATE_')) return 'CANCELLED';
  return 'PENDING_PAYMENT';
}

function expectedPaymentStatus(kind: ScenarioKind): string {
  return kind === 'PAID' ? 'PAID' : 'PENDING';
}

function expectedAttemptStatus(kind: ScenarioKind): string {
  return kind === 'PAID' ? 'SUCCEEDED_VERIFIED' : 'PENDING';
}

function expectedRefund(kind: ScenarioKind): { status: string; amountRefunded: bigint } | null {
  if (kind === 'LATE_PENDING') return { status: 'PENDING_REVIEW', amountRefunded: 0n };
  if (kind === 'LATE_PARTIAL') return { status: 'PARTIALLY_REFUNDED', amountRefunded: PARTIAL_REFUND };
  if (kind === 'LATE_FULL') return { status: 'REFUNDED', amountRefunded: AMOUNT_DUE };
  return null;
}

async function inspectExistingFixtures(refs: CatalogRefs): Promise<'CREATE' | 'KEEP'> {
  const orderIds = SCENARIOS.map((scenario) => stableId(`order:${scenario.suffix}`));
  const orderCodes = SCENARIOS.map((scenario) => scenario.orderCode);
  const [
    ordersById,
    ordersByCode,
    payments,
    attempts,
    eventIds,
    refundIds,
    transfers,
    reservations,
    movements,
  ] = await Promise.all([
    Order.find({ _id: { $in: orderIds } })
      .lean()
      .exec(),
    Order.find({ orderCode: { $in: orderCodes } })
      .select('_id orderCode')
      .lean()
      .exec(),
    Payment.find({ orderId: { $in: orderIds } })
      .lean()
      .exec(),
    PaymentAttempt.find({ orderId: { $in: orderIds } })
      .lean()
      .exec(),
    PaymentEvent.find({ orderId: { $in: orderIds } })
      .lean()
      .exec(),
    RefundCase.find({ _id: { $in: SCENARIOS.map((scenario) => stableId(`refund:${scenario.suffix}`)) } })
      .lean()
      .exec(),
    PaymentEvent.find({
      eventKind: 'REFUND_TRANSFER_CONFIRMED',
      refundCaseId: { $in: SCENARIOS.map((scenario) => stableId(`refund:${scenario.suffix}`)) },
    })
      .lean()
      .exec(),
    InventoryReservation.countDocuments({ orderId: { $in: orderIds } }),
    InventoryMovement.countDocuments({ referenceId: { $in: orderIds } }),
  ]);
  if (ordersByCode.some((order) => !orderIds.some((id) => String(id) === String(order._id)))) {
    throw new Error('Một mã đơn mẫu đã bị dùng bởi order không thuộc seed; dừng seed.');
  }
  if (ordersById.length === 0) {
    if (payments.length || attempts.length || eventIds.length || refundIds.length || transfers.length) {
      throw new Error('Phát hiện financial fixture rời rạc; dừng seed để tránh nối nhầm hồ sơ.');
    }
    if (reservations || movements) throw new Error('Order sample không được có reservation/movement kho.');
    return 'CREATE';
  }
  if (
    ordersById.length !== SCENARIOS.length ||
    payments.length !== SCENARIOS.length ||
    attempts.length !== SCENARIOS.length ||
    reservations ||
    movements
  ) {
    throw new Error(
      'Bộ order/payment mẫu chưa hoàn chỉnh hoặc đã có biến động kho; dừng seed, không sửa dữ liệu.',
    );
  }
  const [sampleUser, sampleCategory, sampleProduct, sampleVariant] = await Promise.all([
    User.findById(refs.customerId).select('_id').lean().exec(),
    Category.findById(refs.categoryId).select('_id').lean().exec(),
    Product.findById(refs.productId).select('_id').lean().exec(),
    Variant.findById(refs.variantId).select('_id').lean().exec(),
  ]);
  if (!sampleUser || !sampleCategory || !sampleProduct || !sampleVariant) {
    throw new Error('Order financial sample còn thiếu account/catalog fixture; dừng seed.');
  }

  for (const scenario of SCENARIOS) {
    const id = stableId(`order:${scenario.suffix}`);
    const order = ordersById.find((item) => String(item._id) === String(id));
    const payment = payments.find((item) => String(item.orderId) === String(id));
    const attempt = attempts.find((item) => String(item.orderId) === String(id));
    const orderItem = order?.items[0];
    if (
      !order ||
      !payment ||
      !attempt ||
      order.orderCode !== scenario.orderCode ||
      order.demoOnly !== true ||
      order.idempotencyKey !== `${SEED_KEY}:${scenario.suffix}` ||
      order.status !== expectedOrderStatus(scenario.kind) ||
      order.items.length !== 1 ||
      orderItem?.sku !== SKU ||
      String(orderItem?.variantId) !== String(refs.variantId) ||
      String(orderItem?.unitPriceVnd) !== SAMPLE_UNIT_PRICE.toString() ||
      String(orderItem?.quantity) !== '1' ||
      String(orderItem?.lineTotalVnd) !== SAMPLE_UNIT_PRICE.toString() ||
      String(order.subtotalVnd) !== SAMPLE_UNIT_PRICE.toString() ||
      String(order.shippingFeeVnd) !== (SAMPLE_BASE_FEE + SAMPLE_GROUP_FEE).toString() ||
      String(order.totalVnd) !== AMOUNT_DUE.toString() ||
      String(order.customerId) !== String(refs.customerId) ||
      String(order.shippingAddress.localityId) !== String(refs.localityId) ||
      order.shippingAddress.localityCode !== refs.localityCode ||
      order.shippingAddress.localityName !== refs.localityName ||
      String(order.shippingAddress.catalogVersionId) !== String(refs.catalogVersionId) ||
      order.deadlinePolicyVersion !== '008_V1' ||
      order.paymentDueAt?.getTime() !== order.createdAt.getTime() + 15 * 60_000 ||
      order.verificationEndsAt?.getTime() !== (order.paymentDueAt?.getTime() ?? 0) + 5 * 60_000 ||
      (scenario.kind.startsWith('LATE_') &&
        (!order.cancelledAt || order.cancelledAt.getTime() >= (order.paymentDueAt?.getTime() ?? 0))) ||
      String(order.shippingRateSnapshot.baseFeeVnd) !== SAMPLE_BASE_FEE.toString() ||
      String(order.shippingRateSnapshot.groupSurchargeVnd) !== SAMPLE_GROUP_FEE.toString() ||
      String(order.shippingRateSnapshot.totalShippingFeeVnd) !==
        (SAMPLE_BASE_FEE + SAMPLE_GROUP_FEE).toString() ||
      payment.demoOnly !== true ||
      payment.method !== 'ADMIN_DEMO_FIXTURE' ||
      payment.providerId !== 'ADMIN_DEMO_FIXTURE' ||
      payment.status !== expectedPaymentStatus(scenario.kind) ||
      String(payment.amountDueVnd) !== AMOUNT_DUE.toString() ||
      String(payment.verifiedReceivedAmountVnd) !== (scenario.kind === 'PAID' ? AMOUNT_DUE : 0n).toString() ||
      String(payment.orderId) !== String(order._id) ||
      String(payment.customerId) !== String(refs.customerId) ||
      attempt.demoOnly !== true ||
      attempt.method !== 'ADMIN_DEMO_FIXTURE' ||
      attempt.providerId !== 'ADMIN_DEMO_FIXTURE' ||
      attempt.status !== expectedAttemptStatus(scenario.kind) ||
      String(attempt.paymentId) !== String(payment._id) ||
      String(attempt.orderId) !== String(order._id) ||
      attempt.idempotencyKey !== `initial:${SEED_KEY}:${scenario.suffix}`
    ) {
      throw new Error(`Fixture ${scenario.orderCode} tồn tại nhưng không khớp; không ghi đè.`);
    }
    const receipts = eventIds.filter(
      (event) => String(event.orderId) === String(id) && event.eventKind === 'VERIFIED_RECEIPT',
    );
    const expectedReceipt = scenario.kind !== 'PENDING';
    if (receipts.length !== (expectedReceipt ? 1 : 0))
      throw new Error(`Receipt fixture ${scenario.orderCode} không khớp.`);
    if (expectedReceipt) {
      const receipt = receipts[0]!;
      const isLate = scenario.kind.startsWith('LATE_');
      if (
        !receipt.demoOnly ||
        receipt.provider !== 'ADMIN_DEMO_FIXTURE' ||
        receipt.source !== 'ADMIN_DEMO_SEED' ||
        receipt.providerAccountScope !== 'ADMIN_DEMO_FIXTURE' ||
        receipt.providerEventId !== `ADMIN_DEMO_SEED:${scenario.suffix}:RECEIPT` ||
        receipt.providerTransactionId !== `ADMIN_DEMO_SEED:${scenario.suffix}:RECEIPT` ||
        String(receipt.paymentId) !== String(payment._id) ||
        String(receipt.paymentAttemptId) !== String(attempt._id) ||
        receipt.orderMemo !== scenario.orderCode ||
        receipt.processingStatus !== 'PROCESSED' ||
        String(receipt.amountVnd) !== AMOUNT_DUE.toString() ||
        receipt.claimState !== (isLate ? 'RECONCILIATION' : 'CLAIMED') ||
        receipt.reasonCode !== (isLate ? 'ORDER_TERMINAL' : null) ||
        receipt.receivedAt?.getTime() !==
          (isLate ? order.paymentDueAt?.getTime() : order.createdAt.getTime() + 2 * 60_000) ||
        !receipt.verifiedAt ||
        receipt.verifiedAt.getTime() >= order.verificationEndsAt.getTime()
      ) {
        throw new Error(`Receipt fixture ${scenario.orderCode} có dữ liệu không khớp.`);
      }
    }
    const refundExpected = expectedRefund(scenario.kind);
    const refund = refundIds.find((item) => String(item.orderId) === String(id));
    const refundTransfers = transfers.filter((item) => String(item.refundCaseId) === String(refund?._id));
    if (!refundExpected && refund)
      throw new Error(`Order ${scenario.orderCode} không được có refund fixture.`);
    if (
      refundExpected &&
      (!refund ||
        !refund.demoOnly ||
        refund.status !== refundExpected.status ||
        refund.reason !== 'PAYMENT_AFTER_CANCELLATION' ||
        refund.notes !== REFUND_NOTE ||
        String(refund.targetAmountVnd) !== AMOUNT_DUE.toString() ||
        String(refund.amountRefundedVnd) !== refundExpected.amountRefunded.toString() ||
        refund.refundConfirmedBy ||
        refund.refundedAt ||
        String(refund.paymentId) !== String(payment._id) ||
        refund.receiptEventIds.length !== 1 ||
        String(refund.receiptEventIds[0]) !== String(receipts[0]?._id) ||
        refundTransfers.length !== (refundExpected.amountRefunded > 0n ? 1 : 0) ||
        refundTransfers.some(
          (event) =>
            !event.demoOnly ||
            event.provider !== 'ADMIN_DEMO_FIXTURE' ||
            event.source !== 'ADMIN_DEMO_SEED' ||
            String(event.amountVnd) !== refundExpected.amountRefunded.toString() ||
            event.actorId ||
            event.verifiedAt ||
            event.reasonCode !== 'DEMO_ONLY_NOT_ACTUAL_TRANSFER' ||
            event.idempotencyKey !== `ADMIN_DEMO_SEED:${scenario.suffix}:REFUND`,
        ))
    ) {
      throw new Error(`Refund fixture ${scenario.orderCode} tồn tại nhưng không khớp.`);
    }
  }
  if (eventIds.length !== 6 || refundIds.length !== 3 || transfers.length !== 2) {
    throw new Error('Số lượng event/refund fixture không khớp; dừng seed.');
  }
  return 'KEEP';
}

async function applyFixtures(input: { refs: CatalogRefs; adminId: Types.ObjectId }): Promise<void> {
  const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
  const now = Date.now() - 60 * 60_000;
  const fixtureUser = {
    _id: input.refs.customerId,
    email: CUSTOMER_EMAIL,
    displayName: CUSTOMER_NAME,
    passwordHash,
    role: 'CUSTOMER' as const,
    isActive: true,
    isInitialAdmin: false,
    authVersion: 0,
  };
  const orderDocs: Record<string, unknown>[] = [];
  const paymentDocs: Record<string, unknown>[] = [];
  const attemptDocs: Record<string, unknown>[] = [];
  const eventDocs: Record<string, unknown>[] = [];
  const refundDocs: Record<string, unknown>[] = [];
  const transferDocs: Record<string, unknown>[] = [];

  for (const [index, scenario] of SCENARIOS.entries()) {
    const createdAt = new Date(now + index * 1_000);
    const paymentDueAt = new Date(createdAt.getTime() + 15 * 60_000);
    const verificationEndsAt = new Date(paymentDueAt.getTime() + 5 * 60_000);
    const orderId = stableId(`order:${scenario.suffix}`);
    const itemId = stableId(`item:${scenario.suffix}`);
    const paymentId = stableId(`payment:${scenario.suffix}`);
    const attemptDocumentId = stableId(`attempt:${scenario.suffix}`);
    const attemptId = `ATT-DEMO-ADMIN-${scenario.suffix.toUpperCase()}`;
    const paid = scenario.kind === 'PAID';
    const late = scenario.kind.startsWith('LATE_');
    const cancelledAt = new Date(createdAt.getTime() + 3 * 60_000);
    const paidAt = new Date(createdAt.getTime() + 2 * 60_000);
    const verifiedAt = new Date(createdAt.getTime() + (late ? 16 : 3) * 60_000);
    const orderStatus = expectedOrderStatus(scenario.kind);
    const statusHistory = [
      { status: 'PENDING_PAYMENT', at: createdAt, actorId: null, reason: 'ADMIN_DEMO_SEED' },
    ];
    if (paid) {
      statusHistory.push({
        status: 'CONFIRMED',
        at: new Date(createdAt.getTime() + 2.5 * 60_000),
        actorId: null,
        reason: 'ADMIN_DEMO_SEED',
      });
      statusHistory.push({
        status: 'PROCESSING',
        at: new Date(createdAt.getTime() + 3 * 60_000),
        actorId: null,
        reason: 'ADMIN_DEMO_SEED',
      });
    } else if (late) {
      statusHistory.push({ status: 'CANCELLED', at: cancelledAt, actorId: null, reason: 'ADMIN_DEMO_SEED' });
    }

    orderDocs.push({
      _id: orderId,
      orderCode: scenario.orderCode,
      customerId: input.refs.customerId,
      idempotencyKey: `${SEED_KEY}:${scenario.suffix}`,
      requestFingerprint: createHash('sha256')
        .update(`${SEED_KEY}:${scenario.suffix}:snapshot`)
        .digest('hex'),
      items: [
        {
          _id: itemId,
          variantId: input.refs.variantId,
          productName: PRODUCT_NAME,
          sku: SKU,
          attributes: { 'Biến thể': 'Mẫu demo' },
          unitPriceVnd: SAMPLE_UNIT_PRICE,
          quantity: 1n,
          lineTotalVnd: SAMPLE_UNIT_PRICE,
          shippingGroupSnapshot: {
            groupCode: 'ADMIN_DEMO_FIXTURE',
            groupName: 'Nhóm vận chuyển mẫu — Dữ liệu mẫu',
            perUnitSurchargeVnd: SAMPLE_GROUP_FEE,
            quantityCharged: 1n,
            surchargeTotalVnd: SAMPLE_GROUP_FEE,
          },
        },
      ],
      shippingAddress: {
        recipientName: CUSTOMER_NAME,
        phone: '0000000000',
        streetAddress: 'Địa chỉ mẫu, không dùng để giao hàng',
        localityId: input.refs.localityId,
        localityCode: input.refs.localityCode,
        localityName: input.refs.localityName,
        catalogVersionId: input.refs.catalogVersionId,
      },
      subtotalVnd: SAMPLE_UNIT_PRICE,
      shippingFeeVnd: SAMPLE_BASE_FEE + SAMPLE_GROUP_FEE,
      totalVnd: AMOUNT_DUE,
      shippingRateSnapshot: {
        localityId: input.refs.localityId,
        localityCode: input.refs.localityCode,
        localityName: input.refs.localityName,
        catalogVersionId: input.refs.catalogVersionId,
        baseFeeVnd: SAMPLE_BASE_FEE,
        groupSurchargeVnd: SAMPLE_GROUP_FEE,
        totalShippingFeeVnd: SAMPLE_BASE_FEE + SAMPLE_GROUP_FEE,
        rateRevision: 0,
        groupRevisions: [],
        assignmentRevisions: [],
      },
      status: orderStatus,
      demoOnly: true,
      createdAt,
      deadlinePolicyVersion: '008_V1',
      paymentDueAt,
      verificationEndsAt,
      ...(late ? { cancelledAt, cancelReason: 'CUSTOMER_REQUEST' } : {}),
      statusHistory,
      version: paid ? 2 : late ? 1 : 0,
    });

    paymentDocs.push({
      _id: paymentId,
      orderId,
      customerId: input.refs.customerId,
      deadlinePolicyVersion: '008_V1',
      method: 'ADMIN_DEMO_FIXTURE',
      providerId: 'ADMIN_DEMO_FIXTURE',
      demoOnly: true,
      status: expectedPaymentStatus(scenario.kind),
      amountDueVnd: AMOUNT_DUE,
      verifiedReceivedAmountVnd: paid ? AMOUNT_DUE : 0n,
      paymentDueAt,
      verificationEndsAt,
      settlementTiming: paid ? 'ON_TIME' : null,
      version: paid ? 1 : 0,
    });
    attemptDocs.push({
      _id: attemptDocumentId,
      paymentId,
      orderId,
      attemptId,
      method: 'ADMIN_DEMO_FIXTURE',
      providerId: 'ADMIN_DEMO_FIXTURE',
      demoOnly: true,
      idempotencyKey: `initial:${SEED_KEY}:${scenario.suffix}`,
      requestFingerprint: createHash('sha256').update(`${SEED_KEY}:${scenario.suffix}:attempt`).digest('hex'),
      status: expectedAttemptStatus(scenario.kind),
      providerRequestReference: `DEMO_ONLY:${scenario.suffix}`,
      providerTransactionId: paid ? `DEMO_ONLY:${scenario.suffix}:RECEIPT` : null,
      createdAt: new Date(createdAt.getTime() + 60_000),
      submittedAt: new Date(createdAt.getTime() + 60_000),
      resolvedAt: paid ? new Date(createdAt.getTime() + 3 * 60_000) : null,
      expiresAt: paymentDueAt,
      failureCode: null,
      resultSource: 'ADMIN_DEMO_SEED',
      version: paid ? 1 : 0,
    });

    if (scenario.kind !== 'PENDING') {
      eventDocs.push({
        _id: stableId(`receipt:${scenario.suffix}`),
        eventKind: 'VERIFIED_RECEIPT',
        provider: 'ADMIN_DEMO_FIXTURE',
        providerAccountScope: 'ADMIN_DEMO_FIXTURE',
        providerEventId: `ADMIN_DEMO_SEED:${scenario.suffix}:RECEIPT`,
        providerTransactionId: `ADMIN_DEMO_SEED:${scenario.suffix}:RECEIPT`,
        paymentId,
        orderId,
        paymentAttemptId: attemptDocumentId,
        source: 'ADMIN_DEMO_SEED',
        receivingAccountScope: 'ADMIN_DEMO_FIXTURE',
        orderMemo: scenario.orderCode,
        amountVnd: AMOUNT_DUE,
        currency: 'VND',
        receivedAt: late ? paymentDueAt : paidAt,
        notificationReceivedAt: late
          ? new Date(paymentDueAt.getTime() + 30_000)
          : new Date(paidAt.getTime() + 30_000),
        verifiedAt,
        processingStatus: 'PROCESSED',
        processedAt: verifiedAt,
        claimState: late ? 'RECONCILIATION' : 'CLAIMED',
        claimedOrderId: late ? null : orderId,
        reasonCode: late ? 'ORDER_TERMINAL' : null,
        demoOnly: true,
      });
    }

    const refund = expectedRefund(scenario.kind);
    if (refund) {
      const refundId = stableId(`refund:${scenario.suffix}`);
      const receiptId = stableId(`receipt:${scenario.suffix}`);
      const refundEventId = refund.amountRefunded > 0n ? stableId(`refund-event:${scenario.suffix}`) : null;
      refundDocs.push({
        _id: refundId,
        orderId,
        paymentId,
        receiptEventIds: [receiptId],
        reconciliationId: null,
        demoOnly: true,
        targetAmountVnd: AMOUNT_DUE,
        amountRefundedVnd: refund.amountRefunded,
        reason: 'PAYMENT_AFTER_CANCELLATION',
        status: refund.status,
        createdBy: input.adminId,
        resolvedBy: null,
        refundConfirmedBy: null,
        refundedAt: null,
        eventIds: refundEventId ? [refundEventId] : [],
        notes: REFUND_NOTE,
        version: 0,
        createdAt: verifiedAt,
        updatedAt: verifiedAt,
      });
      if (refundEventId) {
        transferDocs.push({
          _id: refundEventId,
          eventKind: 'REFUND_TRANSFER_CONFIRMED',
          provider: 'ADMIN_DEMO_FIXTURE',
          providerAccountScope: 'ADMIN_DEMO_FIXTURE',
          refundCaseId: refundId,
          orderId,
          paymentId,
          source: 'ADMIN_DEMO_SEED',
          bankReference: `DEMO_ONLY:${scenario.suffix}:REFUND`,
          amountVnd: refund.amountRefunded,
          currency: 'VND',
          observedAt: verifiedAt,
          verifiedAt: null,
          processedAt: verifiedAt,
          actorId: null,
          processingStatus: 'PROCESSED',
          attemptCount: 0,
          claimState: 'UNCLAIMED',
          reasonCode: 'DEMO_ONLY_NOT_ACTUAL_TRANSFER',
          idempotencyKey: `ADMIN_DEMO_SEED:${scenario.suffix}:REFUND`,
          demoOnly: true,
          createdAt: verifiedAt,
        });
      }
    }
  }

  await mongoose.connection.transaction(async (session) => {
    if (!(await User.exists({ _id: input.refs.customerId }).session(session)))
      await User.create([fixtureUser], { session });
    if (!(await Category.exists({ _id: input.refs.categoryId }).session(session))) {
      await Category.create(
        [
          {
            _id: input.refs.categoryId,
            name: CATEGORY_NAME,
            parentId: null,
            isActive: false,
            childCount: 0,
            directProductCount: 1,
          },
        ],
        { session },
      );
    }
    if (!(await Product.exists({ _id: input.refs.productId }).session(session))) {
      await Product.create(
        [
          {
            _id: input.refs.productId,
            productCode: PRODUCT_CODE,
            slug: PRODUCT_SLUG,
            categoryId: input.refs.categoryId,
            name: PRODUCT_NAME,
            description: PRODUCT_DESCRIPTION,
            images: [],
            businessStatus: 'DISCONTINUED',
          },
        ],
        { session },
      );
    }
    if (!(await Variant.exists({ _id: input.refs.variantId }).session(session))) {
      await Variant.create(
        [
          {
            _id: input.refs.variantId,
            productId: input.refs.productId,
            sku: SKU,
            attributes: { 'Biến thể': 'Mẫu demo' },
            shippingGroupId: null,
            priceVnd: SAMPLE_UNIT_PRICE,
            isActive: true,
          },
        ],
        { session },
      );
    }
    await Order.create(orderDocs, { session, ordered: true });
    await Payment.create(paymentDocs, { session, ordered: true });
    await PaymentAttempt.create(attemptDocs, { session, ordered: true });
    await PaymentEvent.create([...eventDocs, ...transferDocs], { session, ordered: true });
    await RefundCase.create(refundDocs, { session, ordered: true });
  });
}

async function main(): Promise<void> {
  const target = resolveAdminFinancialSeedTarget({
    mongoUri: process.env.MONGODB_URI,
    nodeEnv: process.env.NODE_ENV?.trim() || 'development',
    args: process.argv.slice(2),
    authTestDatabase: process.env.AUTH_TEST_DATABASE?.trim(),
    localSimulatorEnabled: process.env.LOCAL_PAYMENT_SIMULATOR_ENABLED,
  });
  try {
    await mongoose.connect(target.uri);
    await assertLocalPrimary(target.databaseName);
    const adminId = await selectAdmin();
    const refsBase = await verifyCatalogRecords();
    const locality = await currentLocality();
    const refs: CatalogRefs = {
      ...refsBase,
      localityId: locality.localityId,
      catalogVersionId: locality.catalogVersionId,
      localityCode: locality.code,
      localityName: locality.name,
    };
    const operation = await inspectExistingFixtures(refs);

    if (target.apply && operation === 'CREATE') {
      const [authReady, catalogReady, orderReady] = await Promise.all([
        initializeAuthIndexes(),
        initializeCatalogReadiness(),
        initializeOrderReadiness(),
      ]);
      if (
        !authReady ||
        !catalogReady.indexesReady ||
        !catalogReady.transactionsSupported ||
        !orderReady.indexesReady ||
        !orderReady.transactionsSupported
      ) {
        throw new Error('Indexes hoặc transaction chưa sẵn sàng; seed không ghi dữ liệu.');
      }
      assertOrderTransactionReady(orderReady);
      await applyFixtures({ refs, adminId });
    }

    console.log(
      JSON.stringify({
        result: target.apply ? (operation === 'CREATE' ? 'CREATED' : 'VERIFIED') : 'DRY_RUN',
        database: target.databaseName,
        mode: target.mode,
        localPaymentSimulatorEnabled: false,
        providerNetworkCalls: 0,
        inventoryWrites: 0,
        shippingConfigWrites: 0,
        sampleAccount: CUSTOMER_EMAIL,
        sampleSku: SKU,
        orderCodes: SCENARIOS.map((scenario) => scenario.orderCode),
        orders: SCENARIOS.length,
        payments: SCENARIOS.length,
        attempts: SCENARIOS.length,
        receipts: 4,
        refunds: 3,
        demoRefundLedgerEvents: 2,
        operation,
      }),
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Admin financial sample seed failed.');
  process.exitCode = 1;
});
