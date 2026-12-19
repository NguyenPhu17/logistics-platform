import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Response } from 'express';
import * as fs from 'fs';
import { AuthUser, CurrentUser, Roles, RolesGuard } from '../auth';
import { CreateReportDto } from './dto/create-report.dto';
import { QueryReportsDto } from './dto/query-reports.dto';
import { ReportsService } from './reports.service';
import { PaginatedResponse, ReportJobResponse } from './reports.types';

@Controller('reports')
@UseGuards(RolesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @Roles(UserRole.ADMIN, UserRole.WAREHOUSE_MANAGER)
  create(
    @Body() dto: CreateReportDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<ReportJobResponse> {
    return this.reportsService.create(dto, currentUser);
  }

  @Get()
  findAll(
    @Query() query: QueryReportsDto,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<PaginatedResponse<ReportJobResponse>> {
    return this.reportsService.findAll(query, currentUser);
  }

  @Get(':id')
  findById(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthUser,
  ): Promise<ReportJobResponse> {
    return this.reportsService.findById(id, currentUser);
  }

  @Get(':id/download')
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthUser,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.reportsService.prepareDownload(id, currentUser);
    const encodedName = encodeURIComponent(file.fileName);

    res.setHeader('Content-Type', file.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"; filename*=UTF-8''${encodedName}`,
    );
    res.setHeader('Content-Length', String(file.contentLength));
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const stream = fs.createReadStream(file.absolutePath);

    res.on('close', () => {
      if (!stream.destroyed) {
        stream.destroy();
      }
    });

    await new Promise<void>((resolve, reject) => {
      stream.on('error', (err) => {
        if (!res.headersSent) {
          reject(err);
          return;
        }
        res.destroy(err);
        resolve();
      });
      res.on('finish', resolve);
      res.on('close', resolve);
      stream.pipe(res);
    });
  }
}
