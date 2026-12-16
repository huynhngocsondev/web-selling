import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  addCustomerWishlistItem,
  AuthApiError,
  getCustomerWishlistStatus,
  removeCustomerWishlistItem,
} from '../api';
import { useAuth } from '../auth/AuthProvider';
import i18n from '../i18n';

interface WishlistContextValue {
  productIds: ReadonlySet<string>;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string;
  ensureProduct: (productId: string) => void;
  releaseProduct: (productId: string) => void;
  isChecking: (productId: string) => boolean;
  toggle: (productId: string, isSaved: boolean) => Promise<void>;
  refresh: () => Promise<void>;
}

const WishlistContext = createContext<WishlistContextValue | null>(null);

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, user, sessionGeneration, isCurrentCustomerSession } = useAuth();
  const [saved, setSaved] = useState<{ ownerId: string | null; productIds: Set<string> }>(() => ({
    ownerId: null,
    productIds: new Set(),
  }));
  const [checked, setChecked] = useState<{ ownerId: string | null; productIds: Set<string> }>(() => ({
    ownerId: null,
    productIds: new Set(),
  }));
  const [queuedIds, setQueuedIds] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState<WishlistContextValue['status']>('idle');
  const [error, setError] = useState('');
  const knownProductIds = useRef(new Set<string>());
  const productReferenceCounts = useRef(new Map<string, number>());
  const productIds = useMemo(
    () =>
      authStatus === 'signed-in' && user?.role === 'CUSTOMER' && saved.ownerId === user.id
        ? saved.productIds
        : new Set<string>(),
    [authStatus, user?.id, user?.role, saved],
  );
  const checkedIds = useMemo(
    () =>
      authStatus === 'signed-in' && user?.role === 'CUSTOMER' && checked.ownerId === user.id
        ? checked.productIds
        : new Set<string>(),
    [authStatus, user?.id, user?.role, checked],
  );
  const checkedIdsRef = useRef(checkedIds);
  const queuedIdsRef = useRef(queuedIds);
  checkedIdsRef.current = checkedIds;
  queuedIdsRef.current = queuedIds;

  const refresh = useCallback(async () => {
    if (authStatus !== 'signed-in' || user?.role !== 'CUSTOMER') {
      setSaved({ ownerId: null, productIds: new Set() });
      setChecked({ ownerId: null, productIds: new Set() });
      setQueuedIds(new Set());
      knownProductIds.current.clear();
      productReferenceCounts.current.clear();
      setStatus('idle');
      setError('');
      return;
    }
    setChecked({ ownerId: user.id, productIds: new Set() });
    setSaved({ ownerId: user.id, productIds: new Set() });
    setQueuedIds(new Set(knownProductIds.current));
    setStatus('loading');
  }, [authStatus, user?.id, user?.role]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const ensureProduct = useCallback(
    (productId: string) => {
      if (authStatus !== 'signed-in' || user?.role !== 'CUSTOMER') return;
      productReferenceCounts.current.set(productId, (productReferenceCounts.current.get(productId) ?? 0) + 1);
      knownProductIds.current.add(productId);
      if (checkedIdsRef.current.has(productId) || queuedIdsRef.current.has(productId)) return;
      setQueuedIds((current) => new Set(current).add(productId));
      setStatus('loading');
      setError('');
    },
    [authStatus, user?.role],
  );

  const releaseProduct = useCallback((productId: string) => {
    const count = productReferenceCounts.current.get(productId) ?? 0;
    if (count > 1) {
      productReferenceCounts.current.set(productId, count - 1);
      return;
    }
    productReferenceCounts.current.delete(productId);
    knownProductIds.current.delete(productId);
    setQueuedIds((current) => {
      const next = new Set(current);
      next.delete(productId);
      return next;
    });
    setChecked((current) => {
      if (!current.productIds.has(productId)) return current;
      const next = new Set(current.productIds);
      next.delete(productId);
      return { ...current, productIds: next };
    });
    setSaved((current) => {
      if (!current.productIds.has(productId)) return current;
      const next = new Set(current.productIds);
      next.delete(productId);
      return { ...current, productIds: next };
    });
  }, []);

  useEffect(() => {
    if (authStatus !== 'signed-in' || user?.role !== 'CUSTOMER' || queuedIds.size === 0) return;
    let cancelled = false;
    const customerId = user.id;
    const generation = sessionGeneration;
    const batch = [...queuedIds].slice(0, 50);
    void getCustomerWishlistStatus(batch)
      .then((result) => {
        if (cancelled || !isCurrentCustomerSession(generation, customerId)) return;
        setSaved((current) => {
          const next = new Set(current.ownerId === customerId ? current.productIds : []);
          for (const item of result.items) {
            if (item.saved) next.add(item.productId);
            else next.delete(item.productId);
          }
          return { ownerId: customerId, productIds: next };
        });
        setChecked((current) => {
          const next = new Set(current.ownerId === customerId ? current.productIds : []);
          batch.forEach((productId) => next.add(productId));
          return { ownerId: customerId, productIds: next };
        });
        setQueuedIds((current) => {
          const next = new Set(current);
          batch.forEach((productId) => next.delete(productId));
          return next;
        });
        setError('');
        if (queuedIds.size <= batch.length) setStatus('ready');
      })
      .catch((reason: unknown) => {
        if (cancelled || !isCurrentCustomerSession(generation, customerId)) return;
        setQueuedIds((current) => {
          const next = new Set(current);
          batch.forEach((productId) => next.delete(productId));
          return next;
        });
        setStatus('error');
        setError(
          reason instanceof AuthApiError ? reason.message : i18n.t('catalog:detailParts.favoriteStateError'),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [authStatus, user?.id, user?.role, queuedIds, sessionGeneration, isCurrentCustomerSession]);

  const isChecking = useCallback(
    (productId: string) =>
      authStatus === 'signed-in' &&
      user?.role === 'CUSTOMER' &&
      (checked.ownerId !== user.id || !checkedIds.has(productId)) &&
      status !== 'error',
    [authStatus, user?.id, user?.role, checked.ownerId, checkedIds, status],
  );

  const toggle = useCallback(
    async (productId: string, isSaved: boolean) => {
      setError('');
      if (isSaved) await removeCustomerWishlistItem(productId);
      else await addCustomerWishlistItem(productId);
      setSaved((current) => {
        const next = new Set(current.ownerId === user?.id ? current.productIds : []);
        if (isSaved) next.delete(productId);
        else next.add(productId);
        return { ownerId: user?.id ?? null, productIds: next };
      });
      setChecked((current) => {
        const next = new Set(current.ownerId === user?.id ? current.productIds : []);
        next.add(productId);
        return { ownerId: user?.id ?? null, productIds: next };
      });
      setStatus('ready');
    },
    [user?.id],
  );

  const value = useMemo(
    () => ({ productIds, status, error, ensureProduct, releaseProduct, isChecking, toggle, refresh }),
    [productIds, status, error, ensureProduct, releaseProduct, isChecking, toggle, refresh],
  );
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist(): WishlistContextValue {
  const context = useContext(WishlistContext);
  if (!context) throw new Error('useWishlist must be used within WishlistProvider.');
  return context;
}
