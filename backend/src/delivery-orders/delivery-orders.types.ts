import { DeliveryStatus, UserRole } from '@prisma/client';

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

export interface DeliveryOrderBranchSummary {
  id: string;
  code: string;
  name: string;
}

export interface DeliveryOrderUserSummary {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
}

export interface DeliveryOrderItemProductSummary {
  id: string;
  sku: string;
  name: string;
  unit: string;
}

export interface DeliveryOrderItemBatchSummary {
  id: string;
  batchNumber: string;
  expiredAt: string;
  quantityOnHand: number;
  quantityReserved: number;
}

export interface DeliveryOrderItemView {
  id: string;
  productId: string;
  batchId: string;
  quantity: number;
  product: DeliveryOrderItemProductSummary;
  batch: DeliveryOrderItemBatchSummary;
}

export interface DeliveryStatusHistoryItem {
  id: string;
  deliveryOrderId: string;
  fromStatus: DeliveryStatus | null;
  toStatus: DeliveryStatus;
  changedBy: string;
  note: string | null;
  createdAt: string;
  changer: DeliveryOrderUserSummary;
}

export interface DeliveryOrderSummary {
  id: string;
  orderCode: string;
  branchId: string;
  status: DeliveryStatus;
  recipientName: string;
  recipientPhone: string;
  deliveryAddress: string;
  note: string | null;
  assignedTo: string | null;
  createdBy: string;
  failedReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  branch: DeliveryOrderBranchSummary;
  assignee: DeliveryOrderUserSummary | null;
  creator: DeliveryOrderUserSummary;
  itemCount: number;
  totalQuantity: number;
}

export interface DeliveryOrderDetail extends DeliveryOrderSummary {
  items: DeliveryOrderItemView[];
  statusHistories: DeliveryStatusHistoryItem[];
}

export interface LockedDeliveryOrderRow {
  id: string;
  order_code: string;
  branch_id: string;
  status: DeliveryStatus;
  failed_reason: string | null;
  version: number;
}
