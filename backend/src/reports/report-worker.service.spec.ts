import { ConfigService } from '@nestjs/config';
import { ReportFormat, ReportStatus, ReportType } from '@prisma/client';
import ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitMqService } from '../rabbitmq';
import { ReportEventPublisherService } from '../realtime';
import { PdfReportWriter } from './generators/pdf-report.writer';
import { ReportDataProvider } from './generators/report-data.provider';
import { ReportRow } from './generators/report-dataset.types';
import { XlsxReportWriter } from './generators/xlsx-report.writer';
import { ReportWorkerService } from './report-worker.service';
import { ReportsStorageService } from './reports-storage.service';

describe('ReportWorkerService (streaming XLSX/PDF & error handling)', () => {
  let tmpDir: string;
  let storageService: ReportsStorageService;
  let dataProvider: ReportDataProvider;
  let prisma: {
    reportJob: {
      findUnique: jest.Mock;
      update: jest.Mock;
    };
  };
  let rabbitMq: {
    consumeReportJobs: jest.Mock;
    getQueueName: jest.Mock;
  };
  let publisher: { publishReportStatusUpdated: jest.Mock };
  let worker: ReportWorkerService;

  const makeMockBatches = async function* (
    total: number,
    chunkSize: number,
  ): AsyncGenerator<ReportRow[], void, unknown> {
    let generated = 0;
    while (generated < total) {
      const size = Math.min(chunkSize, total - generated);
      const chunk: ReportRow[] = [];
      for (let i = 0; i < size; i += 1) {
        const idx = generated + i + 1;
        chunk.push({
          branchCode: idx % 2 === 0 ? 'WH-HN-01' : 'WH-HCM-01',
          branchName: idx % 2 === 0 ? 'Kho Hà Nội' : 'Kho TP.HCM',
          sku: `SKU-${String(idx).padStart(5, '0')}`,
          productName: `Sản phẩm kiểm thử #${idx}`,
          unit: 'hộp',
          minStockThreshold: 20,
          totalOnHand: 100 + idx,
          totalReserved: idx % 10,
          totalAvailable: 100 + idx - (idx % 10),
          activeBatchCount: 2,
          nearestExpiredAt: '2027-06-30',
          lowStock: 'Bình thường',
        });
      }
      generated += size;
      yield chunk;
    }
  };

  beforeEach(async () => {
    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'reports-wrk-'));
    const configService = {
      get: jest.fn((key: string, defaultValue?: string) => {
        if (key === 'REPORTS_STORAGE_DIR') return tmpDir;
        if (key === 'REPORT_BATCH_SIZE') return '500';
        return defaultValue;
      }),
    } as unknown as ConfigService;

    storageService = new ReportsStorageService(configService);
    prisma = {
      reportJob: {
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    rabbitMq = {
      consumeReportJobs: jest.fn().mockResolvedValue(undefined),
      getQueueName: jest.fn().mockReturnValue('report.export.queue'),
    };
    publisher = {
      publishReportStatusUpdated: jest.fn().mockResolvedValue(true),
    };
    dataProvider = new ReportDataProvider(prisma as unknown as PrismaService);

    worker = new ReportWorkerService(
      prisma as unknown as PrismaService,
      rabbitMq as unknown as RabbitMqService,
      storageService,
      dataProvider,
      new XlsxReportWriter(),
      new PdfReportWriter(),
      publisher as unknown as ReportEventPublisherService,
      configService,
    );
  });

  afterEach(async () => {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  });

  it('streams 2,500 rows across batches into a valid XLSX file and emits status events', async () => {
    const job = {
      id: 'aaaa1111-1111-4111-8111-111111111111',
      type: ReportType.INVENTORY_SUMMARY,
      format: ReportFormat.XLSX,
      status: ReportStatus.PENDING,
      filters: {},
      requestedBy: 'user-xlsx',
    };
    prisma.reportJob.findUnique.mockResolvedValue(job);
    const iterSpy = jest
      .spyOn(dataProvider, 'iterateBatches')
      .mockImplementation(() => makeMockBatches(2500, 500));

    await worker.processJob(job.id);

    expect(iterSpy).toHaveBeenCalledWith(ReportType.INVENTORY_SUMMARY, {}, 500);
    expect(prisma.reportJob.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({ status: ReportStatus.PROCESSING }),
      }),
    );

    const completedCall = prisma.reportJob.update.mock.calls[1][0];
    expect(completedCall.data.status).toBe(ReportStatus.COMPLETED);
    expect(completedCall.data.totalRows).toBe(2500);

    const outputPath = storageService.resolveSafeFilePath(
      completedCall.data.filePath,
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(outputPath);
    const sheet = workbook.getWorksheet('Inventory Summary');
    expect(sheet).toBeDefined();
    // 1 title + 1 subtitle + 1 spacer + 1 header + 2500 data + 1 summary = 2505
    expect(sheet!.rowCount).toBe(2505);
    expect(sheet!.getRow(5).getCell(3).value).toBe('SKU-00001');
    expect(sheet!.getRow(2504).getCell(3).value).toBe('SKU-02500');
    expect(sheet!.getRow(2505).getCell(1).value).toBe('Tổng số dòng: 2500');

    expect(publisher.publishReportStatusUpdated).toHaveBeenCalledTimes(2);
    expect(publisher.publishReportStatusUpdated).toHaveBeenNthCalledWith(
      1,
      'user-xlsx',
      expect.objectContaining({ status: ReportStatus.PROCESSING }),
    );
    expect(publisher.publishReportStatusUpdated).toHaveBeenNthCalledWith(
      2,
      'user-xlsx',
      expect.objectContaining({
        status: ReportStatus.COMPLETED,
        totalRows: 2500,
      }),
    );
  });

  it('streams 1,200 rows across batches into a valid multi-page PDF file', async () => {
    const job = {
      id: 'bbbb2222-2222-4222-8222-222222222222',
      type: ReportType.INVENTORY_SUMMARY,
      format: ReportFormat.PDF,
      status: ReportStatus.PENDING,
      filters: {},
      requestedBy: 'user-pdf',
    };
    prisma.reportJob.findUnique.mockResolvedValue(job);
    jest
      .spyOn(dataProvider, 'iterateBatches')
      .mockImplementation(() => makeMockBatches(1200, 400));

    await worker.processJob(job.id);

    const completedCall = prisma.reportJob.update.mock.calls[1][0];
    expect(completedCall.data.status).toBe(ReportStatus.COMPLETED);
    expect(completedCall.data.totalRows).toBe(1200);

    const outputPath = storageService.resolveSafeFilePath(
      completedCall.data.filePath,
    );
    const pdfBuffer = await fs.promises.readFile(outputPath);
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuffer.length).toBeGreaterThan(20_000);
  });

  it('cleans up temp file, records FAILED status, and does not rethrow on error', async () => {
    const job = {
      id: 'cccc3333-3333-4333-8333-333333333333',
      type: ReportType.INVENTORY_SUMMARY,
      format: ReportFormat.XLSX,
      status: ReportStatus.PENDING,
      filters: {},
      requestedBy: 'user-err',
    };
    prisma.reportJob.findUnique.mockResolvedValue(job);
    jest.spyOn(dataProvider, 'iterateBatches').mockImplementation(async function* () {
      yield [
        {
          branchCode: 'WH-HN-01',
          branchName: 'Kho Hà Nội',
          sku: 'SKU-1',
          productName: 'Item 1',
          unit: 'hộp',
          minStockThreshold: 5,
          totalOnHand: 10,
          totalReserved: 0,
          totalAvailable: 10,
          activeBatchCount: 1,
          nearestExpiredAt: '2027-01-01',
          lowStock: 'Bình thường',
        },
      ];
      throw new Error('Database read interrupted');
    });

    await expect(worker.processJob(job.id)).resolves.toBeUndefined();

    const filesLeft = await fs.promises.readdir(tmpDir);
    expect(filesLeft).toEqual([]);

    const failedCall = prisma.reportJob.update.mock.calls[1][0];
    expect(failedCall.data.status).toBe(ReportStatus.FAILED);
    expect(failedCall.data.errorMessage).toContain('Database read interrupted');

    expect(publisher.publishReportStatusUpdated).toHaveBeenLastCalledWith(
      'user-err',
      expect.objectContaining({
        status: ReportStatus.FAILED,
        errorMessage: expect.stringContaining('Database read interrupted'),
      }),
    );
  });

  it('skips missing and already-completed jobs idempotently', async () => {
    prisma.reportJob.findUnique.mockResolvedValueOnce(null);
    await worker.processJob('missing-id');
    expect(prisma.reportJob.update).not.toHaveBeenCalled();

    prisma.reportJob.findUnique.mockResolvedValueOnce({
      id: 'done-id',
      status: ReportStatus.COMPLETED,
    });
    await worker.processJob('done-id');
    expect(prisma.reportJob.update).not.toHaveBeenCalled();
  });
});
