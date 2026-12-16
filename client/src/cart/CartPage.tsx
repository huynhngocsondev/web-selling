import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/ui/button';
import FormMessage from '../components/FormMessage';
import LoadingStatus from '../components/LoadingStatus';
import LoginRequiredDialog from '../components/LoginRequiredDialog';
import SectionHeading from '../components/SectionHeading';
import UnsavedNavigationDialog from '../components/UnsavedNavigationDialog';
import useUnsavedNavigationGuard from '../routes/useUnsavedNavigationGuard';
import CartLine from './CartLine';
import { useCart } from './CartProvider';
import { formatVnd } from '../lib/format';

export default function CartPage() {
  const { t } = useTranslation('cart');
  const { status: authStatus, user } = useAuth();
  const { status, cart, error, lineErrors, clearLineError, savingVariants, reload, saveItems, removeItem } =
    useCart();
  const canCheckout = authStatus === 'signed-in' && user?.role === 'CUSTOMER';
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loginOpen, setLoginOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const loginTriggerRef = useRef<HTMLButtonElement>(null);
  const savedByVariant = new Map((cart?.items ?? []).map((item) => [item.variantId, item.quantity]));
  const dirtyItems = (cart?.items ?? []).filter(
    (item) => drafts[item.variantId] !== undefined && drafts[item.variantId] !== item.quantity,
  );
  const isDirty = dirtyItems.length > 0;
  const hasInvalidDraft = dirtyItems.some((item) => {
    const quantity = drafts[item.variantId];
    if (!/^[1-9]\d*$/.test(quantity)) return true;
    try {
      return BigInt(quantity) > 9_223_372_036_854_775_807n;
    } catch {
      return true;
    }
  });
  const isSaving = savingVariants.size > 0;
  const navigationGuard = useUnsavedNavigationGuard(isDirty);
  const count = cart?.items.reduce((sum, item) => sum + BigInt(item.quantity), 0n) ?? 0n;
  const subtotalHasNoPricedLines = Boolean(
    cart?.excludedUnavailableCount && !cart.items.some((item) => item.unitPriceVnd !== null),
  );

  useEffect(() => {
    setDrafts((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([variantId, quantity]) => {
          const saved = savedByVariant.get(variantId);
          return saved !== undefined && saved !== quantity;
        }),
      ),
    );
    // Cart versions change after deletion, reload, or a successful write. Keep only edits that
    // still differ from the corresponding saved row; deleted rows cannot leave orphan drafts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart?.version, cart?.cartId]);

  function setDraftQuantity(variantId: string, quantity: string) {
    clearLineError(variantId);
    setDrafts((current) => {
      const saved = savedByVariant.get(variantId);
      if (quantity === saved) {
        const next = { ...current };
        delete next[variantId];
        return next;
      }
      return { ...current, [variantId]: quantity };
    });
  }

  async function saveDrafts() {
    if (!cart || hasInvalidDraft || isSaving || dirtyItems.length === 0) return;
    const result = await saveItems(
      dirtyItems.map((item) => ({
        variantId: item.variantId,
        quantity: drafts[item.variantId],
      })),
    );
    if (result.ok) setDrafts({});
  }

  async function deleteItem(variantId: string) {
    const result = await removeItem(variantId);
    if (result.ok) {
      setDrafts((current) => {
        const next = { ...current };
        delete next[variantId];
        return next;
      });
    }
    return result;
  }

  return (
    <div className="mx-auto max-w-screen-xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SectionHeading
          icon={<ShoppingBag className="size-4" />}
          title={t('page.title')}
          titleId="cart-heading"
          description={t('page.description')}
          level="h1"
          className="mb-0"
        />
        <Link
          to="/products"
          className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-forest underline decoration-line-accent underline-offset-4 hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> {t('page.continueShopping')}
        </Link>
      </div>

      <div className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:gap-10">
        <section ref={sectionRef} tabIndex={-1} aria-labelledby="cart-heading" className="min-w-0">
          {status === 'loading' && (
            <div className="border-y border-line py-10 text-center text-sm text-secondary-text">
              <LoadingStatus>{t('page.loading')}</LoadingStatus>
              {t('page.loading')}
            </div>
          )}
          {error && Object.keys(lineErrors).length === 0 && (
            <FormMessage
              title={t('page.loadErrorTitle')}
              message={error}
              className="mb-4"
              action={
                <Button type="button" variant="outline" onClick={() => void reload()}>
                  {t('page.reload')}
                </Button>
              }
            />
          )}
          {status === 'ready' && cart?.guestContext?.state === 'RESET' && (
            <FormMessage
              title={t('page.guestResetTitle')}
              message={t('page.guestResetMessage')}
              className="mb-4"
            />
          )}

          {status === 'ready' && cart && cart.items.length === 0 && (
            <div className="border-y border-line py-10 text-center sm:py-14">
              <h2 className="text-lg font-semibold text-ink">{t('page.emptyTitle')}</h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-secondary-text">
                {t('page.emptyMessage')}
              </p>
              <Button asChild className="mt-5">
                <Link to="/products">{t('page.exploreProducts')}</Link>
              </Button>
            </div>
          )}

          {status === 'ready' && cart && cart.items.length > 0 && (
            <>
              <p className="mb-2 text-sm text-secondary-text" aria-live="polite">
                {t('page.itemCount', { count: count.toString() })}
              </p>
              <ul aria-label={t('page.itemsAria')} className="m-0 list-none p-0">
                {cart.items.map((item) => (
                  <CartLine
                    key={item.variantId}
                    item={item}
                    quantity={drafts[item.variantId] ?? item.quantity}
                    disabled={status !== 'ready'}
                    saving={savingVariants.has(item.variantId)}
                    lineError={lineErrors[item.variantId]}
                    onQuantity={(quantity) => setDraftQuantity(item.variantId, quantity)}
                    onRemove={() => deleteItem(item.variantId)}
                    onReload={reload}
                  />
                ))}
              </ul>
              <div className="mt-5 grid justify-items-start gap-3">
                {isSaving && (
                  <p className="m-0 text-sm text-secondary-text" role="status" aria-live="polite">
                    {t('page.updating')}
                  </p>
                )}
                {error && Object.keys(lineErrors).length > 0 && (
                  <FormMessage title={t('page.updateErrorTitle')} message={error} />
                )}
                {isDirty && (
                  <p className="m-0 text-sm font-medium text-forest" role="status" aria-live="polite">
                    {t('page.unsavedChanges')}
                  </p>
                )}
                {isDirty && <p className="m-0 text-sm text-secondary-text">{t('page.unsavedHint')}</p>}
                <Button
                  type="button"
                  className="w-full sm:w-fit"
                  onClick={() => void saveDrafts()}
                  disabled={!isDirty || hasInvalidDraft || isSaving}
                >
                  {isSaving ? t('page.updatingCart') : t('page.updateCart')}
                </Button>
              </div>
            </>
          )}
        </section>

        <aside aria-label={t('page.summaryAria')} className="h-fit border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-ink">{t('page.summaryTitle')}</h2>
          <p className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4 text-sm">
            <span>{t('page.subtotalLabel')}</span>
            <strong className="text-base text-ink">
              {cart
                ? subtotalHasNoPricedLines
                  ? t('page.subtotalIncomplete')
                  : formatVnd(cart.eligibleSubtotalVnd)
                : t('page.subtotalNotReady')}
            </strong>
          </p>
          {cart && cart.excludedUnavailableCount > 0 && (
            <p className="mt-3 text-sm leading-6 text-secondary-text">
              {t('page.excludedLinesNote', { count: cart.excludedUnavailableCount })}
            </p>
          )}
          <p className="mt-3 text-xs leading-5 text-secondary-text">{t('page.disclaimer')}</p>
          {status === 'ready' &&
            cart &&
            cart.items.length > 0 &&
            (canCheckout ? (
              <Button asChild className="mt-4 w-full">
                <Link to="/checkout">{t('page.checkout')}</Link>
              </Button>
            ) : (
              <div className="mt-4 grid gap-2">
                <Button
                  ref={loginTriggerRef}
                  type="button"
                  className="w-full"
                  aria-haspopup="dialog"
                  aria-expanded={loginOpen}
                  onClick={() => setLoginOpen(true)}
                >
                  {t('page.loginToCheckout')}
                </Button>
                <p className="m-0 text-xs leading-5 text-secondary-text">{t('page.loginHint')}</p>
                <LoginRequiredDialog
                  open={loginOpen}
                  title={t('page.loginDialogTitle')}
                  description={t('page.loginDialogDescription')}
                  impact={t('page.loginDialogImpact')}
                  returnTo="/checkout"
                  triggerRef={loginTriggerRef}
                  fallbackFocusRef={sectionRef}
                  onOpenChange={setLoginOpen}
                />
              </div>
            ))}
          <Button asChild variant="outline" className="mt-5 w-full">
            <Link to="/products">{t('page.continueShoppingSecondary')}</Link>
          </Button>
        </aside>
      </div>
      <UnsavedNavigationDialog
        open={navigationGuard.pendingNavigation !== null}
        title={t('page.unsavedDialogTitle')}
        details={t('page.unsavedDialogDetails')}
        triggerRef={navigationGuard.triggerRef}
        fallbackFocusRef={sectionRef}
        onStay={navigationGuard.stay}
        onLeave={navigationGuard.leave}
      />
    </div>
  );
}
