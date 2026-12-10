import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';

export type InstrumentationStage =
  | 'authReadiness'
  | 'categories'
  | 'searchBySku'
  | 'productsQuery'
  | 'variantsQuery'
  | 'availability'
  | 'dtoBuild';

interface InstrumentationContext {
  requestId: string;
  stages: Partial<Record<InstrumentationStage, number>>;
}

export interface InstrumentationRecord {
  requestId: string;
  route: string;
  environment: string;
  totalDurationMs: number;
  middlewareDurationMs: number;
  authReadinessDurationMs: number | null;
  categoriesDurationMs: number | null;
  searchBySkuDurationMs: number | null;
  productsQueryDurationMs: number | null;
  variantsQueryDurationMs: number | null;
  availabilityDurationMs: number | null;
  dtoBuildDurationMs: number | null;
  jsonSerializationDurationMs: number | null;
  responseStatus: number | null;
  terminationReason: 'finished' | 'closed_early';
}

const storage = new AsyncLocalStorage<InstrumentationContext>();

export function performanceInstrumentationEnabled(): boolean {
  return config.performanceInstrumentationEnabled === true;
}

/** Chỉ trả requestId, không lộ stage nội bộ ra ngoài module. */
export function getInstrumentationContext(): { requestId: string } | undefined {
  const context = storage.getStore();
  return context ? { requestId: context.requestId } : undefined;
}

/**
 * Trả về hàm kết thúc stage, hoặc null khi không có request context
 * (instrumentation tắt hoặc gọi ngoài request). Null-check rẻ hơn mọi phép đo.
 */
export function startStage(stage: InstrumentationStage): (() => void) | null {
  if (!storage.getStore()) return null;
  const startedAt = performance.now();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    const context = storage.getStore();
    if (context) context.stages[stage] = performance.now() - startedAt;
  };
}

function roundDuration(value: number): number {
  return Math.round(value * 100) / 100;
}

function stageDuration(context: InstrumentationContext, stage: InstrumentationStage): number | null {
  const value = context.stages[stage];
  return value === undefined ? null : roundDuration(value);
}

export interface RequestTimingMiddlewareOptions {
  /** Mặc định lấy từ config; test có thể ép bật/tắt độc lập với env. */
  enabled?: boolean;
  /** Mặc định console.log JSON; test inject sink để không ghi ra stdout. */
  write?: (record: InstrumentationRecord) => void;
}

export function createRequestTimingMiddleware(options: RequestTimingMiddlewareOptions = {}) {
  const enabled = options.enabled ?? performanceInstrumentationEnabled();
  if (!enabled) {
    // Tắt hoàn toàn: không tạo context, không randomUUID, không listener, không log.
    return (_request: Request, _response: Response, next: NextFunction) => next();
  }

  const write =
    options.write ??
    ((record: InstrumentationRecord) => {
      console.log(JSON.stringify(record));
    });

  return (request: Request, response: Response, next: NextFunction) => {
    const startedAt = performance.now();
    const context: InstrumentationContext = { requestId: randomUUID(), stages: {} };
    const route = request.path || request.originalUrl.split('?')[0] || 'unknown';
    let logged = false;
    // Dừng ngay trước next(): đây là phạm vi thời gian của chính middleware này,
    // không bao gồm middleware/handler phía sau.
    let middlewareEndedAt = startedAt;

    // Một hàm ghi log duy nhất; guard đảm bảo tối đa một bản ghi mỗi request.
    const logOnce = (terminationReason: 'finished' | 'closed_early') => {
      if (logged) return;
      logged = true;
      write({
        requestId: context.requestId,
        route,
        environment: config.nodeEnv,
        totalDurationMs: roundDuration(performance.now() - startedAt),
        middlewareDurationMs: roundDuration(middlewareEndedAt - startedAt),
        authReadinessDurationMs: stageDuration(context, 'authReadiness'),
        categoriesDurationMs: stageDuration(context, 'categories'),
        searchBySkuDurationMs: stageDuration(context, 'searchBySku'),
        productsQueryDurationMs: stageDuration(context, 'productsQuery'),
        variantsQueryDurationMs: stageDuration(context, 'variantsQuery'),
        availabilityDurationMs: stageDuration(context, 'availability'),
        dtoBuildDurationMs: stageDuration(context, 'dtoBuild'),
        jsonSerializationDurationMs: null,
        responseStatus: response.headersSent ? response.statusCode : null,
        terminationReason,
      });
    };

    response.once('finish', () => logOnce('finished'));
    response.once('close', () => {
      // close luôn xảy ra sau finish ở request bình thường; chỉ log khi response chưa kết thúc.
      if (!response.writableEnded) logOnce('closed_early');
    });

    middlewareEndedAt = performance.now();
    storage.run(context, () => next());
  };
}
