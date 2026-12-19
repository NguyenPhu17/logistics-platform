import { Module } from '@nestjs/common';
import { ReportEventPublisherService } from '../realtime/report-event-publisher.service';
import { PdfReportWriter } from './generators/pdf-report.writer';
import { ReportDataProvider } from './generators/report-data.provider';
import { XlsxReportWriter } from './generators/xlsx-report.writer';
import { ReportWorkerService } from './report-worker.service';
import { ReportsStorageService } from './reports-storage.service';

@Module({
  providers: [
    ReportsStorageService,
    ReportDataProvider,
    XlsxReportWriter,
    PdfReportWriter,
    ReportEventPublisherService,
    ReportWorkerService,
  ],
  exports: [
    ReportsStorageService,
    ReportDataProvider,
    XlsxReportWriter,
    PdfReportWriter,
    ReportEventPublisherService,
    ReportWorkerService,
  ],
})
export class ReportProcessingModule {}
