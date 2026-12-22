import { EventEmitter } from 'events';
import { Test, TestingModule } from '@nestjs/testing';
import { Request, Response } from 'express';
import { IS_PUBLIC_KEY } from '../auth';
import { MetricsController } from './metrics.controller';
import {
  getStatusClass,
  MetricsService,
  normalizeRoutePath,
} from './metrics.service';

describe('Metrics helpers', () => {
  describe('getStatusClass', () => {
    it('maps standard HTTP status codes to status classes', () => {
      expect(getStatusClass(200)).toBe('2xx');
      expect(getStatusClass(202)).toBe('2xx');
      expect(getStatusClass(304)).toBe('3xx');
      expect(getStatusClass(400)).toBe('4xx');
      expect(getStatusClass(401)).toBe('4xx');
      expect(getStatusClass(403)).toBe('4xx');
      expect(getStatusClass(404)).toBe('4xx');
      expect(getStatusClass(409)).toBe('4xx');
      expect(getStatusClass(500)).toBe('5xx');
      expect(getStatusClass(503)).toBe('5xx');
    });

    it('returns unknown for out-of-range status codes', () => {
      expect(getStatusClass(0)).toBe('unknown');
      expect(getStatusClass(999)).toBe('unknown');
    });
  });

  describe('normalizeRoutePath', () => {
    it('preserves parameterized route patterns and strips query strings', () => {
      expect(
        normalizeRoutePath('/api/v1/delivery-orders/:id/status?foo=bar'),
      ).toBe('/api/v1/delivery-orders/:id/status');
    });

    it('normalizes trailing slashes and duplicate slashes', () => {
      expect(normalizeRoutePath('//api/v1/branches///')).toBe(
        '/api/v1/branches',
      );
      expect(normalizeRoutePath('/')).toBe('/');
    });

    it('replaces UUID and numeric path segments with :id', () => {
      expect(
        normalizeRoutePath(
          '/api/v1/delivery-orders/123e4567-e89b-12d3-a456-426614174000/history',
        ),
      ).toBe('/api/v1/delivery-orders/:id/history');
      expect(normalizeRoutePath('/api/v1/items/42')).toBe('/api/v1/items/:id');
    });

    it('returns unmatched for empty paths', () => {
      expect(normalizeRoutePath('')).toBe('unmatched');
    });
  });
});

