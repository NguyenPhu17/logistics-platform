import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReportFormat, ReportStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_REPORT_PREFETCH, RabbitMqService } from '../rabbitmq';
import { ReportEventPublisherService } from '../realtime';
import { PdfReportWriter } from './generators/pdf-report.writer';
import { ReportDataProvider } from './generators/report-data.provider';
import { XlsxReportWriter } from './generators/xlsx-report.writer';
import {
  DEFAULT_REPORT_BATCH_SIZE,
  MAX_ERROR_MESSAGE_LENGTH,
} from './reports.constants';
import { ReportsStorageService } from './reports-storage.service';
import { ReportFilters } from './reports.types';

@Injectable()
export class ReportWorkerService {
  private readonly logger = new Logger(ReportWorkerService.name);
  private readonly batchSize: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitMqService: RabbitMqService,
    private readonly storageService: ReportsStorageService,
    private readonly dataProvider: ReportDataProvider,
    private readonly xlsxWriter: XlsxReportWriter,
    private readonly pdfWriter: PdfReportWriter,
    private readonly eventPublisher: ReportEventPublisherService,
    configService: ConfigService,
  ) {
    const rawBatchSize = Number(
      configService.get<string>('REPORT_BATCH_SIZE', String(DEFAULT_REPORT_BATCH_SIZE)),
    );
    this.batchSize =
      Number.isFinite(rawBatchSize) && rawBatchSize > 0
        ? Math.min(Math.floor(rawBatchSize), 5000)
        : DEFAULT_REPORT_BATCH_SIZE;
  }

  async start(): Promise<void> {
    await this.storageService.ensureStorageDir();
    await this.rabbitMqService.consumeReportJobs(
      async (message) => {
        await this.processJob(message.jobId);
      },
      { prefetch: DEFAULT_REPORT_PREFETCH },
    );
    this.logger.log(
      `Report worker listening on queue "${this.rabbitMqService.getQueueName()}" (batchSize=${this.batchSize})`,
    );
  }

  async processJob(jobId: string): Promise<void> {
    const job = await this.prisma.reportJob.findUnique({
      where: { id: jobId },
    });

    if (!job) {
      this.logger.warn(`Report job ${jobId} not found; skipping message`);
      return;
    }

    if (job.status === ReportStatus.COMPLETED) {
      this.logger.debug(`Report job ${jobId} is already completed; skipping`);
      return;
    }

    const startedAt = new Date();
    await this.prisma.reportJob.update({
      where: { id: job.id },
      data: {
        status: ReportStatus.PROCESSING,
        startedAt,
        errorMessage: null,
      },
    });

    await this.eventPublisher.publishReportStatusUpdated(job.requestedBy, {
      jobId: job.id,
      type: job.type,
      format: job.format,
      status: ReportStatus.PROCESSING,
      updatedAt: startedAt.toISOString(),
    });

    let tempPath: string | null = null;
    let finalPath: string | null = null;
    let finalized = false;

    try {
      await this.storageService.ensureStorageDir();
      const target = this.storageService.buildReportFile(
        job.id,
        job.type,
        job.format,
      );
      tempPath = target.tempPath;
      finalPath = target.absolutePath;

      const filters = this.normalizeStoredFilters(job.filters);
      const definition = this.dataProvider.getDefinition(job.type, filters);
      const batches = this.dataProvider.iterateBatches(
        job.type,
        filters,
        this.batchSize,
      );

      let totalRows: number;
      if (job.format === ReportFormat.XLSX) {
        totalRows = await this.xlsxWriter.write(
          target.tempPath,
          definition,
          batches,
        );
      } else if (job.format === ReportFormat.PDF) {
        totalRows = await this.pdfWriter.write(
          target.tempPath,
          definition,
          batches,
        );
      } else {
        throw new Error(`Unsupported report format: ${String(job.format)}`);
      }

      await this.storageService.finalizeTempFile(
        target.tempPath,
        target.absolutePath,
      );
      finalized = true;

      const completedAt = new Date();
      await this.prisma.reportJob.update({
        where: { id: job.id },
        data: {
          status: ReportStatus.COMPLETED,
          filePath: target.relativePath,
          fileName: target.fileName,
          totalRows,
          errorMessage: null,
          completedAt,
        },
      });

      await this.eventPublisher.publishReportStatusUpdated(job.requestedBy, {
        jobId: job.id,
        type: job.type,
        format: job.format,
        status: ReportStatus.COMPLETED,
        fileName: target.fileName,
        totalRows,
        updatedAt: completedAt.toISOString(),
      });

      this.logger.log(
        `Report job ${job.id} completed (${job.type}/${job.format}, rows=${totalRows})`,
      );
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : String(error);
      const errorMessage = rawMessage.slice(0, MAX_ERROR_MESSAGE_LENGTH);
      this.logger.error(`Report job ${job.id} failed: ${rawMessage}`);

      if (tempPath && !finalized) {
        await this.storageService.removeFileIfExists(tempPath).catch(() => undefined);
      }
      if (finalPath && finalized) {
        await this.storageService.removeFileIfExists(finalPath).catch(() => undefined);
      }

      const completedAt = new Date();
      await this.prisma.reportJob
        .update({
          where: { id: job.id },
          data: {
            status: ReportStatus.FAILED,
            errorMessage,
            completedAt,
          },
        })
        .catch((updateError) => {
          const msg =
            updateError instanceof Error
              ? updateError.message
              : String(updateError);
          this.logger.error(
            `Failed to persist FAILED status for job ${job.id}: ${msg}`,
          );
        });

      await this.eventPublisher.publishReportStatusUpdated(job.requestedBy, {
        jobId: job.id,
        type: job.type,
        format: job.format,
        status: ReportStatus.FAILED,
        errorMessage,
        updatedAt: completedAt.toISOString(),
      });
    }
  }

  private normalizeStoredFilters(raw: unknown): ReportFilters {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {};
    }
    return raw as ReportFilters;
  }
}
