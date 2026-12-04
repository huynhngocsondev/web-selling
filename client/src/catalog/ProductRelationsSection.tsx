import type { CatalogProductDetail, CatalogProductSummary } from '../api';
import BestSellerCard from './BestSellerCard';
import ProductCard from './ProductCard';
import ProductCarousel from './ProductCarousel';

function withoutCurrent<T extends { id: string }>(items: readonly T[], currentId: string): T[] {
  return items.filter((item) => item.id !== currentId);
}

function SummaryGrid({ title, description, items, labelId }: {
  title: string;
  description: string;
  items: CatalogProductSummary[];
  labelId: string;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={labelId} className="mt-12 border-t border-line-accent pt-8">
      <h2 id={labelId} className="text-xl font-semibold tracking-tight text-ink">{title}</h2>
      <p className="mt-1 text-sm text-secondary-text">{description}</p>
      <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((item) => <ProductCard key={item.id} product={item} presentation="catalog" />)}
      </ul>
    </section>
  );
}

export default function ProductRelationsSection({ product }: { product: CatalogProductDetail }) {
  const related = withoutCurrent(product.relatedProducts, product.id);
  const bestSellers = product.bestSellers.filter(
    (item) => item.productId !== product.id && item.slug !== product.slug,
  );

  return (
    <>
      <SummaryGrid
        title="Sản phẩm liên quan"
        description="Các sản phẩm được gợi ý cùng sản phẩm này."
        items={related}
        labelId="related-products-heading"
      />

      <ProductCarousel
        title="Sản phẩm bán chạy"
        description="Số lượng đã bán được lấy từ dữ liệu bán hàng của cửa hàng."
        labelId="best-sellers-heading"
        items={bestSellers}
        emptyMessage="Chưa có dữ liệu bán hàng đủ điều kiện trong 30 ngày gần đây."
        getKey={(item) => item.productId}
        renderItem={(item) => <BestSellerCard item={item} />}
      />
    </>
  );
}
