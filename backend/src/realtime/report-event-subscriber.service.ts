import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis, { RedisOptions } from 'ioredis';
import { REALTIME_REDIS_REPORT_CHANNEL } from './realtime.constants';
import { RealtimeService } from './realtime.service';
import { ReportStatusUpdatedBusMessage } from './realtime.types';

@Injectable()
export class ReportEventSubscriberService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ReportEventSubscriberService.name);
  private readonly subscriber: Redis;
  private isShuttingDown = false;
  private isSubscribed = false;
  private subscribePromise: Promise<void> | null = null;

  private readonly onReady = (): void => {
    void this.ensureSubscribed();
  };

  private readonly onClose = (): void => {
    this.isSubscribed = false;
  };

  private readonly onError = (error: Error): void => {
    this.logger.warn(`Redis subscriber error: ${error.message}`);
  };

  private readonly onMessage = (channel: string, rawMessage: string): void => {
    this.handleMessage(channel, rawMessage);
  };

  constructor(
    configService: ConfigService,
    private readonly realtimeService: RealtimeService,
  ) {
    const commonOptions: RedisOptions = {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
      enableOfflineQueue: true,
      retryStrategy: (times: number) => Math.min(times * 500, 5000),
    };

    const redisUrl = configService.get<string>('REDIS_URL');
    if (redisUrl) {
      this.subscriber = new Redis(redisUrl, commonOptions);
    } else {
      const host = configService.get<string>('REDIS_HOST', 'localhost');
      const port = Number(configService.get<string>('REDIS_PORT', '6379'));
      this.subscriber = new Redis({ host, port, ...commonOptions });
    }

    this.subscriber.on('error', this.onError);
    this.subscriber.on('ready', this.onReady);
    this.subscriber.on('close', this.onClose);
    this.subscriber.on('message', this.onMessage);
  }

  async onModuleInit(): Promise<void> {
    this.isShuttingDown = false;
    try {
      await this.subscriber.connect();
      await this.ensureSubscribed();
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to connect Redis subscriber for "${REALTIME_REDIS_REPORT_CHANNEL}": ${errMsg}`,
      );
    }
  }

  async ensureSubscribed(): Promise<void> {
    if (this.isShuttingDown || this.isSubscribed) {
      return;
    }

    if (this.subscribePromise) {
      return this.subscribePromise;
    }

    this.subscribePromise = (async () => {
      try {
        await this.subscriber.subscribe(REALTIME_REDIS_REPORT_CHANNEL);
        if (!this.isShuttingDown) {
          this.isSubscribed = true;
          this.logger.log(
            `Subscribed to Redis channel "${REALTIME_REDIS_REPORT_CHANNEL}"`,
          );
        }
      } catch (error) {
        this.isSubscribed = false;
        const errMsg = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Failed to subscribe to "${REALTIME_REDIS_REPORT_CHANNEL}": ${errMsg}`,
        );
      } finally {
        this.subscribePromise = null;
      }
    })();

    return this.subscribePromise;
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    this.subscriber.off('ready', this.onReady);
    this.subscriber.off('close', this.onClose);
    this.subscriber.off('message', this.onMessage);

    try {
      if (this.subscriber.status === 'ready' || this.subscriber.status === 'connect') {
        if (this.isSubscribed) {
          await this.subscriber.unsubscribe(REALTIME_REDIS_REPORT_CHANNEL);
        }
        await this.subscriber.quit();
      } else {
        this.subscriber.disconnect();
      }
      this.logger.log('Redis subscriber connection closed');
    } catch {
      this.subscriber.disconnect();
    } finally {
      this.isSubscribed = false;
      this.subscriber.off('error', this.onError);
    }
  }

  handleMessage(channel: string, rawMessage: string): boolean {
    if (channel !== REALTIME_REDIS_REPORT_CHANNEL) {
      return false;
    }

    let parsed: ReportStatusUpdatedBusMessage;
    try {
      const data = JSON.parse(rawMessage) as unknown;
      if (!this.isValidBusMessage(data)) {
        this.logger.warn(
          `Ignoring invalid payload on channel "${channel}"`,
        );
        return false;
      }
      parsed = data;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to parse JSON payload on channel "${channel}": ${errMsg}`,
      );
      return false;
    }

    return this.realtimeService.emitReportStatusUpdated(
      parsed.userId,
      parsed.event,
    );
  }

  private isValidBusMessage(
    data: unknown,
  ): data is ReportStatusUpdatedBusMessage {
    if (typeof data !== 'object' || data === null) {
      return false;
    }

    const candidate = data as Record<string, unknown>;
    if (
      typeof candidate.userId !== 'string' ||
      candidate.userId.trim().length === 0
    ) {
      return false;
    }

    if (typeof candidate.event !== 'object' || candidate.event === null) {
      return false;
    }

    const event = candidate.event as Record<string, unknown>;
    return (
      typeof event.jobId === 'string' &&
      typeof event.type === 'string' &&
      typeof event.format === 'string' &&
      typeof event.status === 'string' &&
      typeof event.updatedAt === 'string'
    );
  }
}
