import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AuthApiError, mergeCustomerRecentlyViewed } from '../api';
import { useAuth } from '../auth/AuthProvider';
import i18n from '../i18n';
import {
  beginGuestHistorySync,
  canReadGuestHistoryStorage,
  getActiveGuestHistory,
  getBrowserGuestHistoryStorage,
  getPendingGuestHistoryForCustomer,
} from './guest-history';
import { acknowledgeGuestHistoryIfCurrent } from './recent-history-sync';

interface SyncContextValue {
  status: 'idle' | 'syncing' | 'error';
  message: string;
  retry: () => void;
}

const SyncContext = createContext<SyncContextValue>({ status: 'idle', message: '', retry: () => undefined });

export function RecentlyViewedSyncProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, user, sessionGeneration, isCurrentCustomerSession } = useAuth();
  const [status, setStatus] = useState<SyncContextValue['status']>('idle');
  const [message, setMessage] = useState('');
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (authStatus !== 'signed-in' || user?.role !== 'CUSTOMER') {
      setStatus('idle');
      setMessage('');
      return;
    }
    let cancelled = false;
    const customerId = user.id;
    const captured = { status: 'signed-in' as const, customerId, generation: sessionGeneration };
    const storage = getBrowserGuestHistoryStorage();
    if (!storage) {
      setStatus('error');
      setMessage(i18n.t('catalog:recent.syncStorageDisabled'));
      return;
    }
    if (!canReadGuestHistoryStorage(storage)) {
      setStatus('error');
      setMessage(i18n.t('catalog:recent.syncStorageUnreadable'));
      return;
    }

    const sync = async () => {
      setStatus('syncing');
      setMessage(i18n.t('catalog:recent.syncProgress'));
      try {
        while (!cancelled && isCurrentCustomerSession(captured.generation, customerId)) {
          const pending = getPendingGuestHistoryForCustomer(storage, customerId);
          const active = pending ? [] : getActiveGuestHistory(storage);
          const snapshot = pending ?? (active.length > 0 ? beginGuestHistorySync(storage, customerId) : null);
          if (!snapshot && active.length > 0) throw new Error(i18n.t('catalog:recent.syncSnapshotError'));
          if (!snapshot) break;
          const response = await mergeCustomerRecentlyViewed({
            syncAttemptId: snapshot.syncAttemptId,
            targetCustomerId: snapshot.targetCustomerId,
            items: snapshot.entries,
          });
          if (cancelled || !isCurrentCustomerSession(captured.generation, customerId)) return;
          if (
            !acknowledgeGuestHistoryIfCurrent(storage, snapshot, response, captured, {
              status: 'signed-in',
              customerId,
              generation: sessionGeneration,
            })
          ) {
            setStatus('error');
            setMessage(i18n.t('catalog:recent.syncSessionMismatch'));
            return;
          }
          window.dispatchEvent(new Event('recent-history-updated'));
        }
        if (!cancelled) {
          setStatus('idle');
          setMessage('');
        }
      } catch (error) {
        if (!cancelled) {
          setStatus('error');
          setMessage(error instanceof AuthApiError ? error.message : i18n.t('catalog:recent.syncFallback'));
        }
      }
    };
    void sync();
    return () => {
      cancelled = true;
    };
  }, [authStatus, user?.id, user?.role, sessionGeneration, isCurrentCustomerSession, retryToken]);

  const retry = useCallback(() => setRetryToken((value) => value + 1), []);
  const value = useMemo(() => ({ status, message, retry }), [status, message, retry]);
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useRecentlyViewedSync(): SyncContextValue {
  return useContext(SyncContext);
}
