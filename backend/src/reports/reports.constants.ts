import { ReportFormat, ReportType } from '@prisma/client';

export const DEFAULT_REPORTS_STORAGE_DIR = './storage/reports';
export const DEFAULT_REPORT_BATCH_SIZE = 500;
export const DEFAULT_EXPIRING_WITHIN_DAYS = 30;
export const MAX_ERROR_MESSAGE_LENGTH = 1000;

export const REPORT_MIME_TYPES: Record<ReportFormat, string> = {
  [ReportFormat.XLSX]:
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  [ReportFormat.PDF]: 'application/pdf',
};

export const REPORT_FILE_EXTENSIONS: Record<ReportFormat, string> = {
  [ReportFormat.XLSX]: 'xlsx',
  [ReportFormat.PDF]: 'pdf',
};

export const REPORT_FILE_PREFIXES: Record<ReportType, string> = {
  [ReportType.INVENTORY_SUMMARY]: 'inventory-summary',
  [ReportType.STOCK_MOVEMENTS]: 'stock-movements',
  [ReportType.DELIVERY_ORDERS]: 'delivery-orders',
  [ReportType.EXPIRING_BATCHES]: 'expiring-batches',
};
