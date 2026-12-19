import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  Prisma,
  ReportStatus,
  ReportType,
  UserRole,
} from '@prisma/client';
import { AuthUser } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitMqService } from '../rabbitmq';
import { ReportEventPublisherService } from '../realtime';
import { CreateReportDto, ReportFiltersDto } from './dto/create-report.dto';
import { QueryReportsDto } from './dto/query-reports.dto';
import { MAX_ERROR_MESSAGE_LENGTH, REPORT_MIME_TYPES } from './reports.constants';
import { ReportsStorageService } from './reports-storage.service';
import {
  PaginatedResponse,
  ReportDownloadPayload,
  ReportFilters,
  ReportJobResponse,
} from './reports.types';

const REPORT_JOB_INCLUDE = {
  requester: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
  },
} as const;

type ReportJobRecord = Prisma.ReportJobGetPayload<{
  include: typeof REPORT_JOB_INCLUDE;
}>;

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitMqService: RabbitMqService,
    private readonly storageService: ReportsStorageService,
    private readonly eventPublisher: ReportEventPublisherService,
  ) {}

  async create(
    dto: CreateReportDto,
    currentUser: AuthUser,
  ): Promise<ReportJobResponse> {
    const normalizedFilters = this.normalizeAndAuthorizeFilters(
      dto.type,
      dto.filters,
      currentUser,
    );

    if (normalizedFilters.branchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: normalizedFilters.branchId },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found');
      }
    }

    const job = await this.prisma.reportJob.create({
      data: {
        type: dto.type,
        format: dto.format,
        status: ReportStatus.PENDING,
        filters: normalizedFilters as unknown as Prisma.InputJsonValue,
        requestedBy: currentUser.id,
      },
      include: REPORT_JOB_INCLUDE,
    });

    try {
      await this.rabbitMqService.publishReportJob({ jobId: job.id });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : String(error);
      const errorMessage = `Failed to enqueue report job: ${rawMessage}`.slice(
        0,
        MAX_ERROR_MESSAGE_LENGTH,
      );
      this.logger.error(`Failed to enqueue report job ${job.id}: ${rawMessage}`);

      const completedAt = new Date();
      await this.prisma.reportJob.update({
        where: { id: job.id },
        data: {
          status: ReportStatus.FAILED,
          errorMessage,
          completedAt,
        },
      });

      await this.eventPublisher.publishReportStatusUpdated(currentUser.id, {
        jobId: job.id,
        type: job.type,
        format: job.format,
        status: ReportStatus.FAILED,
        errorMessage,
        updatedAt: completedAt.toISOString(),
      });

      throw new ServiceUnavailableException(
        'Report export queue is unavailable. Please try again later.',
      );
    }

    return this.toResponse(job);
  }

  async findAll(
    query: QueryReportsDto,
    currentUser: AuthUser,
  ): Promise<PaginatedResponse<ReportJobResponse>> {
    const where: Prisma.ReportJobWhereInput = {};

    if (currentUser.role !== UserRole.ADMIN) {
      if (query.requestedBy && query.requestedBy !== currentUser.id) {
        throw new ForbiddenException('Access to other users reports is forbidden');
      }
      where.requestedBy = currentUser.id;
    } else if (query.requestedBy) {
      where.requestedBy = query.requestedBy;
    }

    if (query.status) {
      where.status = query.status;
    }
    if (query.type) {
      where.type = query.type;
    }
    if (query.format) {
      where.format = query.format;
    }

    const skip = (query.page - 1) * query.limit;

    const [rows, total] = await Promise.all([
      this.prisma.reportJob.findMany({
        where,
        include: REPORT_JOB_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: query.limit,
      }),
      this.prisma.reportJob.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toResponse(row)),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async findById(
    id: string,
    currentUser: AuthUser,
  ): Promise<ReportJobResponse> {
    const job = await this.findJobOrThrow(id);
    this.assertOwnership(job.requestedBy, currentUser);
    return this.toResponse(job);
  }

  async prepareDownload(
    id: string,
    currentUser: AuthUser,
  ): Promise<ReportDownloadPayload> {
    const job = await this.findJobOrThrow(id);
    this.assertOwnership(job.requestedBy, currentUser);

    if (job.status !== ReportStatus.COMPLETED) {
      throw new ConflictException(
        `Report job is not completed yet (status: ${job.status})`,
      );
    }

    if (!job.filePath) {
      throw new NotFoundException('Report file not found');
    }

    const resolved = await this.storageService.resolveExistingFile(job.filePath);
    const fileName = this.sanitizeDownloadFileName(
      job.fileName || `report-${job.id}`,
    );

    return {
      absolutePath: resolved.absolutePath,
      fileName,
      contentType: REPORT_MIME_TYPES[job.format],
      contentLength: resolved.size,
    };
  }

  private async findJobOrThrow(id: string): Promise<ReportJobRecord> {
    const job = await this.prisma.reportJob.findUnique({
      where: { id },
      include: REPORT_JOB_INCLUDE,
    });

    if (!job) {
      throw new NotFoundException('Report job not found');
    }

    return job;
  }

  private assertOwnership(requestedBy: string, currentUser: AuthUser): void {
    if (
      currentUser.role !== UserRole.ADMIN &&
      requestedBy !== currentUser.id
    ) {
      throw new ForbiddenException('Access to this report job is forbidden');
    }
  }

  private normalizeAndAuthorizeFilters(
    reportType: ReportType,
    rawFilters: ReportFiltersDto | undefined,
    currentUser: AuthUser,
  ): ReportFilters {
    const filters: ReportFilters = rawFilters ? { ...rawFilters } : {};

    if (currentUser.role !== UserRole.ADMIN) {
      if (!currentUser.branchId) {
        throw new ForbiddenException(
          'Non-admin account is missing branch assignment',
        );
      }
      if (filters.branchId && filters.branchId !== currentUser.branchId) {
        throw new ForbiddenException('Access to this branch is forbidden');
      }
      filters.branchId = currentUser.branchId;
    }

    if (filters.fromDate && filters.toDate) {
      const from = new Date(filters.fromDate);
      const to = new Date(filters.toDate);
      if (from.getTime() > to.getTime()) {
        throw new BadRequestException('fromDate must be earlier than or equal to toDate');
      }
    }

    if (filters.search) {
      const trimmed = filters.search.trim();
      filters.search = trimmed.length > 0 ? trimmed : undefined;
    }

    if (reportType === ReportType.STOCK_MOVEMENTS) {
      const movementType = filters.movementType ?? filters.type;
      if (movementType) {
        filters.movementType = movementType;
      }
      delete filters.type;
    }

    const cleaned: ReportFilters = {};
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined) {
        (cleaned as Record<string, unknown>)[key] = value;
      }
    }

    return cleaned;
  }

  private sanitizeDownloadFileName(fileName: string): string {
    return fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  private toResponse(job: ReportJobRecord): ReportJobResponse {
    const filters =
      job.filters && typeof job.filters === 'object' && !Array.isArray(job.filters)
        ? (job.filters as unknown as ReportFilters)
        : {};

    return {
      id: job.id,
      jobId: job.id,
      type: job.type,
      format: job.format,
      status: job.status,
      filters,
      fileName: job.fileName,
      totalRows: job.totalRows,
      errorMessage: job.errorMessage,
      requestedBy: job.requestedBy,
      requester: job.requester,
      startedAt: job.startedAt ? job.startedAt.toISOString() : null,
      completedAt: job.completedAt ? job.completedAt.toISOString() : null,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    };
  }
}
