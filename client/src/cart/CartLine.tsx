import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/ui/button';
import QuantityStepper from '../components/QuantityStepper';
import FormMessage from '../components/FormMessage';
import { catalogImageSrc, type CartLineDto } from '../api';
import { BrokenImageFallback, CatalogImage } from '../catalog/CatalogStates';
import { formatVariantAttributes } from '../catalog/variant-attributes';

function formatVnd(value: string | null): string {
  return value === null ? 'Chưa có giá hiện hành' : `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

export default function CartLine({
  item,
  quantity,
  disabled,
  saving,
  lineError,
  onQuantity,
  onRemove,
  onReload,
}: {
  item: CartLineDto;
  quantity: string;
  disabled: boolean;
  saving: boolean;
  lineError?: string;
  onQuantity: (quantity: string) => void;
  onRemove: () => Promise<{ ok: boolean; code?: string }>;
  onReload: () => Promise<void>;
}) {
  const quantityId = useId();
  const errorId = useId();
  const [removePending, setRemovePending] = useState(false);
  const publicProduct = item.unitPriceVnd !== null;
  const changedPrice = item.unitPriceVnd !== null && item.unitPriceVnd !== item.priceAtAddVnd;
  let fieldError = '';
  if (!/^[1-9]\d*$/.test(quantity)) fieldError = 'Nhập số lượng là số nguyên dương.';
  else {
    try {
      if (BigInt(quantity) > 9_223_372_036_854_775_807n) fieldError = 'Số lượng vượt giới hạn được hỗ trợ.';
    } catch {
      fieldError = 'Nhập số lượng là số nguyên dương.';
    }
  }

  function stepQuantity(direction: -1 | 1) {
    if (!/^[1-9]\d*$/.test(quantity)) {
      return;
    }
    const next = BigInt(quantity) + BigInt(direction);
    if (next < 1n || next > 9_223_372_036_854_775_807n) return;
    onQuantity(next.toString());
  }

  async function remove() {
    setRemovePending(true);
    try { await onRemove(); } finally { setRemovePending(false); }
  }

  const rowDisabled = disabled || saving || removePending;
  const warning = item.statusMessage ?? (item.availability.state === 'VARIANT_INACTIVE'
    ? 'Biến thể này hiện không còn được bán.'
    : item.availability.state === 'VARIANT_ARCHIVED'
      ? 'SKU này đã được lưu trữ.'
      : item.availability.state === 'PRODUCT_ARCHIVED'
        ? 'Sản phẩm đã được lưu trữ.'
    : item.availability.state === 'PRODUCT_DISCONTINUED'
      ? 'Sản phẩm này đã ngừng kinh doanh.'
      : item.availability.state === 'CATEGORY_UNAVAILABLE' || item.availability.state === 'VARIANT_MISSING'
        ? 'Sản phẩm hiện không khả dụng.'
        : null);
  const warningTitle = item.availability.state === 'INSUFFICIENT_STOCK'
    ? 'Vượt lượng hiện có'
    : item.availability.state === 'STOCK_NOT_INITIALIZED'
      ? 'Chưa xác nhận tồn'
      : 'Sản phẩm cần được kiểm tra';

  return (
    <li className="border-b border-line py-5 first:border-t">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_12rem_9rem_9rem_6rem] xl:items-center xl:gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-start gap-3">
            <div className="relative size-20 shrink-0 overflow-hidden border border-line bg-surface-muted">
              <CatalogImage src={item.image ? catalogImageSrc(item.image.url) : undefined} alt={item.image?.altText ?? `Chưa có ảnh cho ${item.productName}`} className="size-full object-cover" />
              {item.image && <BrokenImageFallback alt={item.image.altText} className="absolute inset-0 size-full" />}
            </div>
            <div className="min-w-0">
              {publicProduct ? (
                <Link to={`/products/${encodeURIComponent(item.productSlug)}`} className="font-semibold text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  {item.productName}
                </Link>
              ) : <p className="font-semibold text-ink">{item.productName}</p>}
              <p className="mt-1 text-sm text-secondary-text">SKU: {item.sku}</p>
              {Object.entries(item.variantAttributes).length > 0 && (
                <p className="mt-1 text-sm text-secondary-text">{formatVariantAttributes(item.variantAttributes, item.variantAttributeLabels)}</p>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={(event) => event.preventDefault()} className="min-w-0" aria-label={`Số lượng ${item.productName}`} aria-busy={saving}>
          <label htmlFor={quantityId} className="mb-1 block text-xs font-medium text-secondary-text">Số lượng</label>
          <QuantityStepper
            id={quantityId}
            value={quantity}
            disabled={rowDisabled}
            invalid={Boolean(fieldError)}
            describedBy={fieldError ? errorId : undefined}
            onChange={onQuantity}
            onStep={stepQuantity}
          />
          {fieldError && <p id={errorId} className="mt-1 text-sm text-error-text">{fieldError}</p>}
          <span className="sr-only" role="status" aria-live="polite">{saving ? 'Đang lưu số lượng…' : ''}</span>
        </form>

        <div className="min-w-0 xl:text-right">
          <p className="text-sm text-secondary-text">Đơn giá hiện tại</p>
          <p className="font-semibold text-ink">{formatVnd(item.unitPriceVnd)}</p>
        </div>

        <div className="min-w-0 xl:text-right">
          <p className="text-sm text-secondary-text">Thành tiền</p>
          <p className="font-semibold text-ink">{formatVnd(item.lineTotalVnd)}</p>
        </div>

        <div className="flex items-start xl:justify-end">
          <Button type="button" variant="destructive" onClick={() => void remove()} disabled={rowDisabled} aria-label={`Xóa ${item.productName} khỏi giỏ hàng`} title={`Xóa ${item.productName} khỏi giỏ hàng`}>{removePending ? 'Đang xóa…' : 'Xóa'}</Button>
        </div>
      </div>

      {(warning || changedPrice || lineError) && (
        <div className="mt-4 grid gap-2" aria-live="polite">
          {changedPrice && <FormMessage title="Giá hiện tại đã thay đổi" message="Giá hiện tại đã thay đổi so với lúc thêm vào giỏ. Thành tiền sử dụng giá hiện tại." />}
          {warning && <FormMessage title={warningTitle} message={warning} />}
          {item.availability.state === 'INSUFFICIENT_STOCK' && item.availability.availableQuantity !== null && <p className="text-sm text-error-text">Hiện có {item.availability.availableQuantity} sản phẩm; hãy giảm số lượng hoặc xóa dòng này.</p>}
          {lineError && <FormMessage title="Không thể cập nhật số lượng" message={lineError} action={<Button type="button" variant="outline" disabled={saving} onClick={() => void onReload()}>Tải lại giỏ</Button>} />}
        </div>
      )}
    </li>
  );
}
