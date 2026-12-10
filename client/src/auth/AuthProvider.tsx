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
  AuthApiError,
  clearAuthMemory,
  getCurrentAccount,
  loginAccount,
  logoutAccount,
  registerAccount,
  subscribeToAuthInvalidation,
  type AuthAccount,
} from '../api';
import i18n from '../i18n';

export type AuthStatus = 'loading' | 'signed-out' | 'signed-in' | 'error';

const AUTH_CHANNEL_NAME = 'webselling-auth-state';
const AUTH_INSTANCE_ID = globalThis.crypto?.randomUUID?.() ?? `auth-${Math.random().toString(36).slice(2)}`;

function broadcastAuthChange(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
  channel.postMessage({ type: 'AUTH_CHANGED', sourceId: AUTH_INSTANCE_ID });
  channel.close();
}

interface AuthContextValue {
  status: AuthStatus;
  user: AuthAccount | null;
  message: string;
  sessionGeneration: number;
  isCurrentCustomerSession: (generation: number, customerId: string) => boolean;
  login: (input: { email: string; password: string }) => Promise<void>;
  register: (input: { email: string; displayName: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  refreshCurrentAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthAccount | null>(null);
  const [message, setMessage] = useState('');
  const [sessionGeneration, setSessionGeneration] = useState(0);
  const sessionGenerationRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(null);
  const hadAuthenticatedSession = useRef(false);
  const suppressBroadcast = useRef(false);

  const advanceSessionGeneration = useCallback(() => {
    sessionGenerationRef.current += 1;
    setSessionGeneration(sessionGenerationRef.current);
    return sessionGenerationRef.current;
  }, []);

  const isCurrentCustomerSession = useCallback(
    (generation: number, customerId: string) =>
      sessionGenerationRef.current === generation && activeUserIdRef.current === customerId,
    [],
  );

  const refreshCurrentAccount = useCallback(async () => {
    try {
      const currentUser = await getCurrentAccount();
      if (activeUserIdRef.current !== currentUser.id) advanceSessionGeneration();
      activeUserIdRef.current = currentUser.id;
      setUser(currentUser);
      hadAuthenticatedSession.current = true;
      setStatus('signed-in');
      setMessage('');
    } catch (error) {
      if (error instanceof AuthApiError && (error.status === 401 || error.status === 404)) {
        const shouldExplainExpiry = hadAuthenticatedSession.current || error.code === 'ACCOUNT_UNAVAILABLE';
        if (activeUserIdRef.current !== null) advanceSessionGeneration();
        activeUserIdRef.current = null;
        hadAuthenticatedSession.current = false;
        clearAuthMemory();
        setUser(null);
        setStatus('signed-out');
        if (shouldExplainExpiry && error.status === 401) {
          setMessage(i18n.t('account:session.expired'));
        } else {
          setMessage('');
        }
        return;
      }

      if (activeUserIdRef.current !== null) advanceSessionGeneration();
      activeUserIdRef.current = null;
      setUser(null);
      setStatus('error');
      setMessage(error instanceof Error ? error.message : i18n.t('account:session.loadErrorFallback'));
    }
  }, [advanceSessionGeneration]);

  useEffect(() => {
    let mounted = true;
    void refreshCurrentAccount().finally(() => {
      if (!mounted) clearAuthMemory();
    });
    return () => {
      mounted = false;
    };
  }, [refreshCurrentAccount]);

  useEffect(() => {
    const revalidateAfterHistoryTraversal = () => {
      setUser(null);
      setStatus('loading');
      setMessage('');
      void refreshCurrentAccount();
    };
    const revalidateAfterPageRestore = (event: PageTransitionEvent) => {
      if (event.persisted) revalidateAfterHistoryTraversal();
    };

    window.addEventListener('popstate', revalidateAfterHistoryTraversal);
    window.addEventListener('pageshow', revalidateAfterPageRestore);
    return () => {
      window.removeEventListener('popstate', revalidateAfterHistoryTraversal);
      window.removeEventListener('pageshow', revalidateAfterPageRestore);
    };
  }, [refreshCurrentAccount]);

  useEffect(() => {
    const unsubscribe = subscribeToAuthInvalidation((code) => {
      const hadSession = hadAuthenticatedSession.current;
      advanceSessionGeneration();
      activeUserIdRef.current = null;
      hadAuthenticatedSession.current = false;
      setUser(null);
      setStatus('signed-out');
      setMessage(hadSession || code === 'ACCOUNT_UNAVAILABLE' ? i18n.t('account:session.expired') : '');
      if (!suppressBroadcast.current) broadcastAuthChange();
      suppressBroadcast.current = false;
    });

    if (typeof BroadcastChannel === 'undefined') return unsubscribe;
    const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (
        typeof event.data !== 'object' ||
        event.data === null ||
        (event.data as { type?: unknown }).type !== 'AUTH_CHANGED'
      )
        return;
      if ((event.data as { sourceId?: unknown }).sourceId === AUTH_INSTANCE_ID) return;
      suppressBroadcast.current = true;
      advanceSessionGeneration();
      activeUserIdRef.current = null;
      hadAuthenticatedSession.current = false;
      clearAuthMemory();
      setUser(null);
      setStatus('loading');
      setMessage('');
      void refreshCurrentAccount().finally(() => {
        suppressBroadcast.current = false;
      });
    };
    return () => {
      unsubscribe();
      channel.close();
    };
  }, [refreshCurrentAccount, advanceSessionGeneration]);

  const login = useCallback(
    async (input: { email: string; password: string }) => {
      const result = await loginAccount(input);
      advanceSessionGeneration();
      activeUserIdRef.current = result.user.id;
      setUser(result.user);
      hadAuthenticatedSession.current = true;
      setStatus('signed-in');
      setMessage('');
      broadcastAuthChange();
    },
    [advanceSessionGeneration],
  );

  const register = useCallback(async (input: { email: string; displayName: string; password: string }) => {
    await registerAccount(input);
  }, []);

  const logout = useCallback(async () => {
    advanceSessionGeneration();
    try {
      await logoutAccount();
      activeUserIdRef.current = null;
      setUser(null);
      hadAuthenticatedSession.current = false;
      setStatus('signed-out');
      setMessage(i18n.t('account:session.signedOut'));
      broadcastAuthChange();
    } catch (error) {
      if (error instanceof AuthApiError && error.status === 401) {
        activeUserIdRef.current = null;
        clearAuthMemory();
        setUser(null);
        hadAuthenticatedSession.current = false;
        setStatus('signed-out');
        setMessage(i18n.t('account:session.expired'));
        return;
      }
      throw error;
    }
  }, [advanceSessionGeneration]);

  const value = useMemo(
    () => ({
      status,
      user,
      message,
      sessionGeneration,
      isCurrentCustomerSession,
      login,
      register,
      logout,
      refreshCurrentAccount,
    }),
    [
      status,
      user,
      message,
      sessionGeneration,
      isCurrentCustomerSession,
      login,
      register,
      logout,
      refreshCurrentAccount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
