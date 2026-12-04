import type { CatalogProductDetail } from '../api';

export const PRODUCT_DETAIL_POLICY =
  'Giá và tình trạng hiển thị theo từng phiên bản; backend kiểm tra tồn khi thêm giỏ và đặt hàng.';

export default function ProductDetailsSection({ product }: { product: CatalogProductDetail }) {
  const hasShortDescription = product.shortDescription.trim().length > 0;
  const hasHighlights = product.highlights.length > 0;
  const hasSpecifications = product.specifications.length > 0;
  const hasDescription = product.description.trim().length > 0;
  const hasDetails = hasShortDescription || hasHighlights || hasSpecifications || hasDescription;

  return (
    <section aria-labelledby="product-details-heading" className="mt-12 border-t border-line-accent pt-8">
      <h2 id="product-details-heading" className="text-xl font-semibold tracking-tight text-ink">Chi tiết sản phẩm</h2>

      {hasShortDescription && <p className="mt-4 max-w-3xl text-base leading-7 text-ink">{product.shortDescription}</p>}

      {hasHighlights && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-ink">Điểm nổi bật</h3>
          <ul className="mt-3 grid gap-2 text-sm leading-6 text-secondary-text sm:grid-cols-2">
            {product.highlights.map((highlight, index) => (
              <li key={`${index}-${highlight}`} className="flex gap-2">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-forest" />
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasSpecifications && (
        <div className="mt-7">
          <h3 className="text-sm font-semibold text-ink">Thông số kỹ thuật</h3>
          <dl className="mt-3 grid gap-x-8 gap-y-0 sm:grid-cols-2">
            {product.specifications.map((specification, index) => (
              <div key={`${index}-${specification.label}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line py-3 text-sm">
                <dt className="text-secondary-text">{specification.label}</dt>
                <dd className="max-w-full break-words font-medium text-ink">{specification.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {hasDescription && (
        <div className="mt-7">
          <h3 className="text-sm font-semibold text-ink">Mô tả</h3>
          <p className="mt-3 max-w-3xl whitespace-pre-line text-sm leading-7 text-secondary-text">{product.description}</p>
        </div>
      )}

      {!hasDetails && (
        <p className="mt-4 text-sm text-secondary-text" role="status">Chưa có thông tin chi tiết cho sản phẩm này.</p>
      )}

      <p className="mt-7 border-t border-line pt-5 text-sm leading-6 text-secondary-text">{PRODUCT_DETAIL_POLICY}</p>
    </section>
  );
}
