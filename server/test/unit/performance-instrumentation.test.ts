import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import test from 'node:test';
import {
  createRequestTimingMiddleware,
  getInstrumentationContext,
  type InstrumentationRecord,
} from '../../src/observability/instrumentation.js';

interface TestServer {
  baseUrl: string;
  records: InstrumentationRecord[];
  close: () => Promise<void>;
}

async function startTestServer(enabled: boolean): Promise<TestServer> {
  const records: InstrumentationRecord[] = [];
  const app = express();
  app.use(createRequestTimingMiddleware({ enabled, write: (record) => records.push(record) }));
  app.get('/ok', (_request, response) => {
    response.status(200).json({ ok: true });
  });
  app.get('/bad', (_request, response) => {
    response.status(400).json({ error: 'bad' });
  });
  app.get('/boom', (_request, response) => {
    response.status(500).json({ error: 'boom' });
  });
  app.get('/context', async (_request, response) => {
    const first = getInstrumentationContext()?.requestId ?? null;
    await Promise.resolve();
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    const second = getInstrumentationContext()?.requestId ?? null;
    response.status(200).json({ first, second });
  });
  app.get('/hang', () => {
    /* cố ý không phản hồi */
  });
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    baseUrl,
    records,
    close: async () => {
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}

test('toggle off: no context, no requestId, no log', async () => {
  const server = await startTestServer(false);
  try {
    const response = await fetch(`${server.baseUrl}/context`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as { first: string | null; second: string | null };
    assert.equal(body.first, null);
    assert.equal(body.second, null);
    assert.equal(server.records.length, 0);
  } finally {
    await server.close();
  }
});

test('HTTP 200 log has the required structure and keeps requestId across async work', async () => {
  const server = await startTestServer(true);
  try {
    const response = await fetch(`${server.baseUrl}/context`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as { first: string; second: string };
    assert.ok(body.first);
    assert.equal(body.second, body.first);
    await waitFor(() => server.records.length === 1);
    const record = server.records[0]!;
    assert.equal(record.requestId, body.first);
    assert.equal(record.route, '/context');
    assert.equal(typeof record.environment, 'string');
    assert.equal(typeof record.totalDurationMs, 'number');
    assert.equal(typeof record.middlewareDurationMs, 'number');
    assert.equal(record.authReadinessDurationMs, null);
    assert.equal(record.categoriesDurationMs, null);
    assert.equal(record.searchBySkuDurationMs, null);
    assert.equal(record.productsQueryDurationMs, null);
    assert.equal(record.variantsQueryDurationMs, null);
    assert.equal(record.availabilityDurationMs, null);
    assert.equal(record.dtoBuildDurationMs, null);
    assert.equal(record.jsonSerializationDurationMs, null);
    assert.equal(record.responseStatus, 200);
    assert.equal(record.terminationReason, 'finished');
  } finally {
    await server.close();
  }
});

test('HTTP 4xx and 5xx are logged without changing status', async () => {
  const server = await startTestServer(true);
  try {
    assert.equal((await fetch(`${server.baseUrl}/bad`)).status, 400);
    await waitFor(() => server.records.length === 1);
    assert.equal(server.records[0]!.responseStatus, 400);
    assert.equal(server.records[0]!.terminationReason, 'finished');

    assert.equal((await fetch(`${server.baseUrl}/boom`)).status, 500);
    await waitFor(() => server.records.length === 2);
    assert.equal(server.records[1]!.responseStatus, 500);
    assert.equal(server.records[1]!.terminationReason, 'finished');
  } finally {
    await server.close();
  }
});

test('finish followed by close writes exactly one record', async () => {
  const server = await startTestServer(true);
  try {
    const response = await fetch(`${server.baseUrl}/ok`);
    await response.arrayBuffer();
    assert.equal(response.status, 200);
    await waitFor(() => server.records.length === 1);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 100);
    });
    assert.equal(server.records.length, 1);
    assert.equal(server.records[0]!.terminationReason, 'finished');
  } finally {
    await server.close();
  }
});

test('client abort before response is logged as closed_early', async () => {
  const server = await startTestServer(true);
  try {
    const controller = new AbortController();
    const pending = fetch(`${server.baseUrl}/hang`, { signal: controller.signal }).catch(() => undefined);
    setTimeout(() => controller.abort(), 20);
    await pending;
    await waitFor(() => server.records.length === 1);
    const record = server.records[0]!;
    assert.equal(record.terminationReason, 'closed_early');
    assert.equal(record.responseStatus, null);
  } finally {
    await server.close();
  }
});
