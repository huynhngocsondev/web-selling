import type { CatalogProductDetail } from '../api';
import { useTranslation } from 'react-i18next';
import BestSellerCard from './BestSellerCard';
import ProductCard from './ProductCard';
import ProductCarousel from './ProductCarousel';

function withoutCurrent<T extends { id: string }>(items: readonly T[], currentId: string): T[] {
  return items.filter((item) => item.id !== currentId);
}

export default function ProductRelationsSection({ product }: { product: CatalogProductDetail }) {
  const { t } = useTranslation('catalog');
  const related = withoutCurrent(product.relatedProducts, product.id);
  const bestSellers = product.bestSellers.filter(
    (item) => item.productId !== product.id && item.slug !== product.slug,
  );

  return (
    <>
      {related.length > 0 && (
        <ProductCarousel
          key={product.id}
          title={t('detailParts.relatedTitle')}
          description={t('detailParts.relatedDescription')}
          items={related}
          emptyMessage=""
          labelId="related-products-heading"
          getKey={(item) => item.id}
          renderItem={(item) => <ProductCard product={item} />}
        />
      )}

      <ProductCarousel
        title={t('detailParts.bestSellerTitle')}
        description={t('detailParts.bestSellerDescription')}
        labelId="best-sellers-heading"
        items={bestSellers}
        emptyMessage={t('detailParts.bestSellerEmpty')}
        getKey={(item) => item.productId}
        renderItem={(item) => <BestSellerCard item={item} />}
      />
    </>
  );
}
