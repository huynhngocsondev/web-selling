import assert from 'node:assert/strict';
import test from 'node:test';
import { isCustomerPaymentSummaryDto, isCustomerRefundSummaryDto } from '../src/orders/payment-dto.ts';

import {
  decodeApiResponse,
  isApiHealthResponse,
  isDatabaseReadinessResponse,
  isDemoResponse,
  VERCEL_PROTECTION_MESSAGE,
} from '../src/api-response.ts';
import { isWishlistPageDto, isWishlistStatusResponseDto } from '../src/customer-products/dto.ts';

test('COD payment summary accepts no online deadlines and rejects mixed policies', () => {
  const cod = {
    id: 'cod-payment',
    method: 'COD',
    providerId: null,
    status: 'UNPAID',
    amountDueVnd: '1000',
    verifiedReceivedAmountVnd: '0',
    deadlinePolicyVersion: 'COD_V1',
    paymentDueAt: null,
    verificationEndsAt: null,
    settlementTiming: null,
    attempts: [],
    receipts: [],
    reconciliations: [],
  };
  assert.equal(isCustomerPaymentSummaryDto(cod), true);
  assert.equal(isCustomerPaymentSummaryDto({ ...cod, paymentDueAt: '2026-11-05T10:00:00.000Z' }), false);
  assert.equal(isCustomerPaymentSummaryDto({ ...cod, method: 'BANK_TRANSFER' }), false);
  assert.equal(isCustomerPaymentSummaryDto({ ...cod, providerId: 'LOCAL_SIMULATOR' }), false);
  assert.equal(isCustomerPaymentSummaryDto({ ...cod, attempts: [{}] }), false);
});

const timestamp = '2026-10-13T12:00:00.000Z';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('accepts a valid demo HTTP 200 response', async () => {
  const result = await decodeApiResponse(
    jsonResponse({ message: 'Backend API sẵn sàng.', checkedAt: timestamp }),
    isDemoResponse,
  );

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.message, 'Backend API sẵn sàng.');
  }
});

test('validates Wishlist page product identity, availability and page metadata', () => {
  const productId = '0123456789abcdef01234567';
  const product = {
    id: productId,
    name: 'Tủ gỗ',
    productCode: 'CAB-01',
    slug: 'tu-go',
    categoryId: productId,
    businessStatus: 'ACTIVE',
    images: [],
    startingPriceVnd: '100',
    hasPriceRange: false,
    description: 'Tủ',
    variants: [{ id: productId, sku: 'CAB-01-A', attributes: {}, priceVnd: '100', isActive: true }],
  };
  const page = {
    items: [{ id: productId, productId, createdAt: timestamp, product, unavailable: false }],
    page: 1,
    pageSize: 20,
    totalItems: 1,
    totalPages: 1,
  };
  assert.equal(isWishlistPageDto(page), true);
  assert.equal(
    isWishlistPageDto({ ...page, items: [{ ...page.items[0], product: { ...product, id: 'bad' } }] }),
    false,
  );
  assert.equal(isWishlistPageDto({ ...page, items: [{ ...page.items[0], unavailable: 'no' }] }), false);
  assert.equal(isWishlistPageDto({ ...page, page: 0 }), false);
  assert.equal(isWishlistPageDto({ ...page, items: [{ ...page.items[0], createdAt: 'not-a-date' }] }), false);
});

test('validates batch Wishlist membership without accepting unrelated or malformed IDs', () => {
  const ids = ['0123456789abcdef01234567', '1123456789abcdef01234567'];
  assert.equal(
    isWishlistStatusResponseDto({
      items: [
        { productId: ids[0], saved: true },
        { productId: ids[1], saved: false },
      ],
    }),
    true,
  );
  assert.equal(isWishlistStatusResponseDto({ items: [{ productId: 'bad', saved: true }] }), false);
  assert.equal(isWishlistStatusResponseDto({ items: [{ productId: ids[0], saved: 'true' }] }), false);
  assert.equal(
    isWishlistStatusResponseDto({
      items: Array.from({ length: 51 }, (_, index) => ({ productId: ids[index % 2], saved: false })),
    }),
    false,
  );
});

test('rejects malformed demo data even when HTTP status is 200', async () => {
  const result = await decodeApiResponse(jsonResponse({ message: 'Backend API sẵn sàng.' }), isDemoResponse);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.statusCode, 200);
    assert.match(result.message, /không đúng định dạng/);
  }
});

test('accepts a valid API liveness response', async () => {
  const result = await decodeApiResponse(
    jsonResponse({ service: 'api', status: 'ok', checkedAt: timestamp }),
    isApiHealthResponse,
  );

  assert.equal(result.ok, true);
});

