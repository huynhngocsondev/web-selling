import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeApiResponse,
  isApiHealthResponse,
  isDatabaseReadinessResponse,
  isDemoResponse,
} from '../src/api-response.ts';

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

test('rejects malformed demo data even when HTTP status is 200', async () => {
  const result = await decodeApiResponse(
    jsonResponse({ message: 'Backend API sẵn sàng.' }),
    isDemoResponse,
  );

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
    jsonResponse({
      service: 'database',
      status: 'not_configured',
      checkedAt: timestamp,
      error: {
        code: 'DATABASE_NOT_CONFIGURED',
        message: 'Chưa cấu hình MONGODB_URI ở backend.',
      },
    }, 503),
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
