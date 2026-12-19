import { DeliveryStatus, ReportFormat, ReportStatus, ReportType } from '@prisma/client';
import { AuthUser } from '../auth';

export type InventoryUpdatedAction =
  | 'IMPORT'
  | 'EXPORT'
  | 'ADJUST'
  | 'ORDER_RESERVE'
  | 'ORDER_RELEASE'
  | 'ORDER_EXPORT'
  | 'ORDER_RETURN';

export interface DeliveryCreatedEvent {
  orderId: string;
  orderCode: string;
  branchId: string;
  status: DeliveryStatus;
  createdBy: string;
  createdAt: string;
}

export interface DeliveryStatusUpdatedEvent {
  orderId: string;
  orderCode: string;
  branchId: string;
  fromStatus: DeliveryStatus;
  toStatus: DeliveryStatus;
  changedBy: string;
  updatedAt: string;
  note: string | null;
  failedReason: string | null;
}

export interface InventoryUpdatedEvent {
  branchId: string;
  action: InventoryUpdatedAction;
  reason: string;
  productIds: string[];
  batchIds: string[];
  updatedBy: string;
  updatedAt: string;
  referenceId?: string | null;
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

export interface ReportStatusUpdatedBusMessage {
  userId: string;
  event: ReportStatusUpdatedEvent;
}

export interface RealtimeSocketData {
  user?: AuthUser;
  authToken?: {
    jti: string;
    sid: string;
    exp: number;
  };
}
