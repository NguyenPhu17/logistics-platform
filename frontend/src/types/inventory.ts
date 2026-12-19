import type { UserRole } from './auth';

export type StockMovementType = 'IMPORT' | 'EXPORT' | 'RETURN' | 'ADJUSTMENT';

export interface InventorySummaryItem {
  branchId: string;
  branchCode: string;
  branchName: string;
  productId: string;
  sku: string;
  name: string;
  unit: string;
  minStockThreshold: number;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  nearestExpiredAt: string | null;
  activeBatchCount: number;
  isLowStock: boolean;
}

export interface BatchBranchSummary {
  id: string;
  code: string;
  name: string;
}

export interface BatchProductSummary {
  id: string;
  sku: string;
  name: string;
  unit: string;
  minStockThreshold: number;
}

export interface BatchItem {
  id: string;
  branchId: string;
  productId: string;
  batchNumber: string;
  importedAt: string;
  manufacturedAt: string | null;
  expiredAt: string;
  initialQuantity: number;
  quantityOnHand: number;
  quantityReserved: number;
  quantityAvailable: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  branch: BatchBranchSummary;
  product: BatchProductSummary;
}

export interface StockMovementItem {
  id: string;
  branchId: string;
  productId: string;
  batchId: string;
  type: StockMovementType;
  quantityDelta: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  createdBy: string;
  createdAt: string;
  branch: {
    id: string;
    code: string;
    name: string;
  };
  product: {
    id: string;
    sku: string;
    name: string;
    unit: string;
  };
  batch: {
    id: string;
    batchNumber: string;
    expiredAt: string;
  };
  creator: {
    id: string;
    fullName: string;
    email: string;
    role: UserRole;
  };
}

export interface ImportInventoryPayload {
  branchId: string;
  productId: string;
  batchNumber: string;
  quantity: number;
  expiredAt: string;
  manufacturedAt?: string;
  note?: string;
}

export interface ImportInventoryResult {
  batch: BatchItem;
  movement: StockMovementItem;
  created: boolean;
}

export interface ExportInventoryPayload {
  branchId: string;
  productId?: string;
  batchId?: string;
  quantity: number;
  note?: string;
}

export interface ExportAllocationItem {
  batchId: string;
  batchNumber: string;
  expiredAt: string;
  quantity: number;
  balanceBefore: number;
  balanceAfter: number;
  movementId: string;
}

export interface ExportInventoryResult {
  mode: 'BATCH' | 'FEFO';
  branchId: string;
  productId: string;
  totalExported: number;
  allocations: ExportAllocationItem[];
}

export interface AdjustInventoryPayload {
  batchId: string;
  branchId?: string;
  quantityDelta: number;
  note: string;
}

export interface AdjustInventoryResult {
  batch: BatchItem;
  movement: StockMovementItem;
}

export interface QueryInventorySummaryParams {
  page?: number;
  limit?: number;
  branchId?: string;
  productId?: string;
  search?: string;
  lowStockOnly?: boolean;
}

export interface QueryBatchesParams {
  page?: number;
  limit?: number;
  branchId?: string;
  productId?: string;
  expiringWithinDays?: number;
  inStockOnly?: boolean;
  search?: string;
}

export interface QueryMovementsParams {
  page?: number;
  limit?: number;
  branchId?: string;
  productId?: string;
  batchId?: string;
  type?: StockMovementType;
  fromDate?: string;
  toDate?: string;
}
