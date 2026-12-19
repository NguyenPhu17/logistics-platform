import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { REALTIME_REDIS_REPORT_CHANNEL } from './realtime.constants';
import {
  ReportStatusUpdatedBusMessage,
  ReportStatusUpdatedEvent,
} from './realtime.types';

@Injectable()
export class ReportEventPublisherService {
  private readonly logger = new Logger(ReportEventPublisherService.name);

  constructor(private readonly redisService: RedisService) {}

  async publishReportStatusUpdated(
    userId: string,
    event: ReportStatusUpdatedEvent,
  ): Promise<boolean> {
    const payload: ReportStatusUpdatedBusMessage = { userId, event };

    try {
      await this.redisService
        .getClient()
        .publish(REALTIME_REDIS_REPORT_CHANNEL, JSON.stringify(payload));
      return true;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to publish report.status_updated for job ${event.jobId} to Redis: ${errMsg}`,
      );
      return false;
    }
  }
}
