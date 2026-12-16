import { createHash } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import AdministrativeLocality from '../models/AdministrativeLocality.js';
import Cart from '../models/Cart.js';
import Category from '../models/Category.js';
import InventoryBalance from '../models/InventoryBalance.js';
import LocalityCatalogVersion from '../models/LocalityCatalogVersion.js';
import Product from '../models/Product.js';
import ShippingConfigFence from '../models/ShippingConfigFence.js';
import ShippingGroup from '../models/ShippingGroup.js';
import ShippingRate from '../models/ShippingRate.js';
import Variant from '../models/Variant.js';
import { isCategoryPathActive, type CategoryNode } from '../catalog/category-tree.js';
import { getOrderReadiness } from '../orders/readiness.js';
import { findCommuneWard } from '../shipping/commune-ward-catalog.js';
import { calculateShippingQuote, CheckoutQuoteError } from './quote-calculation.js';
import { checkoutConflict, checkoutInvalid, checkoutUnavailable } from './checkout-errors.js';
import type { CheckoutQuoteRequest } from './checkout-validation.js';
import { effectiveVariantSellability } from '../catalog/catalog-lifecycle-policy.js';
import { validateAndCalculateVoucher } from '../vouchers/voucher-service.js';

const MAX_INT64 = 9_223_372_036_854_775_807n;

interface CartQuoteRecord {
  _id: Types.ObjectId;
  version: number;
  items: Array<{ variantId: Types.ObjectId; quantity: bigint }>;
}

interface VariantQuoteRecord {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  attributes: Map<string, string> | Record<string, string>;
  priceVnd: bigint;
  isActive: boolean;
  isArchived: boolean;
  lifecycleVersion?: number;
  shippingGroupId?: Types.ObjectId | null;
}

interface ProductQuoteRecord {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  categoryId: Types.ObjectId;
  businessStatus: string;
  isArchived: boolean;
  lifecycleVersion?: number;
}

interface BalanceQuoteRecord {
  variantId: Types.ObjectId;
  onHand: bigint;
  reserved: bigint;
  openingStatus: string;
}

function attributesRecord(value: unknown): Record<string, string> {
  if (value instanceof Map) return Object.fromEntries(value);
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, string>;
  return {};
}

