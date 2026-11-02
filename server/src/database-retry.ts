export interface DatabaseRetryOptions {
  signal?: AbortSignal;
  initialDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (delayMs: number, signal?: AbortSignal) => Promise<void>;
  onRetry?: (attempt: number, delayMs: number) => void;
}

function delayUnlessAborted(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();

  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, delayMs);
    signal?.addEventListener('abort', finish, { once: true });
    if (signal?.aborted) finish();
  });
}

export async function connectWithRetry(
  connect: () => Promise<boolean>,
  options: DatabaseRetryOptions = {},
): Promise<boolean> {
  const initialDelayMs = options.initialDelayMs ?? 1_000;
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const sleep = options.sleep ?? delayUnlessAborted;
  let delayMs = initialDelayMs;
  let attempt = 0;

  while (!options.signal?.aborted) {
    if (await connect()) return true;
    if (options.signal?.aborted) return false;

    attempt += 1;
    options.onRetry?.(attempt, delayMs);
    await sleep(delayMs, options.signal);
    delayMs = Math.min(delayMs * 2, maxDelayMs);
  }

  return false;
}
