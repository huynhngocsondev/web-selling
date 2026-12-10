import assert from 'node:assert/strict';
import test from 'node:test';
import {
  handoffPaymentAttempt,
  type OrchestratedAttemptStatus,
  type PaymentAttemptSnapshot,
  type PaymentAttemptStore,
} from '../../src/payments/payment-orchestration-service.js';
import type {
  PaymentProvider,
  PaymentProviderSubmissionResult,
} from '../../src/payments/payment-provider.js';

const now = new Date('2026-11-03T12:00:00.000Z');
const paymentDueAt = new Date('2026-11-03T12:15:00.000Z');

class MemoryPaymentAttemptStore implements PaymentAttemptStore {
  transactionOpen = false;
  value: PaymentAttemptSnapshot;

  constructor(status: OrchestratedAttemptStatus = 'READY_TO_SUBMIT') {
    this.value = {
      attemptId: 'TEST_ONLY_ATTEMPT_001',
      orderId: 'TEST_ONLY_ORDER_001',
      paymentId: 'TEST_ONLY_PAYMENT_001',
      method: 'VNPAY',
      status,
      amountVnd: '25110000',
      paymentDueAt,
      version: 0,
      providerRequestReference: null,
      failureCode: null,
    };
  }

  async read(attemptId: string) {
    return attemptId === this.value.attemptId ? { ...this.value } : null;
  }

  async claimForSubmission(attemptId: string, time: Date) {
    if (
      attemptId !== this.value.attemptId ||
      this.value.status !== 'READY_TO_SUBMIT' ||
      time >= this.value.paymentDueAt
    ) {
      return { status: 'UNAVAILABLE' as const, attempt: await this.read(attemptId) };
    }
    this.transactionOpen = true;
    this.value = { ...this.value, status: 'SUBMITTING', version: this.value.version + 1 };
    this.transactionOpen = false;
    return { status: 'CLAIMED' as const, attempt: { ...this.value } };
  }

  async recoverSubmitting(attemptId: string) {
    if (attemptId !== this.value.attemptId || this.value.status !== 'SUBMITTING') return this.read(attemptId);
    this.value = {
      ...this.value,
      status: 'UNKNOWN',
      failureCode: 'HANDOFF_RESULT_UNKNOWN',
      version: this.value.version + 1,
    };
    return { ...this.value };
  }

  async persistSubmissionResult(
    attemptId: string,
    expectedVersion: number,
    _time: Date,
    result: PaymentProviderSubmissionResult,
  ) {
    if (
      attemptId !== this.value.attemptId ||
      this.value.status !== 'SUBMITTING' ||
      this.value.version !== expectedVersion
    )
      return null;
    if (result.status === 'PENDING') {
      this.value = {
        ...this.value,
        status: 'PENDING',
        providerRequestReference: result.providerRequestReference,
        version: this.value.version + 1,
      };
    } else if (result.status === 'FAILED_CONFIRMED') {
      this.value = {
        ...this.value,
        status: 'FAILED_CONFIRMED',
        failureCode: result.failureCode,
        version: this.value.version + 1,
      };
    } else {
      this.value = {
        ...this.value,
        status: 'UNKNOWN',
        failureCode: 'HANDOFF_RESULT_UNKNOWN',
        version: this.value.version + 1,
      };
    }
    return { ...this.value };
  }
}

function provider(
  store: MemoryPaymentAttemptStore,
  result: PaymentProviderSubmissionResult,
  calls: { count: number } = { count: 0 },
): PaymentProvider {
  return {
    method: 'VNPAY',
    async submit(input) {
      calls.count += 1;
      assert.equal(
        store.transactionOpen,
        false,
        'provider I/O must start after the claim transaction commits',
      );
      assert.equal(input.attemptId, store.value.attemptId);
      return result;
    },
  };
}

test('provider handoff starts only after the attempt claim has committed and never means PAID', async () => {
  const store = new MemoryPaymentAttemptStore();
  const result = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now,
    store,
    provider: provider(store, {
      status: 'PENDING',
      providerRequestReference: 'TEST_ONLY_REQUEST_001',
      redirectUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?test=1',
    }),
  });
  assert.equal(result.status, 'HANDOFF_CREATED');
  if (result.status === 'NOT_IMPLEMENTED') return;
  assert.equal(result.attempt.status, 'PENDING');
  assert.equal(result.attempt.providerRequestReference, 'TEST_ONLY_REQUEST_001');
  assert.equal('paid' in result, false);
});

