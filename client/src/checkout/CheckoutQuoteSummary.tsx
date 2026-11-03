import { ReceiptText } from 'lucide-react';
import type { CartDto, CheckoutQuoteResponse } from '../api';
import FormMessage from '../components/FormMessage';

function formatVnd(value: string): string {
  return `${new Intl.NumberFormat('vi-VN').format(BigInt(value))} ₫`;
}

export default function CheckoutQuoteSummary({
  cart,
  quote,
}: {
  cart: CartDto | null;
  quote: CheckoutQuoteResponse | null;
}) {
  const subtotalComplete = Boolean(cart && cart.excludedUnavailableCount === 0);
  const hasDemoShipping = Boolean(quote && (quote.locality.demoOnly || quote.lines.some((line) => line.shippingGroup.demoOnly)));

  return (
    <aside aria-labelledby="checkout-summary-heading" className="h-fit border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-6">
      <div className="flex items-center gap-2 border-b border-line pb-4">
        <ReceiptText aria-hidden="true" className="size-5 text-forest" />
        <h2 id="checkout-summary-heading" className="text-lg font-semibold text-ink">Tóm tắt</h2>
      </div>
      <dl className="mt-4 grid gap-3 text-sm">
        <div className="flex items-start justify-between gap-3"><dt className="text-secondary-text">Tạm tính</dt><dd className="m-0 text-right font-medium text-ink">{cart && subtotalComplete ? formatVnd(cart.eligibleSubtotalVnd) : 'Chưa đầy đủ'}</dd></div>
        {quote ? <>
          <div className="flex items-start justify-between gap-3"><dt className="text-secondary-text">Phí nền</dt><dd className="m-0 text-right font-medium text-ink">{formatVnd(quote.baseFeeVnd)}</dd></div>
          <div className="flex items-start justify-between gap-3"><dt className="text-secondary-text">Phụ phí nhóm</dt><dd className="m-0 text-right font-medium text-ink">{formatVnd(quote.groupSurchargeVnd)}</dd></div>
          <div className="flex items-start justify-between gap-3"><dt className="text-secondary-text">Giao hàng</dt><dd className="m-0 text-right font-medium text-ink">{formatVnd(quote.shippingFeeVnd)}</dd></div>
          <div className="flex items-start justify-between gap-3 border-t border-line pt-3"><dt className="font-semibold text-ink">Tổng cộng</dt><dd className="m-0 text-right text-base font-semibold text-forest">{formatVnd(quote.totalVnd)}</dd></div>
        </> : <div className="flex items-start justify-between gap-3"><dt className="text-secondary-text">Giao hàng và tổng cộng</dt><dd className="m-0 text-right font-medium text-secondary-text">Chưa khả dụng</dd></div>}
      </dl>
      {!subtotalComplete && cart && <p className="mt-3 text-sm text-secondary-text">Tạm tính chưa bao gồm sản phẩm chưa có giá hiện hành.</p>}
      {hasDemoShipping && <FormMessage title="Phí mẫu dùng cho demo" message="Mức phí này chỉ phục vụ dữ liệu demo, chưa phải phí giao hàng kinh doanh đã được duyệt." variant="info" className="mt-4" />}
      <p className="mt-4 border-t border-line pt-4 text-sm leading-6 text-secondary-text">Báo giá này chỉ để bạn rà soát; đơn hàng chưa được đặt.</p>
    </aside>
  );
}
