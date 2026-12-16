import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AuthApiError, deleteCartItem, getCart, putCartItem, putCartItems, type CartDto } from '../api';
import { useAuth } from '../auth/AuthProvider';
import { useToast } from '../components/ToastProvider';
import i18n from '../i18n';

type CartStatus = 'loading' | 'ready' | 'error';
interface CartMutationOutcome {
  ok: boolean;
  code?: string;
}

interface CartContextValue {
  status: CartStatus;
  cart: CartDto | null;
  error: string;
  clearLineError: (variantId: string) => void;
  lineErrors: Readonly<Record<string, string>>;
  savingVariants: ReadonlySet<string>;
  drawerOpen: boolean;
  addFailure: { variantId: string; code?: string; details?: unknown } | null;
  openCartDrawer: (trigger?: HTMLElement) => void;
  closeCartDrawer: () => void;
  restoreCartFocus: () => void;
  reload: () => Promise<void>;
  addItem: (variantId: string, quantity: string, trigger?: HTMLElement) => Promise<CartMutationOutcome>;
  setQuantity: (variantId: string, quantity: string) => Promise<CartMutationOutcome>;
  saveItems: (items: Array<{ variantId: string; quantity: string }>) => Promise<CartMutationOutcome>;
  removeItem: (variantId: string) => Promise<CartMutationOutcome>;
}

const CartContext = createContext<CartContextValue | null>(null);

