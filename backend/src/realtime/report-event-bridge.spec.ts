import { ConfigService } from '@nestjs/config';
import { ReportFormat, ReportStatus, ReportType } from '@prisma/client';
import { RedisService } from '../redis/redis.service';
import { REALTIME_REDIS_REPORT_CHANNEL } from './realtime.constants';
import { RealtimeService } from './realtime.service';
import { ReportEventPublisherService } from './report-event-publisher.service';
import { ReportEventSubscriberService } from './report-event-subscriber.service';

describe('Report Redis Pub/Sub realtime bridge', () => {
  const sampleEvent = {
    jobId: '11111111-1111-4111-8111-111111111111',
    type: ReportType.INVENTORY_SUMMARY,
    format: ReportFormat.XLSX,
    status: ReportStatus.COMPLETED,
    fileName: 'inventory-summary-test.xlsx',
    totalRows: 1200,
    updatedAt: '2026-12-19T12:00:00.000Z',
  };

  describe('ReportEventPublisherService', () => {
    it('publishes report status payload to the Redis channel', async () => {
      const publish = jest.fn().mockResolvedValue(1);
      const redisService = {
        getClient: () => ({ publish }),
      } as unknown as RedisService;

      const publisher = new ReportEventPublisherService(redisService);
      const result = await publisher.publishReportStatusUpdated('user-42', sampleEvent);

      expect(result).toBe(true);
      expect(publish).toHaveBeenCalledWith(
        REALTIME_REDIS_REPORT_CHANNEL,
        JSON.stringify({ userId: 'user-42', event: sampleEvent }),
      );
    });

    it('returns false without throwing when Redis publish fails', async () => {
      const publish = jest.fn().mockRejectedValue(new Error('Redis down'));
      const redisService = {
        getClient: () => ({ publish }),
      } as unknown as RedisService;

      const publisher = new ReportEventPublisherService(redisService);
      const result = await publisher.publishReportStatusUpdated('user-42', sampleEvent);

      expect(result).toBe(false);
    });
  });

  describe('ReportEventSubscriberService', () => {
    let subscriber: ReportEventSubscriberService;
    let realtimeService: { emitReportStatusUpdated: jest.Mock };

    beforeEach(() => {
      realtimeService = {
        emitReportStatusUpdated: jest.fn().mockReturnValue(true),
      };
      const configService = {
        get: jest.fn((key: string, defaultValue?: string) => {
          if (key === 'REDIS_HOST') return 'localhost';
          if (key === 'REDIS_PORT') return '6379';
          return defaultValue;
        }),
      } as unknown as ConfigService;

      subscriber = new ReportEventSubscriberService(
        configService,
        realtimeService as unknown as RealtimeService,
      );
    });

    afterEach(async () => {
      await subscriber.onModuleDestroy();
    });

    it('forwards valid bus messages to RealtimeService.emitReportStatusUpdated', () => {
      const raw = JSON.stringify({ userId: 'user-99', event: sampleEvent });
      const handled = subscriber.handleMessage(REALTIME_REDIS_REPORT_CHANNEL, raw);

      expect(handled).toBe(true);
      expect(realtimeService.emitReportStatusUpdated).toHaveBeenCalledWith(
        'user-99',
        sampleEvent,
      );
    });

    it('ignores messages on unrelated channels', () => {
      const raw = JSON.stringify({ userId: 'user-99', event: sampleEvent });
      const handled = subscriber.handleMessage('other:channel', raw);

      expect(handled).toBe(false);
      expect(realtimeService.emitReportStatusUpdated).not.toHaveBeenCalled();
    });

    it('ignores invalid JSON and incomplete payloads', () => {
      expect(
        subscriber.handleMessage(REALTIME_REDIS_REPORT_CHANNEL, '{not-json'),
      ).toBe(false);
      expect(
        subscriber.handleMessage(
          REALTIME_REDIS_REPORT_CHANNEL,
          JSON.stringify({ userId: '', event: sampleEvent }),
        ),
      ).toBe(false);
      expect(
        subscriber.handleMessage(
          REALTIME_REDIS_REPORT_CHANNEL,
          JSON.stringify({ userId: 'user-1', event: { jobId: 'only-id' } }),
        ),
      ).toBe(false);
      expect(realtimeService.emitReportStatusUpdated).not.toHaveBeenCalled();
    });
  });
});
