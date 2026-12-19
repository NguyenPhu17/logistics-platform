import type { UserRole } from './auth';
import type { DeliveryStatus } from './deliveryOrder';
import type { StockMovementType } from './inventory';

export type ReportType =
  | 'INVENTORY_SUMMARY'
  | 'STOCK_MOVEMENTS'
  | 'DELIVERY_ORDERS'
  | 'EXPIRING_BATCHES';

export type ReportFormat = 'XLSX' | 'PDF';

export type ReportStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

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

export interface ReportJob {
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

export interface CreateReportPayload {
  type: ReportType;
  format: ReportFormat;
  filters?: ReportFilters;
}

export interface QueryReportsParams {
  page?: number;
  limit?: number;
  status?: ReportStatus;
  type?: ReportType;
  format?: ReportFormat;
  requestedBy?: string;
}

export interface ReportStatusUpdatedEvent {
  jobId: string;
  type: ReportType;
  format: ReportFormat;
  status: ReportStatus;
  fileName?: string | null;
  totalRows?: number | null;
  errorMessage?: string | null;
  updatedAt: string;
}
