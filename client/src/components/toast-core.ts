export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export type ToastInput = {
  title: string;
  message: string;
};

export type ToastOptions = ToastInput & {
  variant?: ToastVariant;
};

export type ToastItemData = ToastOptions & {
  id: string;
  phase: 'enter' | 'exit';
};

export type ToastState = {
  visible: ToastItemData[];
  queued: ToastItemData[];
};

export type ToastInteraction = 'hover' | 'focus' | 'touch';

/** Thời gian tự đóng tính theo trạng thái, không dùng một mốc chung cho mọi toast. */
export const TOAST_DURATION_MS: Record<ToastVariant, number> = {
  success: 3000,
  info: 4000,
  warning: 5000,
  error: 6000,
};

export const TOAST_ENTER_MS = 300;
export const TOAST_EXIT_MS = 400;
export const TOAST_MAX_VISIBLE = 5;

export function normalizeToastInput(titleOrInput: string | ToastInput, message?: string): ToastInput {
  return typeof titleOrInput === 'string'
    ? { title: titleOrInput, message: message ?? '' }
    : titleOrInput;
}

/** Toast mới đứng đầu; phần vượt giới hạn vào hàng đợi, vẫn giữ thứ tự mới nhất trước. */
export function enqueueToast(state: ToastState, incoming: ToastItemData): ToastState {
  const combined = [incoming, ...state.visible];
  return {
    visible: combined.slice(0, TOAST_MAX_VISIBLE),
    queued: [...combined.slice(TOAST_MAX_VISIBLE), ...state.queued],
  };
}

/** Khi một toast rời DOM, lấy toast chờ cũ nhất còn lại vào danh sách hiển thị. */
export function dequeueToast(state: ToastState, id: string): ToastState {
  const visible = state.visible.filter((item) => item.id !== id);
  const queued = state.queued.filter((item) => item.id !== id);
  while (visible.length < TOAST_MAX_VISIBLE && queued.length > 0) {
    visible.push(queued.shift()!);
  }
  return { visible, queued };
}

export function markToastExiting(state: ToastState, id: string): ToastState {
  return {
    visible: state.visible.map((item) => item.id === id ? { ...item, phase: 'exit' } : item),
    queued: state.queued.map((item) => item.id === id ? { ...item, phase: 'exit' } : item),
  };
}

/** Thời gian còn lại sau khi tạm dừng vì hover/focus/touch. */
export function remainingMs(startedAt: number, duration: number, now = Date.now()): number {
  return Math.max(0, duration - Math.max(0, now - startedAt));
}

export function createToastId(sequence: number): string {
  return `toast-${sequence}`;
}
