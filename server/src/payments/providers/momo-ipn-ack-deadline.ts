export const MOMO_IPN_RESPONSE_BUDGET_MS = 14_000;

export type MomoIpnWorkOutcome<T> =
  | { status: 'COMPLETED'; value: T }
  | { status: 'FAILED' }
  | { status: 'TIMEOUT' };

/** Leave one second of transport/headroom inside MoMo's 15-second acknowledgement window. */
export async function awaitMomoIpnWork<T>(
  work: Promise<T>,
  budgetMs = MOMO_IPN_RESPONSE_BUDGET_MS,
): Promise<MomoIpnWorkOutcome<T>> {
  if (!Number.isSafeInteger(budgetMs) || budgetMs < 1 || budgetMs > MOMO_IPN_RESPONSE_BUDGET_MS) {
    throw new RangeError('MoMo IPN work budget must be between 1 and 14000 milliseconds.');
  }

  let timeout: ReturnType<typeof setTimeout> | undefined;
  const result = Promise.resolve(work).then(
    (value) => ({ status: 'COMPLETED' as const, value }),
    () => ({ status: 'FAILED' as const }),
  );
  const deadline = new Promise<{ status: 'TIMEOUT' }>((resolve) => {
    timeout = setTimeout(() => resolve({ status: 'TIMEOUT' }), budgetMs);
  });

  try {
    return await Promise.race([result, deadline]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