describe('MetricsService', () => {
  let service: MetricsService;

  beforeEach(() => {
    service = new MetricsService();
  });

  it('records http_requests_total and http_request_duration_seconds with expected labels', async () => {
    service.recordHttpRequest({
      method: 'get',
      route: '/api/v1/delivery-orders/:id',
      statusCode: 200,
      durationSeconds: 0.045,
    });
    service.recordHttpRequest({
      method: 'GET',
      route: '/api/v1/delivery-orders/:id',
      statusCode: 404,
      durationSeconds: 0.012,
    });
    service.recordHttpRequest({
      method: 'POST',
      route: '/api/v1/inventory/export',
      statusCode: 500,
      durationSeconds: 0.2,
    });

    const output = await service.getMetrics();

    expect(output).toContain(
      'http_requests_total{method="GET",route="/api/v1/delivery-orders/:id",status_code="200",status_class="2xx"} 1',
    );
    expect(output).toContain(
      'http_requests_total{method="GET",route="/api/v1/delivery-orders/:id",status_code="404",status_class="4xx"} 1',
    );
    expect(output).toContain(
      'http_requests_total{method="POST",route="/api/v1/inventory/export",status_code="500",status_class="5xx"} 1',
    );
    expect(output).toContain(
      'http_request_duration_seconds_count{method="GET",route="/api/v1/delivery-orders/:id",status_code="200"} 1',
    );
    expect(output).toContain(
      'http_request_duration_seconds_count{method="POST",route="/api/v1/inventory/export",status_code="500"} 1',
    );
  });

  it('falls back to unmatched route label when Express did not match a route', () => {
    const req = {
      baseUrl: '',
      route: undefined,
    } as unknown as Request;

    expect(service.resolveRouteLabel(req)).toBe('unmatched');
  });

  it('combines baseUrl and route.path when Express matched a route', () => {
    const req = {
      baseUrl: '/api/v1',
      route: { path: '/delivery-orders/:id/' },
    } as unknown as Request;

    expect(service.resolveRouteLabel(req)).toBe('/api/v1/delivery-orders/:id');
  });

  it('ignores /metrics requests in middleware', async () => {
    const middleware = service.createHttpMetricsMiddleware();
    const res = Object.assign(new EventEmitter(), { statusCode: 200 });
    const req = {
      method: 'GET',
      originalUrl: '/metrics?format=prometheus',
      url: '/metrics',
    } as unknown as Request;
    const next = jest.fn();

    middleware(req, res as unknown as Response, next);
    res.emit('finish');

    expect(next).toHaveBeenCalledTimes(1);
    const output = await service.getMetrics();
    expect(output).not.toContain('route="/metrics"');
    expect(output).not.toContain('http_requests_total{');
  });

  it('records metrics on res finish including 401, 404 unmatched, and 500 responses', async () => {
    const middleware = service.createHttpMetricsMiddleware();

    const simulateRequest = (
      method: string,
      url: string,
      statusCode: number,
      routePath?: string,
    ): void => {
      const res = Object.assign(new EventEmitter(), { statusCode });
      const req = {
        method,
        originalUrl: url,
        url,
        baseUrl: '',
        route: routePath ? { path: routePath } : undefined,
      } as unknown as Request;
      const next = jest.fn();

      middleware(req, res as unknown as Response, next);
      expect(next).toHaveBeenCalledTimes(1);
      res.emit('finish');
    };

    simulateRequest(
      'GET',
      '/api/v1/delivery-orders/123e4567-e89b-12d3-a456-426614174000',
      401,
      '/api/v1/delivery-orders/:id',
    );
    simulateRequest('GET', '/api/v1/non-existent/xyz', 404);
    simulateRequest('POST', '/api/v1/reports', 500, '/api/v1/reports');

    const output = await service.getMetrics();

    expect(output).toContain(
      'http_requests_total{method="GET",route="/api/v1/delivery-orders/:id",status_code="401",status_class="4xx"} 1',
    );
    expect(output).toContain(
      'http_requests_total{method="GET",route="unmatched",status_code="404",status_class="4xx"} 1',
    );
    expect(output).toContain(
      'http_requests_total{method="POST",route="/api/v1/reports",status_code="500",status_class="5xx"} 1',
    );
  });
});

describe('MetricsController', () => {
  let controller: MetricsController;
  let metricsService: MetricsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MetricsController],
      providers: [MetricsService],
    }).compile();

    controller = module.get<MetricsController>(MetricsController);
    metricsService = module.get<MetricsService>(MetricsService);
    metricsService.enableDefaultMetrics();
  });

  it('marks GET /metrics as @Public()', () => {
    const isPublic = Reflect.getMetadata(
      IS_PUBLIC_KEY,
      MetricsController.prototype.getMetrics,
    );
    expect(isPublic).toBe(true);
  });

  it('returns Prometheus text format with registry content type', async () => {
    const setHeader = jest.fn();
    const send = jest.fn();
    const res = { setHeader, send } as unknown as Response;

    await controller.getMetrics(res);

    expect(setHeader).toHaveBeenCalledWith(
      'Content-Type',
      metricsService.getContentType(),
    );
    expect(send).toHaveBeenCalledTimes(1);
    const body = send.mock.calls[0][0] as string;
    expect(body).toContain('process_cpu_user_seconds_total');
    expect(body).toContain('# HELP http_requests_total');
    expect(body).toContain('# HELP http_request_duration_seconds');
  });
});