function errorMessage(error: unknown): string {
  if (error instanceof AuthApiError) return error.message;
  return i18n.t('cart:provider.updateFailed');
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, user } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState<CartStatus>('loading');
  const [cart, setCart] = useState<CartDto | null>(null);
  const [cartOwnerIdentity, setCartOwnerIdentity] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [savingCounts, setSavingCounts] = useState<Record<string, number>>({});
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [addFailure, setAddFailure] = useState<CartContextValue['addFailure']>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);
  const loadGeneration = useRef(0);
  const inFlightLoads = useRef(new Map<string, Promise<CartDto>>());
  const mutationQueue = useRef<Promise<void>>(Promise.resolve());
  const mutationSequence = useRef(0);
  const identityRef = useRef<string | null>(null);
  const cartSnapshotRef = useRef<{ identity: string | null; cart: CartDto | null }>({
    identity: null,
    cart: null,
  });
  const identity =
    authStatus === 'signed-out'
      ? 'GUEST'
      : authStatus === 'signed-in' && user?.role === 'CUSTOMER'
        ? `CUSTOMER:${user.id}`
        : null;
  const currentCart = identity && cartOwnerIdentity === identity ? cart : null;
  const currentStatus =
    authStatus === 'loading'
      ? 'loading'
      : authStatus === 'error'
        ? 'error'
        : authStatus === 'signed-in' && user?.role !== 'CUSTOMER'
          ? 'ready'
          : cartOwnerIdentity === identity
            ? status
            : 'loading';

  useLayoutEffect(() => {
    identityRef.current = identity;
    if (cartSnapshotRef.current.identity !== identity) {
      cartSnapshotRef.current = { identity, cart: currentCart };
    } else if (
      currentCart &&
      (!cartSnapshotRef.current.cart || currentCart.version >= cartSnapshotRef.current.cart.version)
    ) {
      cartSnapshotRef.current = { identity, cart: currentCart };
    }
  }, [identity, currentCart]);

  const reload = useCallback(async () => {
    if (!identity) return;
    const generation = ++loadGeneration.current;
    setStatus('loading');
    setError('');
    let pending: Promise<CartDto> | undefined;
    try {
      pending = inFlightLoads.current.get(identity);
      if (!pending) {
        pending = getCart();
        inFlightLoads.current.set(identity, pending);
      }
      const current = await pending;
      if (inFlightLoads.current.get(identity) === pending) inFlightLoads.current.delete(identity);
      if (generation !== loadGeneration.current) return;
      if (
        (identity === 'GUEST' && current.owner !== 'GUEST') ||
        (identity.startsWith('CUSTOMER:') && current.owner !== 'CUSTOMER')
      ) {
        throw new AuthApiError(i18n.t('cart:provider.invalidContext'), 0, 'INVALID_RESPONSE');
      }
      const latestSnapshot =
        cartSnapshotRef.current.identity === identity ? cartSnapshotRef.current.cart : null;
      const resolvedCart =
        latestSnapshot && latestSnapshot.version > current.version ? latestSnapshot : current;
      cartSnapshotRef.current = { identity, cart: resolvedCart };
      setCart(resolvedCart);
      setCartOwnerIdentity(identity);
      setStatus('ready');
      setError('');
      setLineErrors({});
    } catch (reason) {
      if (pending && inFlightLoads.current.get(identity) === pending) inFlightLoads.current.delete(identity);
      if (generation !== loadGeneration.current) return;
      cartSnapshotRef.current = { identity, cart: null };
      setCart(null);
      setCartOwnerIdentity(identity);
      setStatus('error');
      setError(errorMessage(reason));
    }
  }, [identity]);

  useEffect(() => {
    loadGeneration.current += 1;
    setCart(null);
    setCartOwnerIdentity(null);
    setError('');
    setLineErrors({});
    setSavingCounts({});
    setDrawerOpen(false);
    setAddFailure(null);
    if (authStatus === 'loading') {
      setStatus('loading');
      return;
    }
    if (authStatus === 'error') {
      setStatus('error');
      setError(i18n.t('cart:provider.authUnknown'));
      return;
    }
    if (authStatus === 'signed-in' && user?.role !== 'CUSTOMER') {
      setStatus('ready');
      return;
    }
    void reload();
  }, [authStatus, user?.id, user?.role, reload]);

  const mutate = useCallback(
    (
      kind: 'add' | 'put' | 'delete',
      variantId: string,
      quantity?: string,
      trigger?: HTMLElement,
    ): Promise<CartMutationOutcome> => {
      const requestedIdentity = identity;
      if (!requestedIdentity) return Promise.resolve({ ok: false });
      const requestNumber = ++mutationSequence.current;
      setError('');
      setAddFailure(null);
      setLineErrors((current) => {
        if (!(variantId in current)) return current;
        const next = { ...current };
        delete next[variantId];
        return next;
      });
      setSavingCounts((current) => ({ ...current, [variantId]: (current[variantId] ?? 0) + 1 }));

      const perform = async (): Promise<CartMutationOutcome> => {
        if (identityRef.current !== requestedIdentity) return { ok: false };
        const latest =
          cartSnapshotRef.current.identity === requestedIdentity ? cartSnapshotRef.current.cart : null;
        if (!latest) {
          if (requestNumber === mutationSequence.current) {
            const message = i18n.t('cart:provider.reloadBeforeChange');
            setLineErrors((current) => ({ ...current, [variantId]: message }));
            if (kind === 'add') setError(message);
          }
          return { ok: false };
        }

        try {
          let targetQuantity = quantity;
          if (kind === 'add') {
            const delta = BigInt(quantity ?? '1');
            const existing = latest.items.find((item) => item.variantId === variantId);
            targetQuantity = ((existing ? BigInt(existing.quantity) : 0n) + delta).toString();
          }
          const updated =
            kind === 'delete'
              ? await deleteCartItem({
                  variantId,
                  expectedOwner: latest.owner,
                  expectedCartId: latest.cartId,
                  expectedVersion: latest.version,
                })
              : await putCartItem({
                  variantId,
                  expectedOwner: latest.owner,
                  expectedCartId: latest.cartId,
                  expectedVersion: latest.version,
                  quantity: targetQuantity ?? '1',
                });
          if (identityRef.current !== requestedIdentity) return { ok: false };
          const latestSnapshot =
            cartSnapshotRef.current.identity === requestedIdentity ? cartSnapshotRef.current.cart : null;
          if (latestSnapshot && latestSnapshot.version > updated.version) {
            const message = i18n.t('cart:provider.cartChanged');
            setLineErrors((current) => ({ ...current, [variantId]: message }));
            return { ok: false, code: 'CART_CHANGED' };
          }
          cartSnapshotRef.current = { identity: requestedIdentity, cart: updated };
          setCart(updated);
          setCartOwnerIdentity(requestedIdentity);
          setStatus('ready');
          setError('');
          setLineErrors((current) => {
            if (!(variantId in current)) return current;
            const next = { ...current };
            delete next[variantId];
            return next;
          });
          if (kind === 'add') {
            if (trigger) drawerTriggerRef.current = trigger;
            setDrawerOpen(true);
          }
          if (requestNumber === mutationSequence.current) {
            const message = i18n.t(
              `cart:provider.${kind === 'delete' ? 'removed' : kind === 'add' ? 'added' : 'updated'}` as never,
            );
            toast.success({ title: i18n.t('cart:provider.toastTitle'), message });
          }
          return { ok: true };
        } catch (reason) {
          if (identityRef.current === requestedIdentity && requestNumber === mutationSequence.current) {
            const message = errorMessage(reason);
            setLineErrors((current) => ({ ...current, [variantId]: message }));
            if (kind === 'add') {
              setError(message);
              setAddFailure(
                reason instanceof AuthApiError
                  ? { variantId, code: reason.code, details: reason.details }
                  : { variantId },
              );
            }
          }
          return { ok: false, code: reason instanceof AuthApiError ? reason.code : undefined };
        }
      };

      const queued = mutationQueue.current.then(perform, perform);
      mutationQueue.current = queued.then(
        () => undefined,
        () => undefined,
      );
      return queued.finally(() => {
        setSavingCounts((current) => {
          const remaining = (current[variantId] ?? 1) - 1;
          if (remaining > 0) return { ...current, [variantId]: remaining };
          const next = { ...current };
          delete next[variantId];
          return next;
        });
      });
    },
    [identity, toast],
  );

  const addItem = useCallback(
    (variantId: string, quantity: string, trigger?: HTMLElement) =>
      mutate('add', variantId, quantity, trigger),
    [mutate],
  );
  const setQuantity = useCallback(
    (variantId: string, quantity: string) => mutate('put', variantId, quantity),
    [mutate],
  );
  const removeItem = useCallback((variantId: string) => mutate('delete', variantId), [mutate]);
  const saveItems = useCallback(
    (items: Array<{ variantId: string; quantity: string }>): Promise<CartMutationOutcome> => {
      const requestedIdentity = identity;
      const variants = [...new Set(items.map((item) => item.variantId))];
      if (!requestedIdentity || !items.length || variants.length !== items.length)
        return Promise.resolve({ ok: false });
      const requestNumber = ++mutationSequence.current;
      setError('');
      setAddFailure(null);
      setLineErrors((current) => {
        const next = { ...current };
        variants.forEach((variantId) => {
          delete next[variantId];
        });
        return next;
      });
      setSavingCounts((current) => {
        const next = { ...current };
        variants.forEach((variantId) => {
          next[variantId] = (next[variantId] ?? 0) + 1;
        });
        return next;
      });

      const perform = async (): Promise<CartMutationOutcome> => {
        if (identityRef.current !== requestedIdentity) return { ok: false, code: 'CART_CONTEXT_CHANGED' };
        const latest =
          cartSnapshotRef.current.identity === requestedIdentity ? cartSnapshotRef.current.cart : null;
        if (!latest) {
          const message = i18n.t('cart:provider.reloadBeforeSave');
          setLineErrors((current) => ({
            ...current,
            ...Object.fromEntries(variants.map((variantId) => [variantId, message])),
          }));
          return { ok: false };
        }
        try {
          const updated = await putCartItems({
            expectedOwner: latest.owner,
            expectedCartId: latest.cartId,
            expectedVersion: latest.version,
            items,
          });
          if (identityRef.current !== requestedIdentity) return { ok: false, code: 'CART_CONTEXT_CHANGED' };
          const latestSnapshot =
            cartSnapshotRef.current.identity === requestedIdentity ? cartSnapshotRef.current.cart : null;
          if (latestSnapshot && latestSnapshot.version > updated.version) {
            throw new AuthApiError(i18n.t('cart:provider.cartChanged'), 409, 'CART_CHANGED');
          }
          cartSnapshotRef.current = { identity: requestedIdentity, cart: updated };
          setCart(updated);
          setCartOwnerIdentity(requestedIdentity);
          setStatus('ready');
          setError('');
          setLineErrors((current) => {
            const next = { ...current };
            variants.forEach((variantId) => {
              delete next[variantId];
            });
            return next;
          });
          if (requestNumber === mutationSequence.current)
            toast.success({
              title: i18n.t('cart:provider.toastTitle'),
              message: i18n.t('cart:provider.updated'),
            });
          return { ok: true };
        } catch (reason) {
          const message = errorMessage(reason);
          const details =
            reason instanceof AuthApiError && typeof reason.details === 'object' && reason.details !== null
              ? (reason.details as { variantId?: unknown })
              : undefined;
          const offendingVariant = typeof details?.variantId === 'string' ? details.variantId : null;
          const rowMessage = message;
          setLineErrors((current) => ({
            ...current,
            ...Object.fromEntries(
              variants.map((variantId) => [
                variantId,
                offendingVariant && variantId !== offendingVariant
                  ? i18n.t('cart:provider.lineBlockedByOther')
                  : rowMessage,
              ]),
            ),
          }));
          if (requestNumber === mutationSequence.current) setError(message);
          return { ok: false, code: reason instanceof AuthApiError ? reason.code : undefined };
        }
      };

      const queued = mutationQueue.current.then(perform, perform);
      mutationQueue.current = queued.then(
        () => undefined,
        () => undefined,
      );
      return queued.finally(() => {
        setSavingCounts((current) => {
          const next = { ...current };
          variants.forEach((variantId) => {
            const remaining = (next[variantId] ?? 1) - 1;
            if (remaining > 0) next[variantId] = remaining;
            else delete next[variantId];
          });
          return next;
        });
      });
    },
    [identity, toast],
  );
  const savingVariants = useMemo(() => new Set(Object.keys(savingCounts)), [savingCounts]);
  const openCartDrawer = useCallback(
    (trigger?: HTMLElement) => {
      if (trigger) drawerTriggerRef.current = trigger;
      setDrawerOpen(true);
      void reload();
    },
    [reload],
  );
  const closeCartDrawer = useCallback(() => setDrawerOpen(false), []);
  const restoreCartFocus = useCallback(() => {
    drawerTriggerRef.current?.focus();
  }, []);

  const clearLineError = useCallback(
    (variantId: string) => {
      if (!lineErrors[variantId]) return;
      const next = { ...lineErrors };
      delete next[variantId];
      setLineErrors(next);
      if (Object.keys(next).length === 0) setError('');
    },
    [lineErrors],
  );

  const value = useMemo(
    () => ({
      status: currentStatus,
      cart: currentCart,
      error,
      lineErrors,
      clearLineError,
      savingVariants,
      drawerOpen,
      addFailure,
      openCartDrawer,
      closeCartDrawer,
      restoreCartFocus,
      reload,
      addItem,
      setQuantity,
      saveItems,
      removeItem,
    }),
    [
      currentStatus,
      currentCart,
      error,
      lineErrors,
      clearLineError,
      savingVariants,
      drawerOpen,
      addFailure,
      openCartDrawer,
      closeCartDrawer,
      restoreCartFocus,
      reload,
      addItem,
      setQuantity,
      saveItems,
      removeItem,
    ],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used within CartProvider.');
  return context;
}
