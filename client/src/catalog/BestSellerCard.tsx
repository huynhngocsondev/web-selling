import type { BestSellerItem } from '../api';
import ProductCard from './ProductCard';

export default function BestSellerCard({ item }: { item: BestSellerItem }) {
  return (
    <ProductCard
      soldQuantity={item.soldQuantity}
      product={{
        id: item.productId,
        name: item.name,
        slug: item.slug,
        startingPriceVnd: item.startingPriceVnd,
        images: item.imageUrl ? [{ url: item.imageUrl, altText: item.name }] : [],
      }}
    />
  );
}