test('accepts valid MongoDB unavailable response with HTTP 503', async () => {
  const result = await decodeApiResponse(
    jsonResponse(
      {
        service: 'database',
        status: 'not_configured',
        checkedAt: timestamp,
        error: {
          code: 'DATABASE_NOT_CONFIGURED',
          message: 'Chưa cấu hình MONGODB_URI ở backend.',
        },
      },
      503,
    ),
    isDatabaseReadinessResponse,
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.data?.status, 'not_configured');
  }
});

test('accepts valid MongoDB connected response after a successful ping', async () => {
  const result = await decodeApiResponse(
    jsonResponse({
      service: 'database',
      status: 'connected',
      checkedAt: timestamp,
    }),
    isDatabaseReadinessResponse,
  );

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.status, 'connected');
  }
});

test('rejects malformed MongoDB readiness data with HTTP 200', async () => {
  const result = await decodeApiResponse(
    jsonResponse({ service: 'database', status: 'connected' }),
    isDatabaseReadinessResponse,
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.statusCode, 200);
    assert.match(result.message, /không đúng định dạng/);
  }
});

test('rejects database error states returned with HTTP 200', async () => {
  const result = await decodeApiResponse(
    jsonResponse({
      service: 'database',
      status: 'not_configured',
      checkedAt: timestamp,
      error: {
        code: 'DATABASE_NOT_CONFIGURED',
        message: 'Chưa cấu hình MONGODB_URI ở backend.',
      },
    }),
    isDatabaseReadinessResponse,
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.message, /không đúng định dạng/);
  }
});

test('accepts independent payment attempts, late receipt times and reconciliation states', () => {
  const summary = {
    id: 'payment-1',
    method: 'BANK_TRANSFER',
    status: 'PENDING',
    amountDueVnd: '100',
    verifiedReceivedAmountVnd: '100',
    deadlinePolicyVersion: '008_V1',
    paymentDueAt: '2026-11-03T12:15:00.000Z',
    verificationEndsAt: '2026-11-03T12:20:00.000Z',
    settlementTiming: null,
    attempts: [
      {
        id: 'attempt-1',
        attemptId: 'attempt-ref-1',
        status: 'UNKNOWN',
        method: 'BANK_TRANSFER',
        createdAt: timestamp,
        submittedAt: timestamp,
        lastCheckedAt: null,
        resolvedAt: null,
        failureCode: null,
      },
    ],
    receipts: [
      {
        id: 'receipt-1',
        amountVnd: '100',
        currency: 'VND',
        receivedAt: '2026-11-03T12:15:00.000Z',
        notificationReceivedAt: timestamp,
        verifiedAt: timestamp,
        claimState: 'RECONCILIATION',
        reasonCode: 'RECEIPT_LATE',
      },
    ],
    reconciliations: [
      {
        id: 'reconciliation-1',
        status: 'OPEN',
        verifiedReceiptTotalVnd: '100',
        surplusVnd: '0',
        resolvedAt: null,
      },
    ],
  };
  assert.equal(isCustomerPaymentSummaryDto(summary), true);
});

test('requires coherent local simulator identity on customer payment summaries and attempts', () => {
  const summary = {
    id: 'payment-local',
    method: 'LOCAL_SIMULATOR',
    providerId: 'LOCAL_SIMULATOR',
    status: 'PENDING',
    amountDueVnd: '100',
    verifiedReceivedAmountVnd: '0',
    deadlinePolicyVersion: '008_V1',
    paymentDueAt: '2026-11-03T12:15:00.000Z',
    verificationEndsAt: '2026-11-03T12:20:00.000Z',
    settlementTiming: null,
    attempts: [
      {
        id: 'attempt-local',
        attemptId: 'local-attempt-ref',
        status: 'PENDING',
        method: 'LOCAL_SIMULATOR',
        providerId: 'LOCAL_SIMULATOR',
        createdAt: timestamp,
        submittedAt: timestamp,
        lastCheckedAt: null,
        resolvedAt: null,
        failureCode: null,
      },
    ],
    receipts: [],
    reconciliations: [],
  };
  assert.equal(isCustomerPaymentSummaryDto(summary), true);
  assert.equal(isCustomerPaymentSummaryDto({ ...summary, providerId: 'VNPAY' }), false);
  assert.equal(
    isCustomerPaymentSummaryDto({ ...summary, attempts: [{ ...summary.attempts[0], providerId: 'VNPAY' }] }),
    false,
  );
});

