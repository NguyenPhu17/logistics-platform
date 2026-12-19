import type { UserRole } from './auth';

export type DeliveryStatus = 'PENDING' | 'PICKING' | 'SHIPPING' | 'DELIVERED' | 'FAILED';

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

export interface QueryDeliveryOrdersParams {
  page?: number;
  limit?: number;
  branchId?: string;
  status?: DeliveryStatus;
  assignedTo?: string;
  search?: string;
}

export interface CreateDeliveryOrderItemPayload {
  productId: string;
  batchId?: string;
  quantity: number;
}

export interface CreateDeliveryOrderPayload {
  branchId: string;
  recipientName: string;
  recipientPhone: string;
  deliveryAddress: string;
  note?: string;
  items: CreateDeliveryOrderItemPayload[];
}

export interface AssignDeliveryOrderPayload {
  assignedTo: string;
}

export interface UpdateDeliveryOrderStatusPayload {
  status: DeliveryStatus;
  note?: string;
  failedReason?: string;
  restock?: boolean;
  version?: number;
}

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
