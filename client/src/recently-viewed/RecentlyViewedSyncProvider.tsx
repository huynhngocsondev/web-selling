import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AuthApiError, mergeCustomerRecentlyViewed } from '../api';
import { useAuth } from '../auth/AuthProvider';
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
      setMessage('Trình duyệt chưa cho phép lưu lịch sử xem để đồng bộ. Hãy bật bộ nhớ trang rồi thử lại.');
      return;
    }
    if (!canReadGuestHistoryStorage(storage)) {
      setStatus('error');
      setMessage('Trình duyệt không đọc được lịch sử trên thiết bị này. Dữ liệu vẫn được giữ; hãy kiểm tra quyền bộ nhớ rồi thử lại.');
      return;
    }

    const sync = async () => {
      setStatus('syncing');
      setMessage('Đang đồng bộ lịch sử xem.');
      try {
        while (!cancelled && isCurrentCustomerSession(captured.generation, customerId)) {
          const pending = getPendingGuestHistoryForCustomer(storage, customerId);
          const active = pending ? [] : getActiveGuestHistory(storage);
          const snapshot = pending ?? (active.length > 0 ? beginGuestHistorySync(storage, customerId) : null);
          if (!snapshot && active.length > 0) throw new Error('Chưa lưu được bản lịch sử đồng bộ trên thiết bị. Dữ liệu hiện tại được giữ lại.');
          if (!snapshot) break;
          const response = await mergeCustomerRecentlyViewed({
            syncAttemptId: snapshot.syncAttemptId,
            targetCustomerId: snapshot.targetCustomerId,
            items: snapshot.entries,
          });
          if (cancelled || !isCurrentCustomerSession(captured.generation, customerId)) return;
          if (!acknowledgeGuestHistoryIfCurrent(storage, snapshot, response, captured, {
            status: 'signed-in', customerId, generation: sessionGeneration,
          })) {
            setStatus('error');
            setMessage('Phản hồi đồng bộ không khớp phiên hiện tại. Dữ liệu vẫn được giữ để thử lại.');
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
          setMessage(error instanceof AuthApiError ? error.message : 'Chưa đồng bộ được lịch sử xem. Hãy thử lại.');
        }
      }
    };
    void sync();
    return () => { cancelled = true; };
  }, [authStatus, user?.id, user?.role, sessionGeneration, isCurrentCustomerSession, retryToken]);

  const retry = useCallback(() => setRetryToken((value) => value + 1), []);
  const value = useMemo(() => ({ status, message, retry }), [status, message, retry]);
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useRecentlyViewedSync(): SyncContextValue {
  return useContext(SyncContext);
}
