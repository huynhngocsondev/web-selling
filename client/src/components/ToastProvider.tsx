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
import ToastViewport from './ToastViewport';
import {
  createToastId,
  dequeueToast,
  enqueueToast,
  markToastExiting,
  normalizeToastInput,
  remainingMs,
  TOAST_DURATION_MS,
  TOAST_EXIT_MS,
  type ToastInput,
  type ToastInteraction,
  type ToastItemData,
  type ToastOptions,
  type ToastState,
  type ToastVariant,
} from './toast-core';

export type { ToastInput, ToastOptions, ToastVariant } from './toast-core';

type ToastCall = {
  (title: string, message: string): void;
  (input: ToastInput): void;
};

type ToastApi = {
  show: (options: ToastOptions) => void;
  success: ToastCall;
  error: ToastCall;
  warning: ToastCall;
  info: ToastCall;
};

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ToastState>({ visible: [], queued: [] });
  const sequence = useRef(0);
  const holdTimers = useRef(new Map<string, number>());
  const exitTimers = useRef(new Map<string, number>());
  const startedAt = useRef(new Map<string, number>());
  const durations = useRef(new Map<string, number>());
  const remaining = useRef(new Map<string, number>());
  const locks = useRef(new Map<string, Set<ToastInteraction>>());

  const clearHoldTimer = useCallback((id: string) => {
    const timer = holdTimers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    holdTimers.current.delete(id);
  }, []);

  const removeNow = useCallback(
    (id: string) => {
      clearHoldTimer(id);
      const exit = exitTimers.current.get(id);
      if (exit !== undefined) window.clearTimeout(exit);
      exitTimers.current.delete(id);
      startedAt.current.delete(id);
      durations.current.delete(id);
      remaining.current.delete(id);
      locks.current.delete(id);
      setState((current) => dequeueToast(current, id));
    },
    [clearHoldTimer],
  );

  const dismiss = useCallback(
    (id: string) => {
      clearHoldTimer(id);
      if (exitTimers.current.has(id)) return;
      setState((current) => markToastExiting(current, id));
      const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : TOAST_EXIT_MS;
      exitTimers.current.set(
        id,
        window.setTimeout(() => removeNow(id), delay),
      );
    },
    [clearHoldTimer, removeNow],
  );

  const scheduleHold = useCallback(
    (id: string, duration: number) => {
      clearHoldTimer(id);
      durations.current.set(id, duration);
      startedAt.current.set(id, Date.now());
      holdTimers.current.set(
        id,
        window.setTimeout(() => dismiss(id), duration),
      );
    },
    [clearHoldTimer, dismiss],
  );

  // Một toast chỉ bắt đầu đếm khi nó thực sự nằm trong viewport.
  // Toast nằm trong hàng đợi chưa có timer, nên không thể bị timer cũ đóng nhầm.
  useEffect(() => {
    state.visible.forEach((item) => {
      if (item.phase === 'exit') {
        clearHoldTimer(item.id);
        return;
      }
      if (locks.current.has(item.id) || holdTimers.current.has(item.id)) return;
      const duration = remaining.current.get(item.id) ?? TOAST_DURATION_MS[item.variant ?? 'info'];
      scheduleHold(item.id, duration);
    });
  }, [state.visible, clearHoldTimer, scheduleHold]);

  const holdStart = useCallback(
    (id: string, lock: ToastInteraction) => {
      const current = locks.current.get(id) ?? new Set<ToastInteraction>();
      const wasEmpty = current.size === 0;
      current.add(lock);
      locks.current.set(id, current);
      if (!wasEmpty) return;
      const start = startedAt.current.get(id);
      if (start !== undefined) {
        remaining.current.set(id, remainingMs(start, durations.current.get(id) ?? TOAST_DURATION_MS.info));
      }
      clearHoldTimer(id);
    },
    [clearHoldTimer],
  );

  const holdEnd = useCallback(
    (id: string, lock: ToastInteraction) => {
      const current = locks.current.get(id);
      if (!current) return;
      current.delete(lock);
      if (current.size > 0) return;
      locks.current.delete(id);
      const duration = remaining.current.get(id);
      if (duration === undefined) return;
      remaining.current.delete(id);
      if (duration > 0) scheduleHold(id, duration);
      else dismiss(id);
    },
    [scheduleHold, dismiss],
  );

  const show = useCallback((options: ToastOptions) => {
    const item: ToastItemData = {
      ...options,
      variant: options.variant ?? 'info',
      id: createToastId(++sequence.current),
      phase: 'enter',
    };
    setState((current) => enqueueToast(current, item));
  }, []);

  useEffect(
    () => () => {
      holdTimers.current.forEach((timer) => window.clearTimeout(timer));
      exitTimers.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  const api = useMemo<ToastApi>(() => {
    const makeCaller = (variant: ToastVariant): ToastCall => {
      const call = (titleOrInput: string | ToastInput, message?: string) => {
        show({ ...normalizeToastInput(titleOrInput, message), variant });
      };
      return call as ToastCall;
    };
    return {
      show,
      success: makeCaller('success'),
      error: makeCaller('error'),
      warning: makeCaller('warning'),
      info: makeCaller('info'),
    };
  }, [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastViewport toasts={state.visible} onDismiss={dismiss} onHoldStart={holdStart} onHoldEnd={holdEnd} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast phải được dùng bên trong ToastProvider.');
  return context;
}
