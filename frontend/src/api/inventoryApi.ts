import type {
  AdjustInventoryPayload,
  AdjustInventoryResult,
  BatchItem,
  ExportInventoryPayload,
  ExportInventoryResult,
  ImportInventoryPayload,
  ImportInventoryResult,
  InventorySummaryItem,
  PaginatedResponse,
  QueryBatchesParams,
  QueryInventorySummaryParams,
  QueryMovementsParams,
  StockMovementItem,
} from '../types';
import { httpClient } from './httpClient';

export const inventoryApi = {
  async getSummary(
    params: QueryInventorySummaryParams = {},
  ): Promise<PaginatedResponse<InventorySummaryItem>> {
    const cleanParams: Record<string, string | number | boolean> = {};
    if (params.page !== undefined) {
      cleanParams.page = params.page;
    }
    if (params.limit !== undefined) {
      cleanParams.limit = params.limit;
    }
    if (params.branchId) {
      cleanParams.branchId = params.branchId;
    }
    if (params.productId) {
      cleanParams.productId = params.productId;
    }
    const search = params.search?.trim();
    if (search) {
      cleanParams.search = search;
    }
    if (params.lowStockOnly !== undefined) {
      cleanParams.lowStockOnly = params.lowStockOnly;
    }

    const { data } = await httpClient.get<PaginatedResponse<InventorySummaryItem>>(
      '/inventory/summary',
      { params: cleanParams },
    );
    return data;
  },

  async listBatches(params: QueryBatchesParams = {}): Promise<PaginatedResponse<BatchItem>> {
    const cleanParams: Record<string, string | number | boolean> = {};
    if (params.page !== undefined) {
      cleanParams.page = params.page;
    }
    if (params.limit !== undefined) {
      cleanParams.limit = params.limit;
    }
    if (params.branchId) {
      cleanParams.branchId = params.branchId;
    }
    if (params.productId) {
      cleanParams.productId = params.productId;
    }
    if (params.expiringWithinDays !== undefined) {
      cleanParams.expiringWithinDays = params.expiringWithinDays;
    }
    if (params.inStockOnly !== undefined) {
      cleanParams.inStockOnly = params.inStockOnly;
    }
    const search = params.search?.trim();
    if (search) {
      cleanParams.search = search;
    }

    const { data } = await httpClient.get<PaginatedResponse<BatchItem>>('/batches', {
      params: cleanParams,
    });
    return data;
  },

  async getBatch(id: string): Promise<BatchItem> {
    const { data } = await httpClient.get<BatchItem>(`/batches/${id}`);
    return data;
  },

  async importStock(payload: ImportInventoryPayload): Promise<ImportInventoryResult> {
    const { data } = await httpClient.post<ImportInventoryResult>('/inventory/import', payload);
    return data;
  },

  async exportStock(payload: ExportInventoryPayload): Promise<ExportInventoryResult> {
    const { data } = await httpClient.post<ExportInventoryResult>('/inventory/export', payload);
    return data;
  },

  async adjustStock(payload: AdjustInventoryPayload): Promise<AdjustInventoryResult> {
    const { data } = await httpClient.post<AdjustInventoryResult>('/inventory/adjust', payload);
    return data;
  },

  async listMovements(
    params: QueryMovementsParams = {},
  ): Promise<PaginatedResponse<StockMovementItem>> {
    const cleanParams: Record<string, string | number | boolean> = {};
    if (params.page !== undefined) {
      cleanParams.page = params.page;
    }
    if (params.limit !== undefined) {
      cleanParams.limit = params.limit;
    }
    if (params.branchId) {
      cleanParams.branchId = params.branchId;
    }
    if (params.productId) {
      cleanParams.productId = params.productId;
    }
    if (params.batchId) {
      cleanParams.batchId = params.batchId;
    }
    if (params.type) {
      cleanParams.type = params.type;
    }
    if (params.fromDate) {
      cleanParams.fromDate = params.fromDate;
    }
    if (params.toDate) {
      cleanParams.toDate = params.toDate;
    }

    const { data } = await httpClient.get<PaginatedResponse<StockMovementItem>>(
      '/inventory/movements',
      { params: cleanParams },
    );
    return data;
  },
};
