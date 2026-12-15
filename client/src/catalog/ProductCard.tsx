import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useRef, useState } from 'react';
import { Tooltip } from 'radix-ui';
import { Eye, LoaderCircle, Star, X } from 'lucide-react';
import { catalogImageSrc, type CatalogCategory, type CatalogProductSummary } from '../api';
import { useAuth } from '../auth/AuthProvider';
import { useCart } from '../cart/CartProvider';
import { useToast } from '../components/ToastProvider';
import { Dialog } from '../components/ui/dialog';
import { Button } from '../components/ui/button';
import { BrokenImageFallback, CatalogImage } from './CatalogStates';
import FavoriteButton from './FavoriteButton';
import { formatNumber } from '../lib/format';
import CardOptions from './CardOptions';
import ProductQuickView from './ProductQuickView';
import { cartStockMessage } from './cart-stock-message';
import { useCardCatalog } from './use-card-catalog';
import { cardVariants, summarizeVariants } from './card-variants';
import {
  BASE_VARIANT_GROUP_KEY,
  buildVariantGroups,
  resolveSelectedVariant,
  toggleVariantSelection,
  variantAvailabilityLabel,
  type VariantSelection,
} from './variant-selection';

export function RemoveRecentlyViewedButton({
  productName,
  pending,
  onClick,
}: {
  productName: string;
  pending: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation('catalog');
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className="min-h-11 min-w-11 rounded-full border-line bg-surface shadow-popover hover:border-forest hover:bg-surface-muted"
      aria-label={t('product.removeRecentlyViewed', { name: productName })}
      title={t('product.removeRecentlyViewedShort')}
      disabled={pending}
      onClick={onClick}
    >
      {pending ? (
        <LoaderCircle aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" />
      ) : (
        <X aria-hidden="true" className="size-5" />
      )}
    </Button>
  );
}

type CardProduct = Pick<CatalogProductSummary, 'id' | 'name' | 'slug' | 'startingPriceVnd'> &
  Partial<CatalogProductSummary>;