test('accepts the separate read-only ADMIN_DEMO_FIXTURE identity but rejects missing demo markers', () => {
  const summary = {
    id: 'payment-admin-demo',
    method: 'ADMIN_DEMO_FIXTURE',
    providerId: 'ADMIN_DEMO_FIXTURE',
    demoOnly: true,
    status: 'PENDING',
    amountDueVnd: '1940000',
    verifiedReceivedAmountVnd: '0',
    deadlinePolicyVersion: '008_V1',
    paymentDueAt: '2026-11-03T12:15:00.000Z',
    verificationEndsAt: '2026-11-03T12:20:00.000Z',
    settlementTiming: null,
    attempts: [
      {
        id: 'attempt-demo',
        attemptId: 'demo-attempt',
        status: 'PENDING',
        method: 'ADMIN_DEMO_FIXTURE',
        providerId: 'ADMIN_DEMO_FIXTURE',
        demoOnly: true,
        createdAt: timestamp,
        submittedAt: timestamp,
        lastCheckedAt: null,
        resolvedAt: null,
        failureCode: null,
      },
    ],
    receipts: [
      {
        id: 'receipt-demo',
        amountVnd: '1940000',
        currency: 'VND',
        receivedAt: '2026-11-03T12:15:00.000Z',
        notificationReceivedAt: timestamp,
        verifiedAt: timestamp,
        claimState: 'RECONCILIATION',
        reasonCode: 'ORDER_TERMINAL',
        demoOnly: true,
      },
    ],
    reconciliations: [],
  };
  assert.equal(isCustomerPaymentSummaryDto(summary), true);
  assert.equal(isCustomerPaymentSummaryDto({ ...summary, demoOnly: false }), false);
  assert.equal(isCustomerPaymentSummaryDto({ ...summary, providerId: 'BANK_TRANSFER' }), false);
});

test('accepts refund progress as distinct from CANCELLED order status and rejects invalid money/state', () => {
  const refund = {
    cases: [
      {
        id: 'refund-1',
        status: 'PARTIALLY_REFUNDED',
        reason: 'PD05_SURPLUS',
        targetAmountVnd: '25',
        amountRefundedVnd: '10',
        remainingAmountVnd: '15',
        refundedAt: null,
      },
    ],
    transfers: [
      {
        id: 'transfer-1',
        refundCaseId: 'refund-1',
        amountVnd: '10',
        reference: 'TEST_ONLY_TRANSFER',
        confirmedAt: timestamp,
        actorId: 'admin-1',
      },
    ],
  };
  assert.equal(isCustomerRefundSummaryDto(refund), true);
  assert.equal(
    isCustomerRefundSummaryDto({
      cases: [{ ...refund.cases[0], status: 'REFUNDED', amountRefundedVnd: '10' }],
      transfers: [],
    }),
    false,
  );
  assert.equal(isCustomerPaymentSummaryDto({ id: 'bad', status: 'PAID' }), false);
});

test('a demo-only full-refund fixture may omit actual-transfer confirmation while remaining visibly marked', () => {
  const fixture = {
    cases: [
      {
        id: 'refund-demo-full',
        status: 'REFUNDED',
        reason: 'PAYMENT_AFTER_CANCELLATION',
        demoOnly: true,
        targetAmountVnd: '1940000',
        amountRefundedVnd: '1940000',
        remainingAmountVnd: '0',
        refundedAt: null,
      },
    ],
    transfers: [
      {
        id: 'transfer-demo-full',
        refundCaseId: 'refund-demo-full',
        demoOnly: true,
        amountVnd: '1940000',
        reference: 'DEMO_ONLY:REFUND',
        confirmedAt: null,
        actorId: null,
      },
    ],
  };
  assert.equal(isCustomerRefundSummaryDto(fixture), true);
  assert.equal(
    isCustomerRefundSummaryDto({
      cases: [{ ...fixture.cases[0], demoOnly: false }],
      transfers: fixture.transfers,
    }),
    false,
  );
});

test('recognizes a Vercel Authentication page returned instead of API JSON', async () => {
  const response = new Response('<!doctype html><title>Login – Vercel</title><p>Vercel Authentication</p>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });

  const result = await decodeApiResponse(response, isDemoResponse);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.statusCode, 200);
    assert.equal(result.message, VERCEL_PROTECTION_MESSAGE);
  }
});

test('keeps the generic invalid-JSON message for unrelated HTML responses', async () => {
  const response = new Response('<html><body>Not found</body></html>', {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });

  const result = await decodeApiResponse(response, isDemoResponse);

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.message, /không phải JSON hợp lệ/);
  }
});
