import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReportFormat, ReportType } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_REPORTS_STORAGE_DIR,
  REPORT_FILE_EXTENSIONS,
  REPORT_FILE_PREFIXES,
} from './reports.constants';
import { GeneratedReportFile } from './reports.types';

export interface ResolvedReportFile {
  absolutePath: string;
  size: number;
}

@Injectable()
export class ReportsStorageService {
  private readonly storageRoot: string;

  constructor(configService: ConfigService) {
    const rawDir =
      configService.get<string>('REPORTS_STORAGE_DIR')?.trim() ||
      DEFAULT_REPORTS_STORAGE_DIR;
    this.storageRoot = path.resolve(rawDir);
  }

  getStorageRoot(): string {
    return this.storageRoot;
  }

  async ensureStorageDir(): Promise<void> {
    await fs.promises.mkdir(this.storageRoot, { recursive: true });
  }

  buildReportFile(
    jobId: string,
    type: ReportType,
    format: ReportFormat,
  ): GeneratedReportFile {
    const prefix = REPORT_FILE_PREFIXES[type] ?? 'report';
    const ext = REPORT_FILE_EXTENSIONS[format] ?? 'bin';
    const safeShortId = jobId.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 8) || 'job';
    const stamp = new Date()
      .toISOString()
      .replace(/[-:T]/g, '')
      .slice(0, 14);
    const fileName = `${prefix}-${stamp}-${safeShortId}.${ext}`;
    const relativePath = fileName;
    const absolutePath = this.resolveSafeFilePath(relativePath);
    const tempPath = this.resolveSafeFilePath(`${relativePath}.tmp`);

    return {
      fileName,
      relativePath,
      absolutePath,
      tempPath,
    };
  }

  resolveSafeFilePath(storedPath: string): string {
    if (
      typeof storedPath !== 'string' ||
      storedPath.trim().length === 0 ||
      storedPath.includes('\0')
    ) {
      throw new ForbiddenException('Invalid report file path');
    }

    const candidate = path.isAbsolute(storedPath)
      ? path.resolve(storedPath)
      : path.resolve(this.storageRoot, storedPath);

    const relative = path.relative(this.storageRoot, candidate);
    if (
      !relative ||
      relative === '.' ||
      relative.startsWith('..') ||
      path.isAbsolute(relative)
    ) {
      throw new ForbiddenException('Invalid report file path');
    }

    return candidate;
  }

  async resolveExistingFile(storedPath: string): Promise<ResolvedReportFile> {
    const candidate = this.resolveSafeFilePath(storedPath);

    let realRoot: string;
    let realCandidate: string;
    let stat: fs.Stats;

    try {
      [realRoot, realCandidate, stat] = await Promise.all([
        fs.promises.realpath(this.storageRoot),
        fs.promises.realpath(candidate),
        fs.promises.stat(candidate),
      ]);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundException('Report file not found');
      }
      throw error;
    }

    const realRelative = path.relative(realRoot, realCandidate);
    if (
      !realRelative ||
      realRelative === '.' ||
      realRelative.startsWith('..') ||
      path.isAbsolute(realRelative)
    ) {
      throw new ForbiddenException('Invalid report file path');
    }

    if (!stat.isFile()) {
      throw new NotFoundException('Report file not found');
    }

    return {
      absolutePath: realCandidate,
      size: stat.size,
    };
  }

  async finalizeTempFile(tempPath: string, finalPath: string): Promise<void> {
    const safeTemp = this.resolveSafeFilePath(tempPath);
    const safeFinal = this.resolveSafeFilePath(finalPath);
    await fs.promises.rename(safeTemp, safeFinal);
  }

  async removeFileIfExists(filePath: string): Promise<void> {
    try {
      const safePath = this.resolveSafeFilePath(filePath);
      await fs.promises.unlink(safePath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && !(error instanceof ForbiddenException)) {
        throw error;
      }
    }
  }
}
