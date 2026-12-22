import { Injectable, OnModuleInit } from '@nestjs/common';
import { NextFunction, Request, RequestHandler, Response } from 'express';
import {
  collectDefaultMetrics,
  Counter,
  Histogram,
  Registry,
} from 'prom-client';
import {
  HTTP_DURATION_BUCKETS,
  HTTP_REQUEST_DURATION_SECONDS_METRIC,
  HTTP_REQUESTS_TOTAL_METRIC,
  METRICS_ROUTE_PATH,
  UNMATCHED_ROUTE_LABEL,
} from './metrics.constants';

export interface RecordHttpRequestParams {
  method: string;
  route: string;
  statusCode: number;
  durationSeconds: number;
}

const UUID_SEGMENT_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_PATTERN = /^\d+$/;

export function getStatusClass(statusCode: number): string {
  const family = Math.floor(statusCode / 100);
  if (family >= 1 && family <= 5) {
    return `${family}xx`;
  }
  return 'unknown';
}

export function normalizeRoutePath(rawRoute: string): string {
  const pathOnly = rawRoute.split('?')[0].trim();
  if (!pathOnly) {
    return UNMATCHED_ROUTE_LABEL;
  }

  const withLeadingSlash = pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
  const collapsed = withLeadingSlash.replace(/\/+/g, '/');
  const trimmed =
    collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;

  const segments = trimmed.split('/').map((segment) => {
    if (!segment) {
      return segment;
    }
    if (UUID_SEGMENT_PATTERN.test(segment) || NUMERIC_SEGMENT_PATTERN.test(segment)) {
      return ':id';
    }
    return segment;
  });

  return segments.join('/') || '/';
}

@Injectable()
export class MetricsService implements OnModuleInit {
  private readonly registry: Registry;
  private readonly httpRequestsTotal: Counter<
    'method' | 'route' | 'status_code' | 'status_class'
  >;
  private readonly httpRequestDurationSeconds: Histogram<
    'method' | 'route' | 'status_code'
  >;
  private defaultMetricsCollected = false;

  constructor() {
    this.registry = new Registry();

    this.httpRequestsTotal = new Counter({
      name: HTTP_REQUESTS_TOTAL_METRIC,
      help: 'Total number of HTTP requests handled by the API server',
      labelNames: ['method', 'route', 'status_code', 'status_class'],
      registers: [this.registry],
    });

    this.httpRequestDurationSeconds = new Histogram({
      name: HTTP_REQUEST_DURATION_SECONDS_METRIC,
      help: 'HTTP request latency in seconds',
      labelNames: ['method', 'route', 'status_code'],
      buckets: HTTP_DURATION_BUCKETS,
      registers: [this.registry],
    });
  }

  onModuleInit(): void {
    this.enableDefaultMetrics();
  }

  enableDefaultMetrics(): void {
    if (this.defaultMetricsCollected) {
      return;
    }
    collectDefaultMetrics({ register: this.registry });
    this.defaultMetricsCollected = true;
  }

  getContentType(): string {
    return this.registry.contentType;
  }

  async getMetrics(): Promise<string> {
    return this.registry.metrics();
  }

  shouldIgnorePath(rawUrl: string): boolean {
    const pathOnly = rawUrl.split('?')[0].replace(/\/+$/, '') || '/';
    return pathOnly === METRICS_ROUTE_PATH;
  }

  resolveRouteLabel(req: Request): string {
    const routePath = (req.route as { path?: unknown } | undefined)?.path;
    if (typeof routePath !== 'string' || routePath.length === 0) {
      return UNMATCHED_ROUTE_LABEL;
    }

    const baseUrl = typeof req.baseUrl === 'string' ? req.baseUrl : '';
    return normalizeRoutePath(`${baseUrl}${routePath}`);
  }

  recordHttpRequest(params: RecordHttpRequestParams): void {
    const method = params.method.toUpperCase();
    const statusCode = String(params.statusCode);
    const statusClass = getStatusClass(params.statusCode);
    const route = params.route || UNMATCHED_ROUTE_LABEL;
    const duration = Math.max(0, params.durationSeconds);

    this.httpRequestsTotal.inc({
      method,
      route,
      status_code: statusCode,
      status_class: statusClass,
    });

    this.httpRequestDurationSeconds.observe(
      {
        method,
        route,
        status_code: statusCode,
      },
      duration,
    );
  }

  createHttpMetricsMiddleware(): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
      const requestUrl = req.originalUrl || req.url || '';
      if (this.shouldIgnorePath(requestUrl)) {
        next();
        return;
      }

      const startNs = process.hrtime.bigint();
      let recorded = false;

      res.on('finish', () => {
        if (recorded) {
          return;
        }
        recorded = true;
        const durationSeconds =
          Number(process.hrtime.bigint() - startNs) / 1_000_000_000;
        const route = this.resolveRouteLabel(req);

        this.recordHttpRequest({
          method: req.method,
          route,
          statusCode: res.statusCode,
          durationSeconds,
        });
      });

      next();
    };
  }
}
