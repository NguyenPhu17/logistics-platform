import {
  DeliveryStatus,
  ReportFormat,
  ReportStatus,
  ReportType,
  StockMovementType,
  UserRole,
} from '@prisma/client';

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

export interface ReportFilters {
  branchId?: string;
  productId?: string;
  batchId?: string;
  fromDate?: string;
  toDate?: string;
  expiringWithinDays?: number;
  inStockOnly?: boolean;
  lowStockOnly?: boolean;
  status?: DeliveryStatus;
  assignedTo?: string;
  movementType?: StockMovementType;
  type?: StockMovementType;
  search?: string;
}

export interface ReportRequesterSummary {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
}

export interface ReportJobResponse {
  id: string;
  jobId: string;
  type: ReportType;
  format: ReportFormat;
  status: ReportStatus;
  filters: ReportFilters;
  fileName: string | null;
  totalRows: number | null;
  errorMessage: string | null;
  requestedBy: string;
  requester?: ReportRequesterSummary;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReportDownloadPayload {
  absolutePath: string;
  fileName: string;
  contentType: string;
  contentLength: number;
}

export interface GeneratedReportFile {
  fileName: string;
  relativePath: string;
  absolutePath: string;
  tempPath: string;
}