export default function ProductCard({
  product,
  categories,
  soldQuantity,
  onFavoriteChanged,
  onRemoveRecentlyViewed,
  removePending = false,
}: {
  product: CardProduct;
  categories?: CatalogCategory[];
  soldQuantity?: number | string;
  onFavoriteChanged?: () => void;
  onRemoveRecentlyViewed?: () => void;
  removePending?: boolean;
}) {
  const { t, i18n } = useTranslation('catalog');
  const catalog = useCardCatalog(product.slug, product.categoryId, categories);
  const detail = catalog.detail?.id === product.id ? catalog.detail : undefined;
  const auth = useAuth();
  const cart = useCart();
  const toast = useToast();
  const [requestedColor, setColor] = useState<string>();
  const [modalSelection, setModalSelection] = useState<VariantSelection>();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const handingOff = useRef(false);
  const href = `/products/${encodeURIComponent(product.slug)}`;
  const card = cardVariants(detail?.variants ?? [], requestedColor);
  const colorSelection: VariantSelection =
    card.colorKey && card.selectedColor ? { [card.colorKey]: card.selectedColor } : {};
  const cardGroups = buildVariantGroups(card.visible, colorSelection, i18n.resolvedLanguage);
  const color = cardGroups.find((g) => g.key === card.colorKey);
  const selection = modalSelection ?? colorSelection;
  const groups = modalSelection
    ? buildVariantGroups(card.visible, selection, i18n.resolvedLanguage)
    : cardGroups;
  const baseOnly = groups.length === 1 && groups[0].key === BASE_VARIANT_GROUP_KEY;
  const candidates = card.visible.filter((v) =>
    Object.entries(selection).every(([key, value]) =>
      key === BASE_VARIANT_GROUP_KEY
        ? !Object.keys(v.attributes).length
        : (v.attributes[key] ?? '') === value,
    ),
  );
  const modal = summarizeVariants(candidates);
  const selectedVariant =
    candidates.filter((v) => v.isActive).length === 1
      ? baseOnly
        ? card.directVariant
        : resolveSelectedVariant(card.visible, groups, selection)
      : undefined;
  const photo = card.displayVariant?.image ?? detail?.images[0] ?? product.images?.[0];
  const photoLabel =
    photo && !card.displayVariant?.image && card.selectedColor
      ? t('product.sharedImage', { name: product.name })
      : photo?.altText || product.name;
  const secondary = !card.displayVariant?.image && detail?.images.find((img) => img.url !== photo?.url);
  const source = detail ?? product;
  function priceLabel(value: string | null, range = false) {
    if (value === null) return t('product.priceMissing');
    return `${range ? `${t('product.from')} ` : ''}${formatNumber(value, 'vi')}₫`;
  }
  const price = card.displayVariant
    ? priceLabel(card.displayVariant.priceVnd, card.hasRange)
    : priceLabel(source.startingPriceVnd, source.hasPriceRange);
  const modalPrice = selectedVariant
    ? priceLabel(selectedVariant.priceVnd)
    : priceLabel(modal.displayVariant?.priceVnd ?? source.startingPriceVnd, modal.hasRange);
  const availability = card.displayVariant ? card.availability : source.availability;
  const purchase =
    (auth.status === 'signed-out' || (auth.status === 'signed-in' && auth.user?.role === 'CUSTOMER')) &&
    !source.isArchived &&
    source.startingPriceVnd !== null &&
    source.businessStatus !== 'DISCONTINUED';
  const stockBlocked = !!detail && (card.inactive || availability !== 'AVAILABLE' || !card.displayVariant);
  const status = selectedVariant
    ? variantAvailabilityLabel(selectedVariant.availability)
    : [
        variantAvailabilityLabel(modal.availability),
        t(card.visible.length ? 'detailParts.selectionRequired' : 'detailParts.noVariants'),
      ].join(' · ');
  const review = detail?.reviewSummary;
  const target = open ? selectedVariant : card.directVariant;
  const canAdd =
    purchase && !!target?.isActive && target.availability === 'AVAILABLE' && cart.status === 'ready';
  const failure = target
    ? (cartStockMessage(cart.addFailure, target.id) ?? cart.lineErrors[target.id])
    : undefined;
  let actionLabel = t(card.directVariant ? 'detailParts.addToCart' : 'product.chooseOptions');
  if (stockBlocked)
    actionLabel =
      card.inactive || !card.displayVariant
        ? t('product.unavailable')
        : variantAvailabilityLabel(availability);
  if (pending) actionLabel = t('detailParts.adding');
  function choose(key: string, value: string) {
    const next = toggleVariantSelection(selection, key, value);
    setModalSelection(next);
    if (key === card.colorKey && next[key]) setColor(next[key]);
  }
  function show(trigger: HTMLButtonElement) {
    opener.current = trigger;
    handingOff.current = false;
    setModalSelection(undefined);
    catalog.load();
    setOpen(true);
  }
  async function add(quantity: string, trigger?: HTMLButtonElement) {
    if (!canAdd || !target || busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const outcome = await cart.addItem(target.id, quantity, trigger ?? opener.current ?? undefined);
      if (outcome.ok) {
        handingOff.current = true;
        setOpen(false);
      } else toast.error(t('detailParts.cartAddError'), t('product.addFailed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <li
      ref={catalog.cardRef}
      className="group/card relative flex h-full min-w-0 flex-col rounded-lg border border-line bg-surface text-ink motion-safe:transition-[transform,box-shadow] motion-safe:duration-200 hover:shadow-popover motion-safe:hover:-translate-y-1"
    >
      <div className="relative overflow-hidden rounded-t-lg bg-art-ink">
        <Link
          key={photo?.url ?? 'empty'}
          to={href}
          aria-label={product.name}
          title={photoLabel}
          className="relative block aspect-[4/3] overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <CatalogImage
            src={photo && catalogImageSrc(photo.url)}
            alt={photoLabel}
            className={
              photo
                ? 'h-full bg-art-ink object-contain object-center motion-safe:scale-[.98] motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover/card:scale-100'
                : 'h-full'
            }
          />
          {photo && <BrokenImageFallback alt={product.name} className="absolute inset-0 h-full" />}
          {secondary && (
            <img
              key={secondary.url}
              loading="lazy"
              alt=""
              src={catalogImageSrc(secondary.url)}
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
              className="pointer-events-none absolute inset-0 size-full bg-art-ink object-contain object-center opacity-0 motion-safe:scale-[.98] motion-safe:transition-[opacity,transform] motion-safe:duration-200 group-hover/card:opacity-100 motion-safe:group-hover/card:scale-100"
            />
          )}
        </Link>
        <div className="absolute right-3 top-3">
          <FavoriteButton
            productId={product.id}
            productName={product.name}
            onChanged={onFavoriteChanged}
            iconOnly
          />
        </div>
        {onRemoveRecentlyViewed && (
          <div className="absolute left-2 top-2">
            <RemoveRecentlyViewedButton
              productName={product.name}
              pending={removePending}
              onClick={onRemoveRecentlyViewed}
            />
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          aria-haspopup="dialog"
          onClick={(e) => show(e.currentTarget)}
          className="product-quick-trigger absolute bottom-2 left-1/2 -translate-x-1/2 gap-1 px-3 text-xs motion-safe:transition-opacity motion-safe:duration-200"
        >
          <Eye aria-hidden="true" />
          {t('product.quickView')}
        </Button>
      </div>
      <div className="product-card-body flex flex-1 flex-col gap-1 break-words p-3">
        <div className="min-h-4 truncate text-xs text-secondary-text" title={catalog.category}>
          {catalog.category}
        </div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="h-11 min-w-0 flex-1 text-base font-semibold leading-[1.375]">
            <Tooltip.Provider>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <Link
                    className="line-clamp-2 overflow-hidden text-ink no-underline decoration-line-accent underline-offset-4 hover:underline focus:underline [overflow-wrap:anywhere]"
                    to={href}
                  >
                    {product.name}
                  </Link>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content
                    side="top"
                    align="start"
                    sideOffset={4}
                    collisionPadding={8}
                    className="z-50 max-w-[min(24rem,calc(100vw-1rem))] rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink shadow-popover [overflow-wrap:anywhere]"
                  >
                    {product.name}
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            </Tooltip.Provider>
          </h3>
          {review && review.count > 0 && review.average !== null && (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs leading-[1.375rem]">
              <span className="sr-only">
                {t('product.rating', { average: review.average, count: review.count })}
              </span>
              <Star aria-hidden="true" className="size-4 fill-current text-star" />
              <span aria-hidden="true">
                {review.average}
                <span className="product-rating-count"> ({review.count})</span>
              </span>
            </span>
          )}
        </div>
        <div className="min-h-11">
          {color && (
            <CardOptions
              groups={[color]}
              selection={colorSelection}
              choose={(_, value) => setColor(value)}
              disabled={pending}
              more={show}
            />
          )}
        </div>
        {soldQuantity !== undefined && (
          <p className="text-xs text-secondary-text">
            {t('detailParts.sold', { count: Number(soldQuantity) })}
          </p>
        )}
        {!open && failure && (
          <p role="alert" className="text-sm text-error-text">
            {failure}
          </p>
        )}
        <div className="mt-auto grid gap-1.5">
          <p className="text-lg font-semibold leading-tight tabular-nums text-forest">{price}</p>
          {purchase && (
            <Button
              disabled={pending || stockBlocked || (!!card.directVariant && cart.status === 'loading')}
              aria-busy={pending}
              className="h-11 w-full whitespace-normal px-2 leading-5"
              onClick={(e) =>
                card.directVariant && canAdd ? void add('1', e.currentTarget) : show(e.currentTarget)
              }
            >
              {actionLabel}
            </Button>
          )}
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <ProductQuickView
            name={product.name}
            href={href}
            detail={detail}
            variant={selectedVariant}
            preview={modal.displayVariant}
            price={modalPrice}
            status={status}
            error={catalog.error || (!!catalog.detail && !detail)}
            retry={catalog.retry}
            purchase={purchase}
            pending={pending}
            canAdd={canAdd}
            add={add}
            failure={failure}
            restoreFocus={(event) => {
              event.preventDefault();
              if (!handingOff.current) opener.current?.focus();
            }}
          >
            {!baseOnly && (
              <CardOptions groups={groups} selection={selection} choose={choose} disabled={pending} />
            )}
            {purchase && cart.status === 'error' && (
              <Button type="button" variant="outline" onClick={() => void cart.reload()}>
                {t('detailParts.cartReload')}
              </Button>
            )}
          </ProductQuickView>
        )}
      </Dialog>
    </li>
  );
}
