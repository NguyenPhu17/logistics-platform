import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReportProcessingModule } from './report-processing.module';
import { ReportWorkerService } from './report-worker.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [ReportProcessingModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule implements OnModuleInit {
  private readonly logger = new Logger(ReportsModule.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly reportWorkerService: ReportWorkerService,
  ) {}

  async onModuleInit(): Promise<void> {
    const enabled =
      this.configService.get<string>('REPORT_WORKER_ENABLED', 'false').trim().toLowerCase() ===
      'true';

    if (!enabled) {
      return;
    }

    this.logger.log('REPORT_WORKER_ENABLED=true; starting embedded report worker');
    await this.reportWorkerService.start();
  }
}
