import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ReportWorkerService } from './reports/report-worker.service';
import { WorkerModule } from './worker.module';

async function bootstrap(): Promise<void> {
  const logger = new Logger('ReportWorkerBootstrap');
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();

  const workerService = app.get(ReportWorkerService);
  await workerService.start();
  logger.log('Standalone report worker started');
}

void bootstrap().catch((error) => {
  const logger = new Logger('ReportWorkerBootstrap');
  const errMsg = error instanceof Error ? error.stack ?? error.message : String(error);
  logger.error(`Report worker failed to start: ${errMsg}`);
  process.exit(1);
});
