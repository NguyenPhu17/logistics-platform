import { HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  let controller: HealthController;
  let prismaService: { $queryRaw: jest.Mock };
  let redisService: { ping: jest.Mock };

  const createMockResponse = (): { res: Response; statusMock: jest.Mock } => {
    const statusMock = jest.fn().mockReturnThis();
    return {
      res: { status: statusMock } as unknown as Response,
      statusMock,
    };
  };

  beforeEach(async () => {
    prismaService = {
      $queryRaw: jest.fn(),
    };
    redisService = {
      ping: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        { provide: PrismaService, useValue: prismaService },
        { provide: RedisService, useValue: redisService },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('returns 200 OK when both PostgreSQL and Redis are up', async () => {
    prismaService.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    redisService.ping.mockResolvedValue('PONG');
    const { res, statusMock } = createMockResponse();

    const result = await controller.check(res);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.OK);
    expect(result.status).toBe('ok');
    expect(result.services.database).toEqual({ status: 'up' });
    expect(result.services.redis).toEqual({ status: 'up' });
    expect(typeof result.timestamp).toBe('string');
  });

  it('returns 503 Service Unavailable when PostgreSQL is down', async () => {
    prismaService.$queryRaw.mockRejectedValue(new Error('DB connection refused'));
    redisService.ping.mockResolvedValue('PONG');
    const { res, statusMock } = createMockResponse();

    const result = await controller.check(res);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(result.status).toBe('error');
    expect(result.services.database.status).toBe('down');
    expect(result.services.redis).toEqual({ status: 'up' });
  });

  it('returns 503 Service Unavailable when Redis is down', async () => {
    prismaService.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    redisService.ping.mockRejectedValue(new Error('Redis connection refused'));
    const { res, statusMock } = createMockResponse();

    const result = await controller.check(res);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(result.status).toBe('error');
    expect(result.services.database).toEqual({ status: 'up' });
    expect(result.services.redis.status).toBe('down');
  });

  it('returns 503 Service Unavailable when Redis returns unexpected PING response', async () => {
    prismaService.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    redisService.ping.mockResolvedValue('NOPE');
    const { res, statusMock } = createMockResponse();

    const result = await controller.check(res);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(result.status).toBe('error');
    expect(result.services.database).toEqual({ status: 'up' });
    expect(result.services.redis).toEqual({
      status: 'down',
      error: 'Unexpected Redis PING response',
    });
  });

  it('returns 503 Service Unavailable when both services are down', async () => {
    prismaService.$queryRaw.mockRejectedValue(new Error('DB down'));
    redisService.ping.mockRejectedValue(new Error('Redis down'));
    const { res, statusMock } = createMockResponse();

    const result = await controller.check(res);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(result.status).toBe('error');
    expect(result.services.database.status).toBe('down');
    expect(result.services.redis.status).toBe('down');
  });

  describe('with RabbitMQ configured', () => {
    it('returns 200 OK including rabbitmq=up when RabbitMQ is reachable', async () => {
      const rabbitMq = {
        isConfigured: jest.fn(() => true),
        ping: jest.fn().mockResolvedValue(true),
      };
      const service = new HealthService(
        prismaService as unknown as PrismaService,
        redisService as unknown as RedisService,
        rabbitMq as never,
      );
      const ctrl = new HealthController(service);
      prismaService.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
      redisService.ping.mockResolvedValue('PONG');
      const { res, statusMock } = createMockResponse();

      const result = await ctrl.check(res);

      expect(statusMock).toHaveBeenCalledWith(HttpStatus.OK);
      expect(result.status).toBe('ok');
      expect(result.services.rabbitmq).toEqual({ status: 'up' });
    });

    it('returns 503 Service Unavailable when RabbitMQ is unreachable', async () => {
      const rabbitMq = {
        isConfigured: jest.fn(() => true),
        ping: jest.fn().mockResolvedValue(false),
      };
      const service = new HealthService(
        prismaService as unknown as PrismaService,
        redisService as unknown as RedisService,
        rabbitMq as never,
      );
      const ctrl = new HealthController(service);
      prismaService.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
      redisService.ping.mockResolvedValue('PONG');
      const { res, statusMock } = createMockResponse();

      const result = await ctrl.check(res);

      expect(statusMock).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
      expect(result.status).toBe('error');
      expect(result.services.rabbitmq).toEqual({
        status: 'down',
        error: 'RabbitMQ unreachable',
      });
    });

    it('omits rabbitmq from response when RABBITMQ_URL is not configured', async () => {
      const rabbitMq = {
        isConfigured: jest.fn(() => false),
        ping: jest.fn(),
      };
      const service = new HealthService(
        prismaService as unknown as PrismaService,
        redisService as unknown as RedisService,
        rabbitMq as never,
      );
      const ctrl = new HealthController(service);
      prismaService.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
      redisService.ping.mockResolvedValue('PONG');
      const { res, statusMock } = createMockResponse();

      const result = await ctrl.check(res);

      expect(statusMock).toHaveBeenCalledWith(HttpStatus.OK);
      expect(result.services.rabbitmq).toBeUndefined();
      expect(rabbitMq.ping).not.toHaveBeenCalled();
    });
  });
});