test('simulator-bound attempt rejects a provider with a different provider ID even when the method field matches', async () => {
  const store = new MemoryPaymentAttemptStore();
  (store.value as PaymentAttemptSnapshot & { providerId?: string }).providerId = 'LOCAL_SIMULATOR';
  let calls = 0;
  const realVnpayProvider: PaymentProvider = {
    method: 'VNPAY',
    providerId: 'VNPAY',
    async submit() {
      calls += 1;
      return {
        status: 'PENDING',
        providerRequestReference: 'TEST_ONLY_VNPAY',
        redirectUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?test=1',
      };
    },
  };
  const result = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now,
    store,
    provider: realVnpayProvider,
  });
  assert.equal(result.status, 'METHOD_MISMATCH');
  assert.equal(calls, 0, 'a real-provider adapter must never be invoked for a local-simulator attempt');
});

test('a definitive failure is persisted and replay does not charge the same attempt again', async () => {
  const store = new MemoryPaymentAttemptStore();
  const calls = { count: 0 };
  const transport = provider(store, { status: 'FAILED_CONFIRMED', failureCode: 'TEST_ONLY_DECLINED' }, calls);
  const first = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now,
    store,
    provider: transport,
  });
  assert.equal(first.status, 'FAILED_CONFIRMED');
  const replay = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now,
    store,
    provider: transport,
  });
  assert.equal(replay.status, 'REPLAY');
  if (replay.status !== 'NOT_IMPLEMENTED') assert.equal(replay.attempt.status, 'FAILED_CONFIRMED');
  assert.equal(calls.count, 1);
});

test('a lost provider response is UNKNOWN and blocks a second handoff attempt', async () => {
  const store = new MemoryPaymentAttemptStore();
  let calls = 0;
  const transport: PaymentProvider = {
    method: 'VNPAY',
    async submit() {
      calls += 1;
      throw new Error('TEST_ONLY response lost');
    },
  };
  const first = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now,
    store,
    provider: transport,
  });
  assert.equal(first.status, 'UNKNOWN');
  const replay = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now,
    store,
    provider: transport,
  });
  assert.equal(replay.status, 'REPLAY');
  if (replay.status !== 'NOT_IMPLEMENTED') assert.equal(replay.attempt.status, 'UNKNOWN');
  assert.equal(calls, 1);
});

test('stale SUBMITTING is recovered as UNKNOWN without resending and a wrong-method provider is rejected', async () => {
  const store = new MemoryPaymentAttemptStore('SUBMITTING');
  let calls = 0;
  const transport: PaymentProvider = {
    method: 'VNPAY',
    async submit() {
      calls += 1;
      return { status: 'UNKNOWN' };
    },
  };
  const recovered = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now,
    store,
    provider: transport,
  });
  assert.equal(recovered.status, 'UNKNOWN');
  if (recovered.status !== 'NOT_IMPLEMENTED') assert.equal(recovered.attempt.status, 'UNKNOWN');
  assert.equal(calls, 0);

  const mismatch = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now,
    store: new MemoryPaymentAttemptStore(),
    provider: {
      method: 'BANK_TRANSFER',
      async submit() {
        throw new Error('must not submit');
      },
    },
  });
  assert.equal(mismatch.status, 'METHOD_MISMATCH');
});

test('a charge attempt cannot start at paymentDueAt', async () => {
  const store = new MemoryPaymentAttemptStore();
  let calls = 0;
  const result = await handoffPaymentAttempt({
    attemptId: store.value.attemptId,
    now: paymentDueAt,
    store,
    provider: {
      method: 'VNPAY',
      async submit() {
        calls += 1;
        return {
          status: 'PENDING',
          providerRequestReference: 'TEST_ONLY',
          redirectUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?test=1',
        };
      },
    },
  });
  assert.equal(result.status, 'NOT_CHARGEABLE');
  assert.equal(calls, 0);
});
