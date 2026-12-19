import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeService } from './realtime.service';
import { ReportEventPublisherService } from './report-event-publisher.service';
import { ReportEventSubscriberService } from './report-event-subscriber.service';

@Global()
@Module({
  imports: [AuthModule],
  providers: [
    RealtimeService,
    RealtimeGateway,
    ReportEventPublisherService,
    ReportEventSubscriberService,
  ],
  exports: [RealtimeService, ReportEventPublisherService],
})
export class RealtimeModule {}