function readExactInt64(value: unknown): bigint | undefined {
  if (typeof value === 'bigint') return value;
  if (typeof value !== 'string' && !(typeof value === 'object' && value !== null && 'toString' in value))
    return undefined;
  const text = String(value);
  if (!/^(0|[1-9]\d*)$/.test(text)) return undefined;
  try {
    const parsed = BigInt(text);
    return parsed <= MAX_INT64 ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function sumInt64(values: bigint[], field: string): bigint {
  const result = values.reduce((sum, value) => sum + value, 0n);
  if (result < 0n || result > MAX_INT64) {
    throw checkoutConflict('CHECKOUT_AMOUNT_OVERFLOW', `${field} vượt giới hạn số tiền được hỗ trợ.`);
  }
  return result;
}

export async function createCheckoutQuote(
  customerIdValue: string,
  input: CheckoutQuoteRequest,
  session?: ClientSession,
) {
  const readiness = getOrderReadiness();
  if (!readiness.indexesReady) {
    throw checkoutUnavailable('ORDERING_UNAVAILABLE', 'Dịch vụ báo giá hiện chưa sẵn sàng.');
  }
  if (!Types.ObjectId.isValid(customerIdValue)) {
    throw checkoutUnavailable('ORDERING_UNAVAILABLE', 'Tài khoản hiện tại không hợp lệ.');
  }

  const customerId = new Types.ObjectId(customerIdValue);
  const readQuote = async (session: ClientSession) => {
    const cart = (await Cart.findOne({
      _id: new Types.ObjectId(input.expectedCartId),
      ownerType: 'CUSTOMER',
      userId: customerId,
      state: 'ACTIVE',
    })
      .session(session)
      .exec()) as unknown as CartQuoteRecord | null;
    if (!cart || cart.version !== input.expectedCartVersion) {
      throw checkoutConflict('CART_CHANGED', 'Giỏ hàng đã thay đổi. Hãy tải lại trước khi xem báo giá.');
    }
    if (cart.items.length === 0) {
      throw checkoutConflict('CHECKOUT_CART_EMPTY', 'Giỏ hàng hiện không có sản phẩm để báo giá.');
    }

    const variantIds = cart.items.map((line) => line.variantId);
    const variants = (await Variant.find({ _id: { $in: variantIds } })
      .session(session)
      .exec()) as unknown as VariantQuoteRecord[];
    const variantById = new Map(variants.map((variant) => [String(variant._id), variant]));
    const productIds = [...new Set(variants.map((variant) => String(variant.productId)))].map(
      (id) => new Types.ObjectId(id),
    );
    const products = await Product.find({ _id: { $in: productIds } })
      .session(session)
      .lean<ProductQuoteRecord[]>()
      .exec();
    const productById = new Map(products.map((product) => [String(product._id), product]));
    const categoryDocs = await Category.find().session(session).lean().exec();
    const categories = categoryDocs as CategoryNode[];
    const balances = (await InventoryBalance.find({ variantId: { $in: variantIds } })
      .session(session)
      .exec()) as unknown as BalanceQuoteRecord[];
    const balanceByVariant = new Map(balances.map((balance) => [String(balance.variantId), balance]));

    const merchandiseLines = cart.items.map((line) => {
      const variant = variantById.get(String(line.variantId));
      const product = variant ? productById.get(String(variant.productId)) : undefined;
      const categoryPathActive = Boolean(product && isCategoryPathActive(product.categoryId, categories));
      if (
        !variant ||
        !product ||
        !effectiveVariantSellability({
          productBusinessStatus: product.businessStatus,
          productArchived: product.isArchived === true,
          variantActive: variant.isActive,
          variantArchived: variant.isArchived === true,
          categoryPathActive,
        })
      ) {
        throw checkoutConflict(
          'INVENTORY_CHANGED',
          'Một sản phẩm trong giỏ hiện không còn đủ điều kiện mua.',
          {
            lineId: String(line.variantId),
          },
        );
      }
      const unitPriceVnd = readExactInt64(variant.priceVnd);
      if (unitPriceVnd === undefined) {
        throw checkoutConflict('CHECKOUT_PRICE_UNAVAILABLE', 'Giá hiện tại của một sản phẩm chưa khả dụng.', {
          lineId: String(line.variantId),
        });
      }
      const balance = balanceByVariant.get(String(line.variantId));
      const onHand = balance ? readExactInt64(balance.onHand) : undefined;
      const reserved = balance ? readExactInt64(balance.reserved) : undefined;
      const quantity = readExactInt64(line.quantity);
      if (
        !balance ||
        balance.openingStatus !== 'OPENING_RECORDED' ||
        onHand === undefined ||
        reserved === undefined ||
        reserved > onHand ||
        quantity === undefined ||
        quantity === 0n
      ) {
        throw checkoutConflict('INVENTORY_CHANGED', 'Tồn kho của một sản phẩm chưa được xác nhận.', {
          lineId: String(line.variantId),
        });
      }
      const available = onHand - reserved;
      if (quantity > available) {
        throw checkoutConflict(
          'INVENTORY_CHANGED',
          'Số lượng còn có thể bán không đủ cho toàn bộ giỏ hàng.',
          {
            lineId: String(line.variantId),
            requestedQuantity: quantity.toString(),
            availableQuantity: available.toString(),
          },
        );
      }
      const lineTotalVnd = unitPriceVnd * quantity;
      if (lineTotalVnd > MAX_INT64) {
        throw checkoutConflict('CHECKOUT_AMOUNT_OVERFLOW', 'Thành tiền của một dòng vượt giới hạn.');
      }
      return {
        lineId: String(line.variantId),
        variantId: String(variant._id),
        sku: variant.sku,
        productName: product.name,
        productSlug: product.slug,
        attributes: attributesRecord(variant.attributes),
        quantity: quantity.toString(),
        unitPriceVnd: unitPriceVnd.toString(),
        lineTotalVnd: lineTotalVnd.toString(),
        availableQuantity: available.toString(),
        groupId: variant.shippingGroupId ? String(variant.shippingGroupId) : null,
        _quantity: quantity,
        _unitPriceVnd: unitPriceVnd,
      };
    });

    const subtotalVnd = sumInt64(
      merchandiseLines.map((line) => line._unitPriceVnd * line._quantity),
      'Tổng tiền hàng',
    );

    const catalogVersion = await LocalityCatalogVersion.findOne({ status: 'CURRENT' })
      .session(session)
      .lean()
      .exec();
    if (!catalogVersion) {
      throw checkoutUnavailable(
        'LOCALITY_CATALOG_UNAVAILABLE',
        'Danh sách tỉnh/thành hiện chưa sẵn sàng để báo phí giao hàng.',
      );
    }
    const locality = await AdministrativeLocality.findOne({
      _id: new Types.ObjectId(input.localityId),
      catalogVersionId: catalogVersion._id,
    })
      .session(session)
      .lean<{
        _id: Types.ObjectId;
        sourceLocalityCode: string;
        name: string;
        catalogVersionId: Types.ObjectId;
      }>()
      .exec();
    if (!locality) {
      throw checkoutUnavailable(
        'SHIPPING_CONFIGURATION_UNAVAILABLE',
        'Tỉnh/thành đã chọn không có trong danh sách đang sử dụng.',
      );
    }
    const ward = input.wardCode ? findCommuneWard(locality.sourceLocalityCode, input.wardCode) : null;
    if (input.wardCode && !ward) {
      throw checkoutInvalid('Phường/xã không thuộc tỉnh/thành đã chọn.');
    }
    const rate = (await ShippingRate.findOne({ localityId: locality._id })
      .session(session)
      .exec()) as unknown as {
      baseFeeVnd: bigint;
      isServed: boolean;
      demoOnly: boolean;
      revision: number;
    } | null;
    if (!rate || !rate.isServed) {
      throw checkoutUnavailable(
        'SHIPPING_CONFIGURATION_UNAVAILABLE',
        'Tỉnh/thành này hiện chưa có phí giao hàng hoặc chưa được phục vụ.',
      );
    }

    const groupIds = [
      ...new Set(merchandiseLines.map((line) => line.groupId).filter((id): id is string => Boolean(id))),
    ];
    if (merchandiseLines.some((line) => !line.groupId)) {
      const missing = merchandiseLines.find((line) => !line.groupId);
      throw checkoutUnavailable(
        'SHIPPING_CONFIGURATION_UNAVAILABLE',
        `SKU ${missing?.sku ?? ''} chưa được gán nhóm vận chuyển.`,
      );
    }
    const groups = (await ShippingGroup.find({ _id: { $in: groupIds.map((id) => new Types.ObjectId(id)) } })
      .session(session)
      .exec()) as unknown as Array<{
      _id: Types.ObjectId;
      code: string;
      name: string;
      isActive: boolean;
      demoOnly: boolean;
      perUnitSurchargeVnd: bigint;
      revision: number;
    }>;
    const groupById = new Map(groups.map((group) => [String(group._id), group]));
    const baseFeeVnd = readExactInt64(rate.baseFeeVnd);
    if (baseFeeVnd === undefined) {
      throw checkoutUnavailable(
        'SHIPPING_CONFIGURATION_UNAVAILABLE',
        'Phí giao hàng chưa được cấu hình hợp lệ.',
      );
    }
    let calculation: ReturnType<typeof calculateShippingQuote>;
    try {
      calculation = calculateShippingQuote({
        baseFeeVnd,
        isServed: rate.isServed,
        lines: merchandiseLines.map((line) => {
          const group = line.groupId ? groupById.get(line.groupId) : undefined;
          return {
            lineId: line.lineId,
            quantity: line._quantity,
            group: group
              ? {
                  id: String(group._id),
                  code: group.code,
                  name: group.name,
                  perUnitSurchargeVnd: readExactInt64(group.perUnitSurchargeVnd) ?? -1n,
                  isActive: group.isActive,
                }
              : undefined,
          };
        }),
      });
    } catch (error) {
      if (error instanceof CheckoutQuoteError && error.code === 'CHECKOUT_AMOUNT_OVERFLOW') {
        throw checkoutConflict(error.code, 'Phí giao hàng vượt giới hạn VND được hỗ trợ.');
      }
      if (error instanceof CheckoutQuoteError && error.code === 'CHECKOUT_INVALID_INPUT') {
        throw checkoutInvalid('Cấu hình phí giao hàng không hợp lệ.');
      }
      throw checkoutUnavailable(
        'SHIPPING_CONFIGURATION_UNAVAILABLE',
        'Thiếu nhóm vận chuyển đang hoạt động cho một SKU.',
      );
    }

    const fenceKeys = [
      `locality-rate:${locality._id}`,
      ...groupIds.map((id) => `shipping-group:${id}`),
      ...merchandiseLines.map((line) => `variant-group:${line.variantId}`),
    ].sort();
    const fences = await ShippingConfigFence.find({ _id: { $in: fenceKeys } })
      .session(session)
      .lean<Array<{ _id: string; revision: number }>>()
      .exec();
    const fenceRevision = new Map(fences.map((fence) => [fence._id, fence.revision]));
    const lifecycleFences: Record<string, number> = {};
    for (const line of merchandiseLines) {
      const variant = variantById.get(line.lineId);
      const product = variant ? productById.get(String(variant.productId)) : undefined;
      if (!product || !variant) continue;
      lifecycleFences[`PRODUCT:${product._id}`] = product.lifecycleVersion ?? 0;
      lifecycleFences[`VARIANT:${variant._id}`] = variant.lifecycleVersion ?? 0;
      let current = categories.find((category) => String(category._id) === String(product.categoryId));
      let visited = 0;
      while (current && visited < 2) {
        lifecycleFences[`CATEGORY:${current._id}`] = current.lifecycleVersion ?? 0;
        current = current.parentId
          ? categories.find((category) => String(category._id) === String(current!.parentId))
          : undefined;
        visited += 1;
      }
    }
    const revisions = {
      cartVersion: cart.version,
      localityCatalogVersionId: String(catalogVersion._id),
      shippingRateRevision: rate.revision,
      fences: Object.fromEntries(fenceKeys.map((key) => [key, fenceRevision.get(key) ?? 0])),
      shippingGroupRevisions: Object.fromEntries(groups.map((group) => [String(group._id), group.revision])),
      catalogLifecycle: lifecycleFences,
    };
    const responseLines = merchandiseLines.map((line) => {
      const feeLine = calculation.lines.find((fee) => fee.lineId === line.lineId)!;
      return {
        lineId: line.lineId,
        variantId: line.variantId,
        sku: line.sku,
        productName: line.productName,
        productSlug: line.productSlug,
        attributes: line.attributes,
        quantity: line.quantity,
        unitPriceVnd: line.unitPriceVnd,
        lineTotalVnd: line.lineTotalVnd,
        availableQuantity: line.availableQuantity,
        shippingGroup: {
          id: feeLine.groupId,
          code: feeLine.groupCode,
          name: feeLine.groupName,
          demoOnly: groupById.get(feeLine.groupId)?.demoOnly === true,
          perUnitSurchargeVnd: feeLine.perUnitSurchargeVnd.toString(),
          quantityCharged: feeLine.quantity.toString(),
          surchargeTotalVnd: feeLine.surchargeTotalVnd.toString(),
        },
      };
    });
    let voucherId: string | undefined;
    let voucherCode: string | undefined;
    let voucherType: string | undefined;
    let voucherValue: string | undefined;
    let voucherApplicability: string | undefined;
    let discountVnd = 0n;
    let voucherAppliedLines: Array<{
      orderItemId: string;
      productId: string | null;
      quantity: string;
      eligibleSubtotalVnd: string;
      discountAllocationVnd: string;
    }> = [];
    if (input.voucherCode) {
      const voucherLines = merchandiseLines.map((line) => {
        const variant = variantById.get(line.lineId);
        const product = variant ? productById.get(String(variant.productId)) : undefined;
        return {
          lineId: line.lineId,
          productId: product ? String(product._id) : null,
          categoryId: product ? String(product.categoryId) : null,
          quantity: line._quantity,
          unitPriceVnd: line._unitPriceVnd,
        };
      });
      const voucherResult = await validateAndCalculateVoucher({
        code: input.voucherCode,
        customerId: customerIdValue,
        lines: voucherLines,
        session,
      });
      voucherId = voucherResult.voucherId;
      voucherCode = voucherResult.code;
      voucherType = voucherResult.type;
      voucherValue = voucherResult.value;
      voucherApplicability = voucherResult.applicability;
      discountVnd = voucherResult.discountVnd;
      voucherAppliedLines = voucherResult.appliedLines;
    }
    const totalVnd = subtotalVnd + calculation.shippingFeeVnd - discountVnd;
    if (totalVnd < 0n || totalVnd > MAX_INT64)
      throw checkoutConflict('CHECKOUT_AMOUNT_OVERFLOW', 'Tổng thanh toán vượt giới hạn.');
    const fingerprintInput = {
      customerId: String(customerId),
      cartId: String(cart._id),
      cartVersion: cart.version,
      recipientName: input.recipientName,
      phone: input.phone,
      streetAddress: input.streetAddress,
      localityId: String(locality._id),
      wardCode: input.wardCode ?? null,
      revisions,
      lines: responseLines,
      baseFeeVnd: calculation.baseFeeVnd.toString(),
      groupSurchargeVnd: calculation.groupSurchargeVnd.toString(),
      shippingFeeVnd: calculation.shippingFeeVnd.toString(),
      subtotalVnd: subtotalVnd.toString(),
      discountVnd: discountVnd.toString(),
      voucherCode: voucherCode ?? null,
      voucherId: voucherId ?? null,
      voucherType: voucherType ?? null,
      voucherValue: voucherValue ?? null,
      voucherApplicability: voucherApplicability ?? null,
      voucherAppliedLines,
      totalVnd: totalVnd.toString(),
    };
    const quoteFingerprint = createHash('sha256').update(JSON.stringify(fingerprintInput)).digest('hex');

    return {
      cartId: String(cart._id),
      cartVersion: cart.version,
      lines: responseLines,
      shippingAddress: {
        recipientName: input.recipientName,
        phone: input.phone,
        streetAddress: input.streetAddress,
        ...(ward ? { wardCode: ward.code, wardName: ward.name } : {}),
      },
      locality: {
        id: String(locality._id),
        sourceLocalityCode: locality.sourceLocalityCode,
        name: locality.name,
        catalogVersionId: String(catalogVersion._id),
        demoOnly: rate.demoOnly === true,
      },
      baseFeeVnd: calculation.baseFeeVnd.toString(),
      groupSurchargeVnd: calculation.groupSurchargeVnd.toString(),
      shippingFeeVnd: calculation.shippingFeeVnd.toString(),
      subtotalVnd: subtotalVnd.toString(),
      discountVnd: discountVnd.toString(),
      voucherCode: voucherCode ?? null,
      voucherId: voucherId ?? null,
      voucherType: voucherType ?? null,
      voucherValue: voucherValue ?? null,
      voucherApplicability: voucherApplicability ?? null,
      voucherAppliedLines,
      totalVnd: totalVnd.toString(),
      revisions,
      quoteFingerprint,
    };
  };
  if (session) return readQuote(session);
  return mongoose.connection.transaction(readQuote, { readConcern: { level: 'snapshot' } });
}

export async function listCheckoutLocalities() {
  const catalogVersion = await LocalityCatalogVersion.findOne({ status: 'CURRENT' }).lean().exec();
  if (!catalogVersion) {
    throw checkoutUnavailable('LOCALITY_CATALOG_UNAVAILABLE', 'Danh sách tỉnh/thành hiện chưa sẵn sàng.');
  }
  const localities = await AdministrativeLocality.find({ catalogVersionId: catalogVersion._id })
    .sort({ name: 1 })
    .lean()
    .exec();
  const rates = await ShippingRate.find({
    localityId: { $in: localities.map((locality) => locality._id) },
  }).exec();
  const rateByLocality = new Map(rates.map((rate) => [String(rate.localityId), rate]));
  return {
    catalogVersion: {
      id: String(catalogVersion._id),
      sourceVersion: catalogVersion.sourceVersion,
      effectiveDate: catalogVersion.effectiveDate,
    },
    localities: localities.map((locality) => {
      const rate = rateByLocality.get(String(locality._id));
      const baseFeeVnd = rate ? readExactInt64(rate.baseFeeVnd) : undefined;
      return {
        id: String(locality._id),
        code: locality.sourceLocalityCode,
        name: locality.name,
        available: Boolean(rate?.isServed && baseFeeVnd !== undefined),
        baseFeeVnd: baseFeeVnd?.toString() ?? null,
      };
    }),
  };
}
