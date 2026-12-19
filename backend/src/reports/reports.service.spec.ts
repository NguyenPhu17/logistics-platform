import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import {
  ReportFormat,
  ReportStatus,
  ReportType,
  StockMovementType,
  UserRole,
} from '@prisma/client';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AuthUser, ROLES_KEY } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitMqService } from '../rabbitmq';
import { ReportEventPublisherService } from '../realtime';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportsStorageService } from './reports-storage.service';

describe('ReportsService & ReportsController', () => {
  const branchA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const branchB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const adminUser: AuthUser = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'admin@example.com',
    fullName: 'Admin User',
    role: UserRole.ADMIN,
    branchId: null,
    branch: null,
  };
  const managerUser: AuthUser = {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'manager@example.com',
    fullName: 'Manager HN',
    role: UserRole.WAREHOUSE_MANAGER,
    branchId: branchA,
    branch: { id: branchA, code: 'WH-HN-01', name: 'Kho HN' },
  };
  const otherUser: AuthUser = {
    id: '33333333-3333-4333-8333-333333333333',
    email: 'other@example.com',
    fullName: 'Manager HCM',
    role: UserRole.WAREHOUSE_MANAGER,
    branchId: branchB,
    branch: { id: branchB, code: 'WH-HCM-01', name: 'Kho HCM' },
  };

  let tmpDir: string;
  let storageService: ReportsStorageService;
  let prisma: {
    branch: { findUnique: jest.Mock };
    reportJob: {
      create: jest.Mock;
      update: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
    };
  };
  let rabbitMq: { publishReportJob: jest.Mock };
  let publisher: { publishReportStatusUpdated: jest.Mock };
  let service: ReportsService;

  const makeJobRecord = (overrides: Record<string, unknown> = {}) => {
    const now = new Date('2026-12-19T10:00:00.000Z');
    return {
      id: '99999999-9999-4999-8999-999999999999',
      type: ReportType.INVENTORY_SUMMARY,
      format: ReportFormat.XLSX,
      status: ReportStatus.PENDING,
      filters: { branchId: branchA },
      filePath: null,
      fileName: null,
      totalRows: null,
      errorMessage: null,
      requestedBy: managerUser.id,
      requester: {
        id: managerUser.id,
        fullName: managerUser.fullName,
        email: managerUser.email,
        role: managerUser.role,
      },
      startedAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
  };

  beforeEach(async () => {
    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'reports-svc-'));
    const configService = {
      get: jest.fn((key: string) =>
        key === 'REPORTS_STORAGE_DIR' ? tmpDir : undefined,
      ),
    } as unknown as ConfigService;
    storageService = new ReportsStorageService(configService);

    prisma = {
      branch: { findUnique: jest.fn().mockResolvedValue({ id: branchA }) },
      reportJob: {
        create: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
      },
    };
    rabbitMq = {
      publishReportJob: jest.fn().mockResolvedValue(undefined),
    };
    publisher = {
      publishReportStatusUpdated: jest.fn().mockResolvedValue(true),
    };

    service = new ReportsService(
      prisma as unknown as PrismaService,
      rabbitMq as unknown as RabbitMqService,
      storageService,
      publisher as unknown as ReportEventPublisherService,
    );
  });

  afterEach(async () => {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  });

  it('declares 202 Accepted and ADMIN/WAREHOUSE_MANAGER roles on POST /reports', () => {
    const httpCode = Reflect.getMetadata(
      HTTP_CODE_METADATA,
      ReportsController.prototype.create,
    );
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      ReportsController.prototype.create,
    );

    expect(httpCode).toBe(HttpStatus.ACCEPTED);
    expect(roles).toEqual([UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER]);
  });

  it('creates PENDING job, auto-attaches branchId for non-ADMIN, and publishes to RabbitMQ', async () => {
    prisma.reportJob.create.mockResolvedValue(makeJobRecord());

    const result = await service.create(
      {
        type: ReportType.INVENTORY_SUMMARY,
        format: ReportFormat.XLSX,
        filters: {},
      },
      managerUser,
    );

    expect(prisma.reportJob.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ReportStatus.PENDING,
          requestedBy: managerUser.id,
          filters: { branchId: branchA },
        }),
      }),
    );
    expect(rabbitMq.publishReportJob).toHaveBeenCalledWith({
      jobId: '99999999-9999-4999-8999-999999999999',
    });
    expect(result.status).toBe(ReportStatus.PENDING);
    expect(result.jobId).toBe(result.id);
    expect((result as unknown as Record<string, unknown>).filePath).toBeUndefined();
  });

  it('rejects WAREHOUSE_MANAGER with 403 when requesting another branch', async () => {
    await expect(
      service.create(
        {
          type: ReportType.INVENTORY_SUMMARY,
          format: ReportFormat.XLSX,
          filters: { branchId: branchB },
        },
        managerUser,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.reportJob.create).not.toHaveBeenCalled();
    expect(rabbitMq.publishReportJob).not.toHaveBeenCalled();
  });

  it('normalizes filters.type into movementType for STOCK_MOVEMENTS', async () => {
    prisma.reportJob.create.mockResolvedValue(
      makeJobRecord({
        type: ReportType.STOCK_MOVEMENTS,
        filters: { movementType: StockMovementType.EXPORT },
      }),
    );

    await service.create(
      {
        type: ReportType.STOCK_MOVEMENTS,
        format: ReportFormat.XLSX,
        filters: { type: StockMovementType.EXPORT },
      },
      adminUser,
    );

    expect(prisma.reportJob.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          filters: { movementType: StockMovementType.EXPORT },
        }),
      }),
    );
  });

  it('rejects invalid date range with 400 Bad Request', async () => {
    await expect(
      service.create(
        {
          type: ReportType.DELIVERY_ORDERS,
          format: ReportFormat.PDF,
          filters: {
            fromDate: '2026-12-20',
            toDate: '2026-12-10',
          },
        },
        adminUser,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('marks job FAILED and throws 503 when RabbitMQ publish fails', async () => {
    prisma.reportJob.create.mockResolvedValue(makeJobRecord());
    prisma.reportJob.update.mockResolvedValue(
      makeJobRecord({ status: ReportStatus.FAILED }),
    );
    rabbitMq.publishReportJob.mockRejectedValue(new Error('Broker offline'));

    await expect(
      service.create(
        {
          type: ReportType.INVENTORY_SUMMARY,
          format: ReportFormat.XLSX,
        },
        managerUser,
      ),
    ).rejects.toThrow(ServiceUnavailableException);

    expect(prisma.reportJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ReportStatus.FAILED,
          errorMessage: expect.stringContaining('Broker offline'),
        }),
      }),
    );
    expect(publisher.publishReportStatusUpdated).toHaveBeenCalledWith(
      managerUser.id,
      expect.objectContaining({ status: ReportStatus.FAILED }),
    );
  });

  it('scopes findAll to current user for non-ADMIN and rejects cross-user filter', async () => {
    prisma.reportJob.findMany.mockResolvedValue([makeJobRecord()]);
    prisma.reportJob.count.mockResolvedValue(1);

    await service.findAll({ page: 1, limit: 20 }, managerUser);
    expect(prisma.reportJob.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { requestedBy: managerUser.id },
      }),
    );

    await expect(
      service.findAll({ page: 1, limit: 20, requestedBy: otherUser.id }, managerUser),
    ).rejects.toThrow(ForbiddenException);

    await service.findAll({ page: 1, limit: 20, requestedBy: otherUser.id }, adminUser);
    expect(prisma.reportJob.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { requestedBy: otherUser.id },
      }),
    );
  });

  it('enforces ownership on findById and prepareDownload', async () => {
    prisma.reportJob.findUnique.mockResolvedValue(makeJobRecord());

    await expect(
      service.findById('99999999-9999-4999-8999-999999999999', otherUser),
    ).rejects.toThrow(ForbiddenException);

    const adminView = await service.findById(
      '99999999-9999-4999-8999-999999999999',
      adminUser,
    );
    expect(adminView.id).toBe('99999999-9999-4999-8999-999999999999');

    await expect(
      service.prepareDownload('99999999-9999-4999-8999-999999999999', otherUser),
    ).rejects.toThrow(ForbiddenException);
  });

  it('returns 409 Conflict when downloading a job that is not COMPLETED', async () => {
    prisma.reportJob.findUnique.mockResolvedValue(
      makeJobRecord({ status: ReportStatus.PROCESSING }),
    );

    await expect(
      service.prepareDownload('99999999-9999-4999-8999-999999999999', managerUser),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks path traversal and returns 404 when report file is missing', async () => {
    prisma.reportJob.findUnique.mockResolvedValue(
      makeJobRecord({
        status: ReportStatus.COMPLETED,
        filePath: '../../etc/passwd',
        fileName: 'evil.xlsx',
      }),
    );

    await expect(
      service.prepareDownload('99999999-9999-4999-8999-999999999999', managerUser),
    ).rejects.toThrow(ForbiddenException);

    prisma.reportJob.findUnique.mockResolvedValue(
      makeJobRecord({
        status: ReportStatus.COMPLETED,
        filePath: 'missing-file.xlsx',
        fileName: 'missing-file.xlsx',
      }),
    );

    await expect(
      service.prepareDownload('99999999-9999-4999-8999-999999999999', managerUser),
    ).rejects.toThrow(NotFoundException);
  });

  it('returns safe download payload for a completed report file', async () => {
    const fileName = 'inventory-summary-valid.xlsx';
    const filePath = path.join(tmpDir, fileName);
    await fs.promises.writeFile(filePath, Buffer.from('xlsx-content'));

    prisma.reportJob.findUnique.mockResolvedValue(
      makeJobRecord({
        status: ReportStatus.COMPLETED,
        filePath: fileName,
        fileName,
      }),
    );

    const payload = await service.prepareDownload(
      '99999999-9999-4999-8999-999999999999',
      managerUser,
    );

    expect(payload.fileName).toBe(fileName);
    expect(payload.contentLength).toBe(12);
    expect(payload.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });
});
