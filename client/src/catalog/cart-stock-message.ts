import i18n from '../i18n';

export function cartStockMessage(
  failure: { variantId: string; code?: string; details?: unknown } | null,
  variantId?: string,
) {
  if (!failure || failure.variantId !== variantId || !failure.details || typeof failure.details !== 'object')
    return null;
  const data = failure.details as Record<string, unknown>;
  if (
    typeof data.quantityInCart !== 'string' ||
    typeof data.requestedAdditionalQuantity !== 'string' ||
    !(data.currentAvailableQuantity === null || typeof data.currentAvailableQuantity === 'string') ||
    !(data.maximumAdditionalQuantity === null || typeof data.maximumAdditionalQuantity === 'string')
  )
    return null;
  if (failure.code === 'CART_STOCK_LIMIT')
    return i18n.t('catalog:detailParts.stockLimit', {
      available: data.currentAvailableQuantity ?? '0',
      inCart: data.quantityInCart,
      maximum: data.maximumAdditionalQuantity ?? '0',
    });
  return failure.code === 'CART_STOCK_UNAVAILABLE'
    ? i18n.t('catalog:detailParts.stockUnconfirmed', { inCart: data.quantityInCart })
    : null;
}
