import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitMqService } from '../rabbitmq/rabbitmq.service';
import { RedisService } from '../redis/redis.service';

export interface ServiceHealth {
  status: 'up' | 'down';
  error?: string;
}

export interface HealthCheckResponse {
  status: 'ok' | 'error';
  timestamp: string;
  services: {
    database: ServiceHealth;
    redis: ServiceHealth;
    rabbitmq?: ServiceHealth;
  };
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Optional() private readonly rabbitMq?: RabbitMqService,
  ) {}

  async check(): Promise<HealthCheckResponse> {
    const checkRabbitMq = Boolean(this.rabbitMq?.isConfigured());
    const [database, redis, rabbitmq] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
      checkRabbitMq ? this.checkRabbitMq() : Promise.resolve(undefined),
    ]);

    const services: HealthCheckResponse['services'] = {
      database,
      redis,
    };

    if (rabbitmq) {
      services.rabbitmq = rabbitmq;
    }

    const allUp =
      database.status === 'up' &&
      redis.status === 'up' &&
      (!rabbitmq || rabbitmq.status === 'up');

    return {
      status: allUp ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
      services,
    };
  }

  private async checkDatabase(): Promise<ServiceHealth> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'up' };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`PostgreSQL health check failed: ${errMsg}`);
      return { status: 'down', error: 'PostgreSQL unreachable' };
    }
  }

  private async checkRedis(): Promise<ServiceHealth> {
    try {
      const pong = await this.redis.ping();
      if (pong !== 'PONG') {
        return { status: 'down', error: 'Unexpected Redis PING response' };
      }
      return { status: 'up' };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Redis health check failed: ${errMsg}`);
      return { status: 'down', error: 'Redis unreachable' };
    }
  }

  private async checkRabbitMq(): Promise<ServiceHealth> {
    try {
      const isUp = await this.rabbitMq!.ping();
      if (!isUp) {
        return { status: 'down', error: 'RabbitMQ unreachable' };
      }
      return { status: 'up' };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`RabbitMQ health check failed: ${errMsg}`);
      return { status: 'down', error: 'RabbitMQ unreachable' };
    }
  }
}
