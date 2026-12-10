import { CatalogError } from '../catalog/errors.js';
import { getPublicProductById } from '../catalog/catalog-service.js';

export interface SavedProductProjection {
  product: Awaited<ReturnType<typeof getPublicProductById>>['product'] | null;
  unavailable: boolean;
}

export async function projectSavedProduct(productId: string): Promise<SavedProductProjection> {
  try {
    const { product } = await getPublicProductById(productId);
    const unavailable =
      product.businessStatus !== 'ACTIVE' ||
      product.variants.length === 0 ||
      !product.variants.some((variant) => variant.isActive);
    return { product, unavailable };
  } catch (error) {
    if (error instanceof CatalogError && error.status === 404) return { product: null, unavailable: true };
    throw error;
  }
}
